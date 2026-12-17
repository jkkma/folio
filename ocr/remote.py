"""Optional page transport. The local server never enables this by default."""

from io import BytesIO
import re

from .document import block_bbox, decode_pages, reviewed_page


def runpod_client(endpoint, key, token, *, timeout=110):
    import httpx

    if not re.fullmatch("[a-z0-9]{6,64}", endpoint):
        raise ValueError("Identificador de Runpod no válido.")
    if not key or not token:
        raise ValueError("Faltan las credenciales de Runpod.")
    return httpx.Client(
        base_url=f"https://{endpoint}.api.runpod.ai",
        headers={"Authorization": "Bearer " + key, "X-Folio-Token": token},
        timeout=httpx.Timeout(timeout, connect=8, write=40),
        follow_redirects=False, trust_env=False,
    )


def page_png(image):
    # Pixels only. Never forward PDF metadata, extra pages or camera EXIF tags.
    with image.copy() as clean, BytesIO() as stream:
        clean.info.clear()
        clean.save(stream, format="PNG", compress_level=1)
        return stream.getvalue()


def scan_document(data, client, *, check_ready=False):
    """Use a configured, authenticated HTTP client to recognize one page at a time."""
    images = decode_pages(data)
    if check_ready:
        # Warm up an idle worker before sending any page. A cold proxy can reject
        # a request before it reaches the worker. Only a body-free probe is retried.
        ready = client.get("/ping")
        if ready.status_code in (502, 503):
            ready = client.get("/ping")
        ready.raise_for_status()
        if ready.json().get("ready") is not True:
            raise ValueError("El servicio de OCR no está disponible.")
    pages = []
    for image in images:
        response = client.post("/ocr", content=page_png(image), headers={"Content-Type": "image/png"})
        response.raise_for_status()
        blocks = []
        raw = response.json()["blocks"]
        if not isinstance(raw, list):
            raise ValueError("Respuesta de OCR no válida.")
        for block in raw:
            if not isinstance(block["text"], str):
                raise ValueError("Texto de OCR no válido.")
            box = block_bbox(block["bbox"], *image.size)
            if block["bbox"] is not None and box is None:
                raise ValueError("Recuadro de OCR no válido.")
            blocks.append({
                "text": block["text"],
                "bbox": box,
            })
        pages.append(reviewed_page(image, blocks))
    return {"pages": pages}
