"""Decode documents in memory and normalize PaddleOCR's page results."""

from base64 import b64encode
from html.parser import HTMLParser
from io import BytesIO
from math import isfinite

from PIL import Image, ImageOps, UnidentifiedImageError


MAX_BYTES = 16 * 1024 * 1024
MAX_PAGES = 5
MAX_IMAGE_PIXELS = 32_000_000
MAX_EDGE = 3000


class DocumentError(ValueError):
    pass


def image_pages(data):
    try:
        with Image.open(BytesIO(data), formats=("JPEG", "PNG")) as image:
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise DocumentError("La imagen es demasiado grande. Reducila y volvé a intentar.")
            if getattr(image, "n_frames", 1) != 1:
                raise DocumentError("Elegí una imagen fija en formato JPG o PNG.")
            image = ImageOps.exif_transpose(image)
            image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
            if image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info:
                rgba = image.convert("RGBA")
                background = Image.new("RGB", image.size, "white")
                background.paste(rgba, mask=rgba.getchannel("A"))
                return [background]
            return [image.convert("RGB")]
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
        raise DocumentError("La imagen es demasiado grande. Reducila y volvé a intentar.") from error
    except (UnidentifiedImageError, OSError, SyntaxError) as error:
        raise DocumentError("No se pudo abrir la imagen. Elegí un archivo JPG o PNG válido.") from error


def pdf_pages(data):
    import pypdfium2 as pdfium

    try:
        pdf = pdfium.PdfDocument(data)
        try:
            count = len(pdf)
            if count == 0 or count > MAX_PAGES:
                raise DocumentError("Elegí un PDF de 1 a 5 páginas.")
            pages = []
            for index in range(count):
                page = pdf[index]
                try:
                    width, height = page.get_size()
                    if not all(isfinite(size) and size > 0 for size in (width, height)):
                        raise DocumentError("El PDF contiene una página de tamaño inválido.")
                    scale = min(180 / 72, MAX_EDGE / max(width, height))
                    bitmap = page.render(scale=scale, fill_color=(255, 255, 255, 255))
                    try:
                        pages.append(bitmap.to_pil().convert("RGB"))
                    finally:
                        bitmap.close()
                finally:
                    page.close()
            return pages
        finally:
            pdf.close()
    except (pdfium.PdfiumError, OSError, OverflowError) as error:
        raise DocumentError("No se pudo abrir el PDF. Elegí un PDF válido y sin contraseña.") from error


def decode_pages(data):
    if data.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")):
        return image_pages(data)
    if b"%PDF-" in data[:1024]:
        return pdf_pages(data)
    raise DocumentError("Elegí un archivo JPG, PNG o PDF.")


class TableText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []
        elif tag == "br" and self.cell is not None:
            self.cell.append(" ")

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.rows.append("\t".join(self.row))
            self.row = None
            self.cell = None


def block_bbox(raw, width, height):
    try:
        if len(raw) != 4:
            return None
        coordinates = [float(value) for value in raw]
    except (TypeError, ValueError):
        return None
    if not all(map(isfinite, coordinates)):
        return None
    x0, y0, x1, y1 = coordinates
    bounds = [
        round(min(width, max(0, x0))),
        round(min(height, max(0, y0))),
        round(min(width, max(0, x1))),
        round(min(height, max(0, y1))),
    ]
    return bounds if bounds[0] < bounds[2] and bounds[1] < bounds[3] else None


def page_blocks(image, result):
    blocks = []
    for block in result["parsing_res_list"]:
        text = block.content or ""
        if block.label == "table" and "<table" in text.lower():
            table = TableText()
            table.feed(text)
            table.close()
            if table.rows:
                text = "\n".join(table.rows)
        if text.strip():
            blocks.append({
                "text": text,
                "bbox": block_bbox(block.bbox, image.width, image.height),
            })
    return blocks


def reviewed_page(image, blocks):
    """Build the preview next to the document, even when recognition runs elsewhere."""
    stream = BytesIO()
    image.save(stream, format="JPEG", quality=90)
    return {
        "image": "data:image/jpeg;base64," + b64encode(stream.getvalue()).decode("ascii"),
        "width": image.width,
        "height": image.height,
        "blocks": blocks,
    }


def page_result(image, result):
    return reviewed_page(image, page_blocks(image, result))
