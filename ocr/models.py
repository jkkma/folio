"""Install the pinned OCR model snapshots outside the checkout."""

import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import sys


ROOT = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "folio/models"
LAYOUT = "PP-DocLayoutV4"
READER = "PaddleOCR-VL-1.8"
REVISIONS = {
    LAYOUT: "d77d29861881a39d6ca2585a586c34d8e0caffb1",
    READER: "104b2c073daf3dd0fa96d2f1eca46c5002f0e6f5",
}
CONFIG_FILES = {
    LAYOUT: {"inference.json": 1_277_796, "inference.yml": 1482},
    READER: {
        "added_tokens.json": 25_435,
        "args.json": 32_540,
        "chat_template.jinja": 1474,
        "config.json": 2155,
        "generation_config.json": 133,
        "inference.yml": 43,
        "preprocessor_config.json": 641,
        "processor_config.json": 137,
        "special_tokens_map.json": 1152,
        "tokenizer.json": 11_189_060,
        "tokenizer.model": 1_614_363,
        "tokenizer_config.json": 186_948,
    },
}
WEIGHTS = {
    LAYOUT: ("inference.pdiparams", 135_557_882,
             "7d05848c1c8639b11c550b3579c46050079489d1dceb236e84c373ba29cbcc8b"),
    READER: ("model.safetensors", 1_917_255_968,
             "f81de9c1db9fa5efcc0e7b330ae139303293706c071bbaeea2b0e8cd21c66b61"),
}


def model_dir(name):
    return ROOT / name / REVISIONS[name]


def models_ready():
    for name, files in CONFIG_FILES.items():
        directory = model_dir(name)
        filename, size, _ = WEIGHTS[name]
        if not all(file_size(directory / file) == length for file, length in {**files, filename: size}.items()):
            return False
    return True


def file_size(path):
    try:
        return path.stat().st_size
    except FileNotFoundError:
        return 0


def checksum(path):
    # Some official GPU images still use Python 3.10, before hashlib.file_digest.
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(name, filename, size, sha256=None):
    destination = model_dir(name) / filename
    if file_size(destination) == size and (sha256 is None or checksum(destination) == sha256):
        return

    destination.parent.mkdir(parents=True, exist_ok=True)
    staging = destination.with_name(filename + ".part")
    url = f"https://huggingface.co/PaddlePaddle/{name}/resolve/{REVISIONS[name]}/{filename}"
    if file_size(staging) > size:
        staging.unlink()
    if file_size(staging) < size:
        print(f"Descargando {name}/{filename}…", flush=True)
        subprocess.run(
            ["curl", "--fail", "--location", "--http1.1", "--connect-timeout", "20",
             "--speed-limit", "1000", "--speed-time", "60", "--continue-at", "-",
             "--output", str(staging), url],
            check=True,
        )
    if file_size(staging) != size:
        raise ValueError(f"Descarga incompleta de {name}/{filename}.")
    if sha256 is not None and checksum(staging) != sha256:
        staging.unlink()
        raise ValueError(f"No se pudo verificar la integridad de {name}/{filename}.")
    staging.replace(destination)


def prepare(config_only=False):
    for name, files in CONFIG_FILES.items():
        for filename, size in files.items():
            download(name, filename, size)
        if not config_only:
            download(name, *WEIGHTS[name])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Descarga los modelos de OCR de Folio.")
    parser.add_argument("--config-only", action="store_true", help="Omite los archivos de pesos.")
    try:
        prepare(parser.parse_args().config_only)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        print(f"No se completó la instalación de modelos. {error}", file=sys.stderr)
        sys.exit("Volvé a ejecutar python -m ocr.models para continuar.")
