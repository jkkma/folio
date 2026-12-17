from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr
from io import BytesIO, StringIO
import os
from threading import Event, get_ident
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from PIL import Image

from ocr.document import DocumentError, MAX_EDGE, decode_pages
from ocr.office import scan_with_fallback
from ocr.reader import ModelError, Reader
from ocr.remote import page_png, scan_document
from ocr.worker import create_worker
from ocr.server import create_app
from tests.benchmark_ocr import EXPECTED, check_result, run, worker_client
from tests.vehicle_invoice import encoded, vehicle_sheet


TOKEN = "fixture-only-" * 3
HEADERS = {"Content-Type": "image/png", "X-Folio-Token": TOKEN}


class OfficeGatewayTest(TestCase):
    def test_remote_requires_server_config_and_current_tab(self):
        base = "http://127.0.0.1:8765"
        headers = {"X-Folio-OCR": "1", "Content-Type": "application/octet-stream", "Origin": base}
        with (
            patch("ocr.server.find_spec", return_value=object()),
            patch("ocr.server.models_ready", return_value=True),
            patch.object(Reader, "scan", return_value={"pages": []}) as local,
            patch("ocr.office.scan_with_fallback", return_value={"pages": [], "provider": "runpod"}) as remote,
        ):
            for configured, current in ((False, False), (False, True), (True, False), (True, True)):
                with self.subTest(configured=configured, current=current):
                    app = create_app(office_settings="test.bin" if configured else None)
                    opt_in = {"X-Folio-Remote": "1"} if current else {}
                    with TestClient(app, base_url=base) as client:
                        root = client.get("/").text.split(">", 2)
                        self.assertEqual('data-ocr-provider="runpod"' in ">".join(root[:2]), configured)
                        response = client.post("/api/ocr", headers={**headers, **opt_in}, content=b"fiction")
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.json().get("provider") == "runpod", configured and current)
            self.assertEqual(local.call_count, 3)
            remote.assert_called_once()

    def test_recover_locally_on_transport_auth_or_bad_response(self):
        import httpx

        image = encoded(vehicle_sheet(), "JPEG")
        reader = Mock()
        reader.scan.return_value = {"pages": []}
        settings = {"endpoint": "testfixture", "key": "fake", "token": TOKEN}
        with patch("ocr.office.read_settings", return_value=settings):
            for failure in (httpx.ReadTimeout("test"), httpx.Response(401), httpx.Response(503),
                            httpx.Response(200, json={"blocks": "invalid"})):
                seen = []

                def respond(request):
                    seen.append(request.url.path)
                    if request.url.path == "/ping":
                        return httpx.Response(200, json={"ready": True})
                    if isinstance(failure, Exception):
                        raise failure
                    return failure

                client = httpx.Client(transport=httpx.MockTransport(respond), base_url="https://test.invalid")
                with patch("ocr.office.runpod_client", return_value=client):
                    outcome = scan_with_fallback(reader, image, "test.bin")
                self.assertEqual(outcome, {"pages": [], "provider": "local"})
                self.assertEqual(seen, ["/ping", "/ocr"])
        self.assertEqual(reader.scan.call_count, 4)
        reader.scan.assert_called_with(image)
        with patch("ocr.office.read_settings", side_effect=OSError):
            self.assertEqual(scan_with_fallback(reader, image, "missing.bin")["provider"], "local")

    def test_invalid_input_never_reaches_gpu_or_cpu(self):
        reader = Mock()
        with (
            patch("ocr.office.read_settings", return_value={"endpoint": "testid", "key": "k", "token": TOKEN}),
            patch("ocr.office.runpod_client") as client,
            self.assertRaises(DocumentError),
        ):
            scan_with_fallback(reader, b"invalid", "test.bin")
        client.return_value.__enter__.return_value.post.assert_not_called()
        client.return_value.__enter__.return_value.get.assert_not_called()
        reader.scan.assert_not_called()

    def test_cold_gateway_retries_only_empty_health_check(self):
        import httpx

        for sequence in ([502, 200], [503, 503], [401]):
            calls = []

            def respond(request):
                calls.append(request.url.path)
                if request.url.path == "/ping":
                    self.assertEqual(request.content, b"")
                    return httpx.Response(sequence[len(calls) - 1], json={"ready": True})
                return httpx.Response(200, json={"blocks": [{"text": "Toyota", "bbox": [0, 1, 2, 3]}]})

            client = httpx.Client(transport=httpx.MockTransport(respond), base_url="https://test.invalid")
            reader = Mock()
            reader.scan.return_value = {"pages": []}
            settings = {"endpoint": "testfixture", "key": "fake", "token": TOKEN}
            with patch("ocr.office.read_settings", return_value=settings), patch("ocr.office.runpod_client", return_value=client):
                outcome = scan_with_fallback(reader, encoded(vehicle_sheet(), "JPEG"), "test.bin")
            passed = sequence[-1] == 200
            self.assertEqual(calls, ["/ping"] * len(sequence) + (["/ocr"] if passed else []))
            self.assertEqual(outcome["provider"], "runpod" if passed else "local")
            self.assertEqual(reader.scan.called, not passed)


class WorkerTest(TestCase):
    def setUp(self):
        self.threads = []
        self.pixels = []
        self.enterContext(patch("ocr.worker.models_ready", return_value=True))

        def predict(bgr):
            self.threads.append(get_ident())
            self.pixels.append(bgr[:, :, ::-1].tobytes())
            block = SimpleNamespace(content=" ".join(EXPECTED), label="text", bbox=[3, 4, 18, 20])
            return [{"parsing_res_list": [block]}]

        def load_model(reader):
            self.assertEqual(reader.device, "gpu:0")
            self.threads.append(get_ident())
            return SimpleNamespace(predict=predict)

        self.enterContext(patch.object(Reader, "load_model", load_model))
        self.client = self.enterContext(TestClient(create_worker(TOKEN), headers={"X-Folio-Token": TOKEN}))

    def test_preview_local_and_pixels_preserved(self):
        source = vehicle_sheet()
        tags = source.getexif()
        tags[270] = "PRIVATE_DESCRIPTION"
        jpeg = encoded(source, "JPEG", quality=94, exif=tags)
        page = decode_pages(jpeg)[0]
        png = page_png(page)
        self.assertFalse(Image.open(BytesIO(png)).info)
        self.assertNotIn(b"PRIVATE_DESCRIPTION", png)
        response = self.client.post("/ocr", content=png, headers=HEADERS)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(response.json(), {"blocks": [{"text": " ".join(EXPECTED), "bbox": [3, 4, 18, 20]}]})
        self.assertEqual(self.pixels, [page.tobytes()])
        self.assertTrue(check_result(scan_document(jpeg, self.client))["passed"])
        second = Image.new("RGB", (32, 24), "red")
        pdf = encoded(source, "PDF", save_all=True, append_images=[second])
        pages = scan_document(pdf, self.client)["pages"]
        self.assertEqual([p["width"] for p in pages], [2500, 80])
        self.assertEqual(self.pixels[-2:], [p.tobytes() for p in decode_pages(pdf)])
        self.assertEqual(len(set(self.threads)), 1)
        self.assertNotEqual(get_ident(), self.threads[0])

    def test_authentication_limits_and_formats(self):
        self.assertEqual(self.client.get("/ping").status_code, 200)
        with self.assertRaises(ValueError):
            create_worker("")
        self.assertEqual(self.client.post("/ocr", headers={"X-Folio-Token": "wrong"}).status_code, 403)
        self.assertEqual(self.client.post("/ocr", content=b"file").status_code, 415)
        for payload in (b"bad", encoded(vehicle_sheet(), "JPEG"),
                        page_png(Image.new("RGB", (1, MAX_EDGE + 1)))):
            self.assertEqual(self.client.post("/ocr", content=payload, headers=HEADERS).status_code, 422)
        with patch("ocr.worker.MAX_PNG", 4):
            response = self.client.post("/ocr", content=iter([b"123", b"45"]), headers=HEADERS)
            self.assertEqual(response.status_code, 413)
        self.assertFalse(self.pixels)

    def test_busy_and_recovery(self):
        started, release = Event(), Event()
        png = page_png(vehicle_sheet())

        def fail(*_):
            started.set()
            release.wait(3)
            raise RuntimeError("private failure")

        def post():
            return self.client.post("/ocr", content=png, headers=HEADERS)

        with patch.object(Reader, "recognize", fail), ThreadPoolExecutor(max_workers=1) as executor:
            first = executor.submit(post)
            try:
                self.assertTrue(started.wait(3))
                self.assertEqual(post().status_code, 429)
            finally:
                release.set()
            response = first.result()
            self.assertEqual(response.status_code, 500)
            self.assertNotIn("private failure", response.text)
        self.assertEqual(post().status_code, 200)


class BenchmarkTest(TestCase):
    def test_default_local_reader_and_benchmark_agree(self):
        def load(reader):
            self.assertEqual(reader.device, "cpu")
            block = SimpleNamespace(content=" ".join(EXPECTED), label="text", bbox=[0, 0, 300, 40])
            return SimpleNamespace(predict=lambda bgr: [{"parsing_res_list": [block]}])

        with patch.object(Reader, "load_model", load), patch("ocr.worker.models_ready", return_value=True):
            image = encoded(vehicle_sheet(), "JPEG", quality=94)
            local = Reader().scan(image)
            with worker_client("cpu", None) as client:
                self.assertEqual(scan_document(image, client), local)
            with redirect_stderr(StringIO()):
                report = run("cpu", repeat=1)
                smoke = run("cpu", repeat=0)
        self.assertTrue(report["passed"])
        self.assertTrue(smoke["passed"])
        self.assertEqual(len(smoke["samples"]), 2)
        self.assertEqual(smoke["repeat_median_s"], {})
        self.assertEqual(len(report["samples"]), 4)
        self.assertEqual(set(report["repeat_median_s"]), {"jpg", "pdf"})
        self.assertGreaterEqual(report["first_result_s"], report["worker_startup_s"])

    def test_gpu_refuses_cpu_fallback(self):
        paddle = SimpleNamespace(is_compiled_with_cuda=lambda: False)
        with patch.dict("sys.modules", {"paddle": paddle}), self.assertRaises(ModelError):
            Reader("gpu:0").load_model()

    def test_native_gpu_configuration(self):
        paddle = Mock()
        paddle.device.cuda.device_count.return_value = 1
        ocr = Mock()
        with patch.dict("sys.modules", {"paddle": paddle, "paddleocr": ocr}):
            Reader("gpu:0").load_model()
        paddle.set_device.assert_called_once_with("gpu:0")
        config = ocr.PaddleOCRVL.call_args.kwargs
        self.assertEqual(config["device"], "gpu:0")
        self.assertEqual(config["pipeline_version"], "v1.8")
        self.assertEqual(config["vl_rec_backend"], "native")
        self.assertIn("PP-DocLayoutV4", config["layout_detection_model_dir"])
        self.assertIn("PaddleOCR-VL-1.8", config["vl_rec_model_dir"])

    def test_existing_endpoint_transport(self):
        import httpx

        def respond(request):
            self.assertEqual(str(request.url), "https://testfixture.api.runpod.ai/ocr")
            self.assertEqual(request.headers["Authorization"], "Bearer fake-key")
            self.assertEqual(request.headers["X-Folio-Token"], TOKEN)
            self.assertEqual(request.headers["Content-Type"], "image/png")
            self.assertTrue(request.content.startswith(b"\x89PNG"))
            return httpx.Response(200, json={"blocks": [{"text": "Hilux", "bbox": [1, 2, 3, 4]}]})

        client_type = httpx.Client

        def isolated_client(**config):
            self.assertFalse(config["follow_redirects"])
            self.assertFalse(config["trust_env"])
            return client_type(transport=httpx.MockTransport(respond), **config)

        with (
            patch.dict(os.environ, RUNPOD_API_KEY="fake-key", FOLIO_WORKER_TOKEN=TOKEN),
            patch("httpx.Client", isolated_client),
            worker_client("endpoint", "testfixture") as client,
        ):
            result = scan_document(encoded(vehicle_sheet(), "PDF"), client)
        self.assertEqual(result["pages"][0]["blocks"][0]["text"], "Hilux")

    def test_benchmark_rejects_arbitrary_urls_and_bad_ocr(self):
        with self.assertRaises(ValueError), worker_client("endpoint", "example.org/path"):
            self.fail("invalid endpoint accepted")
        for blocks in ([{"text": " ".join(EXPECTED), "bbox": None}],
                       [{"text": "Hilux", "bbox": [1, 2, 3, 4]}]):
            result = {"pages": [{"blocks": blocks, "image": "data:image/jpeg;base64,example"}]}
            self.assertFalse(check_result(result)["passed"])
