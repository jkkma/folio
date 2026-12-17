"""Synthetic vehicle invoice shared by the OCR tests and benchmark."""

from io import BytesIO

from PIL import Image, ImageDraw, ImageFont


def encoded(image, format, **options):
    stream = BytesIO()
    if format == "PDF":
        # Keep fixture hashes stable across benchmark runs.
        options.update(creationDate=None, modDate=None)
    image.save(stream, format=format, **options)
    return stream.getvalue()


def vehicle_sheet(font=None):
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
    font = font if font is not None else ImageFont.load_default(size=42)
    for index, line in enumerate(lines):
        draw.text((65, 63 + index * 83), line, font=font, fill="#232629")
    return image
