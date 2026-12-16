from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import os
from threading import Event, get_ident
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from ocr.document import MAX_BYTES, DocumentError, decode_pages, page_result
from ocr.server import Reader, create_app


URL = "http://127.0.0.1:8765"
OCR_HEADERS = {"Content-Type": "application/octet-stream", "X-Folio-OCR": "1", "Origin": URL}


def encoded(image, format, **options):
    stream = BytesIO()
    image.save(stream, format=format, **options)
    return stream.getvalue()


def vehicle_sheet():
    lines = [
        "FACTURA PROFORMA",
        "Vehículo: Toyota Hilux",
        "Año: 2025",
        "Chasis: JTFABCD47P0123456",
        "Color: Blanco",
        "Precio total: USD 45.000",
    ]
    image = Image.new("RGB", (1000, 650), "#fcfbf4")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=42)
    for index, line in enumerate(lines):
        draw.text((65, 63 + index * 83), line, font=font, fill="#232629")
    return image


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
        self.client = self.enterContext(TestClient(create_app(), base_url=URL))

    def post(self, data, **headers):
        return self.client.post("/api/ocr", content=data, headers={**OCR_HEADERS, **headers})

    def test_local_edition_and_health(self):
        page = self.client.get("/")
        self.assertEqual(page.status_code, 200)
        self.assertIn('<html lang="es-PY" data-ocr="true">', page.text)
        self.assertIn("connect-src 'self'", page.text)
        self.assertEqual(page.headers["Cache-Control"], "no-store")
        with patch("ocr.server.models_ready", return_value=False):
            health = self.client.get("/api/health")
        self.assertEqual(health.json()["model_ready"], False)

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


if __name__ == "__main__":
    unittest.main()
