"""Serve Folio and its OCR API on the same loopback origin."""

import argparse
from asyncio import CancelledError, get_running_loop, shield
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from io import BytesIO
from threading import Lock

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from starlette.requests import ClientDisconnect
import uvicorn

from .document import DocumentError, MAX_BYTES
from .launcher import CHECKOUT, HOST, INSTANCE, PORT, parse_port
from .models import models_ready
from .reader import ModelError, Reader


HTML = CHECKOUT / "Folio.html"


def create_app(port=PORT, *, office_settings=None):
    host = f"{HOST}:{port}"
    origin = f"http://{host}"
    active = Lock()

    @asynccontextmanager
    async def lifespan(service):
        # Paddle reuses its native predictors on the thread that loaded the models.
        with ThreadPoolExecutor(max_workers=1, thread_name_prefix="folio-ocr") as worker:
            service.state.ocr_worker = worker
            service.state.reader = Reader()
            yield

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    security_headers = {
        "Cache-Control": "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "frame-ancestors 'none'",
    }

    @app.middleware("http")
    async def protect_origin(request: Request, call_next):
        headers = request.headers
        if (
            headers.get("host") != host
            or headers.get("origin", origin) != origin
            or headers.get("sec-fetch-site") in ("cross-site", "same-site")
        ):
            return JSONResponse(
                {"detail": "Abrí Folio desde su dirección local."},
                status_code=403,
                headers=security_headers,
            )
        response = await call_next(request)
        response.headers.update(security_headers)
        return response

    @app.get("/", response_class=HTMLResponse)
    def index():
        try:
            html = HTML.read_text(encoding="utf-8")
        except OSError:
            raise HTTPException(503, "Generá Folio.html con npm run build.") from None
        if '<html lang="es-PY">' not in html or "connect-src 'none'" not in html:
            raise HTTPException(503, "Volvé a generar Folio.html con npm run build.")
        provider = ' data-ocr-provider="runpod"' if office_settings is not None else ''
        return html.replace(
            '<html lang="es-PY">', f'<html lang="es-PY" data-ocr="true"{provider}>', 1
        ).replace("connect-src 'none'", "connect-src 'self'", 1)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "app": "folio", "instance": INSTANCE, "model_ready": models_ready()}

    def read_document(reader, payload, use_remote):
        try:
            if use_remote:
                from .office import scan_with_fallback

                return scan_with_fallback(reader, payload, office_settings)
            return reader.scan(payload)
        finally:
            active.release()

    @app.post("/api/ocr")
    async def scan(request: Request):
        if request.headers.get("x-folio-ocr") != "1":
            raise HTTPException(403, "Abrí Folio desde su dirección local para escanear.")
        if request.headers.get("content-type") != "application/octet-stream":
            raise HTTPException(415, "Enviá un archivo JPG, PNG o PDF.")
        limit_message = "El archivo supera los 16 MiB. Reducilo y volvé a intentar."
        try:
            content_length = int(request.headers.get("content-length", "0"))
        except ValueError:
            raise HTTPException(400, "No se pudo leer el tamaño del archivo.") from None
        if content_length > MAX_BYTES:
            raise HTTPException(413, limit_message)
        if not active.acquire(blocking=False):
            raise HTTPException(429, "Folio ya está escaneando un archivo. Volvé a intentar en un momento.")
        submitted = False
        try:
            with BytesIO() as upload:
                try:
                    async for chunk in request.stream():
                        if upload.tell() + len(chunk) > MAX_BYTES:
                            raise HTTPException(413, limit_message)
                        upload.write(chunk)
                except ClientDisconnect:
                    raise HTTPException(400, "Se interrumpió la lectura del archivo.") from None
                if not upload.tell():
                    raise HTTPException(400, "El archivo está vacío.")
                if not models_ready():
                    raise HTTPException(503, "Instalá los modelos de OCR de Folio antes de escanear.")
                # Old tabs with local-only notices must continue to scan locally.
                use_remote = office_settings is not None and request.headers.get("x-folio-remote") == "1"
                pending = get_running_loop().run_in_executor(
                    app.state.ocr_worker, read_document, app.state.reader, upload.getvalue(), use_remote
                )
                submitted = True
            # A disconnected browser must not discard or unlock a running inference.
            try:
                return await shield(pending)
            except CancelledError:
                pending.add_done_callback(lambda job: job.exception() if not job.cancelled() else None)
                raise
        except DocumentError as error:
            raise HTTPException(422, str(error)) from None
        except ModelError:
            raise HTTPException(503, "No se pudo iniciar el reconocimiento. Revisá la instalación de OCR de Folio.") from None
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(500, "Folio no pudo reconocer el documento. Probá con una imagen o PDF más claro.") from None
        finally:
            if not submitted:
                active.release()

    return app


def serve(port, *, office_settings=None):
    uvicorn.run(create_app(port, office_settings=office_settings), host=HOST, port=port,
                access_log=False, proxy_headers=False)


def main():
    parser = argparse.ArgumentParser(description="Abre la edición local de Folio.")
    parser.add_argument("--port", type=parse_port, default=PORT)
    serve(parser.parse_args().port)


if __name__ == "__main__":
    main()
