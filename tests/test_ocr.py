from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, get_ident
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from ocr.document import MAX_BYTES, DocumentError, decode_pages, page_result
from ocr.server import Reader, create_app
from tests.vehicle_invoice import encoded, vehicle_sheet


URL = "http://127.0.0.1:8765"
OCR_HEADERS = {"Content-Type": "application/octet-stream", "X-Folio-OCR": "1", "Origin": URL}
PREPARE_HEADERS = {**OCR_HEADERS, "X-Folio-Prepare": "1"}


class DocumentsTest(unittest.TestCase):
    def test_jpeg_orientation_and_alpha_png(self):
        image = Image.new("RGB", (60, 40), "#cc4400")
        tags = image.getexif()
        tags[274] = 6
        jpeg = encoded(image, "JPEG", exif=tags)
        self.assertEqual(decode_pages(jpeg)[0].size, (40, 60))
        transparent = encoded(Image.new("RGBA", (40, 40)), "PNG")
        self.assertEqual(decode_pages(transparent)[0].getpixel((0, 0)), (255, 255, 255))

    def test_pdf_page_order_and_limit(self):
        first = Image.new("RGB", (80, 120), "white")
        second = Image.new("RGB", (120, 80), "white")
        pdf = encoded(first, "PDF", save_all=True, append_images=[second])
        pages = decode_pages(pdf)
        self.assertEqual(len(pages), 2)
        self.assertLess(pages[0].width, pages[0].height)
        self.assertGreater(pages[1].width, pages[1].height)
        oversized = encoded(first, "PDF", save_all=True, append_images=[second] * 5)
        with self.assertRaisesRegex(DocumentError, "1 a 5 páginas"):
            decode_pages(oversized)

    def test_text_table_and_boxes(self):
        image = Image.new("RGB", (100, 120), "white")
        result = page_result(image, {"parsing_res_list": [
            SimpleNamespace(content="Factura\nProforma", label="text", bbox=[-1, 4, 80, 40]),
            SimpleNamespace(
                content="<table><tr><th>Modelo</th><th>Precio</th></tr>"
                        "<tr><td>Toyota &amp; Nissan</td><td>45.000</td></tr></table>",
                label="table",
                bbox=[0, 40, 102, 120],
            ),
            SimpleNamespace(content="Una nota", label="text", bbox=None),
        ]})
        self.assertEqual(result["blocks"], [
            {"text": "Factura\nProforma", "bbox": [0, 4, 80, 40]},
            {"text": "Modelo\tPrecio\nToyota & Nissan\t45.000", "bbox": [0, 40, 100, 120]},
            {"text": "Una nota", "bbox": None},
        ])
        self.assertTrue(result["image"].startswith("data:image/jpeg;base64,"))


class ApiTest(unittest.TestCase):
    def setUp(self):
        with patch("ocr.server.find_spec", return_value=object()):
            self.client = self.enterContext(TestClient(create_app(), base_url=URL))

    def post(self, data, **headers):
        return self.client.post("/api/ocr", content=data, headers={**OCR_HEADERS, **headers})

    def test_local_edition_and_health(self):
        with (
            patch("ocr.server.models_ready", return_value=False),
            patch("ocr.server.webgpu_ready", return_value=False),
        ):
            page = self.client.get("/")
            health = self.client.get("/api/health")
        self.assertEqual(page.status_code, 200)
        self.assertIn('<html lang="es-PY" data-ocr="true" data-ocr-cpu="false">', page.text)
        self.assertIn("connect-src 'self'", page.text)
        self.assertIn("script-src 'unsafe-inline';", page.text)
        self.assertEqual(page.headers["Cache-Control"], "no-store")
        self.assertFalse(health.json()["model_ready"])
        self.assertFalse(health.json()["webgpu_ready"])

    def test_origin_host_and_header_are_checked(self):
        for headers in (
            {"Origin": "https://example.test"},
            {"Host": "example.test"},
            {"Sec-Fetch-Site": "same-site"},
            {"X-Folio-OCR": ""},
        ):
            with self.subTest(headers=headers):
                rejected = self.post(b"document", **headers)
                self.assertEqual(rejected.status_code, 403)
                self.assertIsInstance(rejected.json()["detail"], str)
                self.assertEqual(rejected.headers["Cache-Control"], "no-store")
                self.assertNotIn("Access-Control-Allow-Origin", rejected.headers)

    def test_upload_limits_against_declared_and_actual_size(self):
        self.assertEqual(self.post(b"", **{"Content-Length": str(MAX_BYTES + 1)}).status_code, 413)
        self.assertEqual(self.post(iter([b"1" * MAX_BYTES, b"2"])).status_code, 413)
        self.assertEqual(self.post(b"").status_code, 400)
        self.assertEqual(self.post(b"x", **{"Content-Type": "text/plain"}).status_code, 415)
        with patch("ocr.server.models_ready", return_value=True):
            self.assertEqual(self.post(b"corrupt image").status_code, 422)

    def test_uninstalled_models_and_busy_scan(self):
        with patch("ocr.server.models_ready", return_value=False):
            self.assertEqual(self.post(b"document").status_code, 503)

        started = Event()
        finish = Event()
        inference_threads = set()

        def blocking_scan(_):
            inference_threads.add(get_ident())
            started.set()
            finish.wait(3)
            return {"pages": []}

        with (
            patch("ocr.server.models_ready", return_value=True),
            patch.object(Reader, "scan", side_effect=blocking_scan),
            ThreadPoolExecutor(max_workers=2) as executor,
        ):
            first = executor.submit(self.post, b"document")
            try:
                self.assertTrue(started.wait(3))
                self.assertEqual(self.post(b"another document").status_code, 429)
            finally:
                finish.set()
            self.assertEqual(first.result().status_code, 200)
            self.assertEqual(self.post(b"another document").status_code, 200)
            self.assertEqual(len(inference_threads), 1)

    @unittest.skipUnless(os.environ.get("FOLIO_REAL_OCR") == "1", "requiere modelos instalados")
    def test_real_vehicle_photo_and_pdf(self):
        image = vehicle_sheet()
        pdf = encoded(image, "PDF")
        jpeg = encoded(image, "JPEG", quality=94)
        for file_type, data in (("JPG", jpeg), ("PDF", pdf)):
            with self.subTest(file_type=file_type):
                result = self.post(data)
                self.assertEqual(result.status_code, 200, result.text)
                pages = result.json()["pages"]
                self.assertEqual(len(pages), 1)
                self.assertTrue(pages[0]["image"].startswith("data:image/jpeg;base64,"))
                recognized = "\n".join(block["text"] for block in pages[0]["blocks"])
                for value in ("Hilux", "2025", "JTFABCD47P0123456", "45.000"):
                    self.assertIn(value, recognized)
                self.assertTrue(any(block["bbox"] for block in pages[0]["blocks"]))


class WebGpuApiTest(unittest.TestCase):
    def setUp(self):
        self.ready = self.enterContext(patch("ocr.server.webgpu_ready", return_value=True))
        with patch("ocr.server.find_spec", return_value=None):
            app = create_app(office_settings="unused-settings.bin")
        self.client = self.enterContext(TestClient(app, base_url=URL))

    def prepare(self, content, **headers):
        return self.client.post("/api/ocr", content=content, headers={**PREPARE_HEADERS, **headers})

    def test_webgpu_capability_and_csp_are_enabled_without_paddle(self):
        with patch("ocr.server.models_ready", return_value=True):
            page = self.client.get("/")
            health = self.client.get("/api/health").json()
        self.assertIn('data-ocr-cpu="false"', page.text)
        self.assertIn('data-ocr-webgpu="true"', page.text)
        self.assertIn('data-ocr-provider="runpod"', page.text)
        self.assertIn(f"script-src 'unsafe-inline' 'wasm-unsafe-eval' {URL}/ocr-webgpu/;", page.text)
        self.assertNotIn("blob:", page.text.split('http-equiv="Content-Security-Policy"', 1)[1].split(">", 1)[0])
        self.assertFalse(health["model_ready"])
        self.assertTrue(health["webgpu_ready"])

    def test_prepare_rasterizes_jpeg_and_pdf_without_any_recognizer(self):
        image = Image.new("RGB", (80, 120), "white")
        second = Image.new("RGB", (120, 80), "white")
        jpeg = encoded(image, "JPEG")
        pdf = encoded(image, "PDF", save_all=True, append_images=[second])
        with (
            patch("ocr.server.models_ready") as cpu_models,
            patch.object(Reader, "scan") as local,
            patch("ocr.office.scan_with_fallback") as remote,
        ):
            for content, dimensions in ((jpeg, [(80, 120)]), (pdf, [(200, 300), (300, 200)])):
                with self.subTest(dimensions=dimensions):
                    result = self.prepare(content)
                    self.assertEqual(result.status_code, 200)
                    prepared = result.json()["pages"]
                    self.assertEqual([(page["width"], page["height"]) for page in prepared], dimensions)
                    self.assertTrue(all(page["image"].startswith("data:image/jpeg;base64,") for page in prepared))
                    self.assertTrue(all(page["blocks"] == [] for page in prepared))
            cpu_models.assert_not_called()
            local.assert_not_called()
            remote.assert_not_called()

    def test_prepare_rejects_ambiguous_mode_untrusted_source_and_bad_uploads(self):
        cases = (
            (b"x", {"X-Folio-Remote": "1"}, 400),
            (b"x", {"X-Folio-Prepare": "invalid", "X-Folio-Remote": "1"}, 400),
            (b"x", {"Origin": "https://example.test"}, 403),
            (b"x", {"X-Folio-OCR": ""}, 403),
            (b"x", {"Content-Type": "text/plain"}, 415),
            (b"x", {"Content-Length": str(MAX_BYTES + 1)}, 413),
            (iter([b"x" * MAX_BYTES, b"y"]), {}, 413),
            (b"", {}, 400),
            (b"x", {}, 422),
        )
        with patch("ocr.office.scan_with_fallback") as remote:
            for content, headers, status in cases:
                with self.subTest(headers=headers, status=status):
                    self.assertEqual(self.prepare(content, **headers).status_code, status)
            remote.assert_not_called()
        self.ready.return_value = False
        self.assertEqual(self.prepare(b"x").status_code, 503)

    def test_only_ready_allowlisted_assets_are_served_to_the_local_origin(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        root = directory / "models"
        root.mkdir()
        (root / "runtime.wasm").write_bytes(b"wasm")
        (root / "runtime.mjs").write_text("export {}", encoding="utf-8")
        (root / "private.txt").write_text("private", encoding="utf-8")
        (directory / "elsewhere.onnx").write_bytes(b"private")
        files = ("runtime.wasm", "runtime.mjs")
        with patch("ocr.server.WEBGPU_ROOT", root), patch("ocr.server.WEBGPU_FILES", files):
            wasm = self.client.get("/ocr-webgpu/runtime.wasm")
            self.assertEqual(wasm.content, b"wasm")
            self.assertEqual(wasm.headers["Content-Type"], "application/wasm")
            self.assertEqual(wasm.headers["Cross-Origin-Resource-Policy"], "same-origin")
            self.assertEqual(wasm.headers["Cache-Control"], "no-store")
            js = self.client.head("/ocr-webgpu/runtime.mjs")
            self.assertEqual(js.status_code, 200)
            self.assertTrue(js.headers["Content-Type"].startswith("text/javascript"))
            for path in ("private.txt", "%2e%2e%2felsewhere.onnx"):
                with self.subTest(path=path):
                    self.assertEqual(self.client.get(f"/ocr-webgpu/{path}").status_code, 404)
            for headers in ({"Origin": "https://example.test"}, {"Sec-Fetch-Site": "cross-site"}):
                self.assertEqual(self.client.get("/ocr-webgpu/runtime.wasm", headers=headers).status_code, 403)
            self.ready.return_value = False
            self.assertEqual(self.client.get("/ocr-webgpu/runtime.wasm").status_code, 404)

    def test_assets_do_not_follow_symlinks(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        root = directory / "models"
        root.mkdir()
        target = directory / "elsewhere.onnx"
        target.write_bytes(b"private")
        try:
            (root / "model.onnx").symlink_to(target)
        except OSError as error:
            self.skipTest(f"No se pueden crear enlaces simbólicos: {error}")
        with patch("ocr.server.WEBGPU_ROOT", root), patch("ocr.server.WEBGPU_FILES", ("model.onnx",)):
            self.assertEqual(self.client.get("/ocr-webgpu/model.onnx").status_code, 404)


if __name__ == "__main__":
    unittest.main()
