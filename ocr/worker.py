"""Single-GPU HTTP worker for private Runpod load balancing endpoints."""

from asyncio import get_running_loop, shield
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from hashlib import sha256
from io import BytesIO
import os
from secrets import compare_digest
from threading import Lock

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from PIL import Image

from .document import MAX_EDGE
from .models import models_ready
from .reader import Reader


# A lossless RGB page can be larger than the original compressed PDF or JPEG.
MAX_PNG = 28_000_000


def recognize_png(reader, data):
    try:
        with Image.open(BytesIO(data), formats=("PNG",)) as image:
            if image.mode != "RGB" or max(image.size) > MAX_EDGE or image.n_frames != 1:
                raise ValueError
            image.load()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(422, "Página no válida.") from None
    return {"blocks": reader.recognize(image)}


def create_worker(token=None, *, reader=None, token_hash=None):
    if token and token.isascii() and len(token) >= 32:
        token_hash = sha256(token.encode("ascii")).hexdigest()
    if not token_hash or len(token_hash) != 64 or not all(c in "0123456789abcdef" for c in token_hash):
        raise ValueError("Configurá un token de acceso al servicio de OCR.")
    reader = reader if reader is not None else Reader("gpu:0")
    busy = Lock()

    @asynccontextmanager
    async def lifespan(app):
        if not models_ready():
            raise RuntimeError("Faltan los modelos de Folio.")
        with ThreadPoolExecutor(max_workers=1, thread_name_prefix="folio-inference") as executor:
            app.state.executor = executor
            reader.model = await get_running_loop().run_in_executor(executor, reader.load_model)
            yield

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    @app.get("/ping")
    async def ping():
        return {"ready": True}

    @app.post("/ocr")
    async def ocr(request: Request):
        supplied = request.headers.get("x-folio-token", "")
        if not supplied.isascii() or len(supplied) < 32 or not compare_digest(
            token_hash, sha256(supplied.encode("ascii")).hexdigest()
        ):
            raise HTTPException(403, "Acceso denegado.")
        if request.headers.get("content-type") != "image/png":
            raise HTTPException(415, "Enviá una página PNG.")
        if not busy.acquire(blocking=False):
            raise HTTPException(429, "GPU ocupada.")
        submitted = False
        try:
            with BytesIO() as data:
                async for chunk in request.stream():
                    if data.tell() + len(chunk) > MAX_PNG:
                        raise HTTPException(413, "Página demasiado grande.")
                    data.write(chunk)
                pending = get_running_loop().run_in_executor(
                    app.state.executor, recognize_png, reader, data.getvalue()
                )
                # A lost connection must not release a still-running predictor.
                pending.add_done_callback(lambda _: busy.release())
                submitted = True
            result = await shield(pending)
            return JSONResponse(result, headers={"Cache-Control": "no-store"})
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(500, "No se pudo reconocer la página.") from None
        finally:
            if not submitted:
                busy.release()

    return app


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        create_worker(os.environ.get("FOLIO_WORKER_TOKEN"), token_hash=os.environ.get("FOLIO_TOKEN_SHA256")),
        host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), access_log=False,
    )
