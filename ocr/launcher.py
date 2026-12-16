"""Open the local edition, or add shortcuts to this checkout on Linux."""

import argparse
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
from shutil import which
import subprocess
from threading import Thread
from time import sleep


CHECKOUT = Path(__file__).resolve().parent.parent
INSTANCE = sha256(os.fsencode(CHECKOUT)).hexdigest()[:12]
HOST = "127.0.0.1"
PORT = 8765


def install_shortcuts(port):
    data_home = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share")
    desktop_dir = subprocess.check_output(["xdg-user-dir", "DESKTOP"], text=True).strip()
    desktop = Path(desktop_dir)
    if not desktop_dir or desktop == Path.home() or not desktop.is_dir():
        raise ValueError("No se encontró la carpeta de Escritorio del usuario.")

    # Desktop Entry quoting is applied before Exec quoting is interpreted.
    command = str(CHECKOUT / "launch-folio")
    for special in ('\\', '"', '`', '$'):
        command = command.replace(special, '\\' + special)
    command = command.replace('\\', '\\\\').replace('%', '%%')
    entry = (
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Name=Folio · Escaneo local\n"
        "Comment=Redactar actas y escanear documentos en esta computadora\n"
        f'Exec="{command}" --port {port}\n'
        "Terminal=true\n"
        "Icon=document-edit\n"
        "Categories=Office;\n"
    )
    menu = data_home / "applications"
    menu.mkdir(parents=True, exist_ok=True)
    filename = f"folio-escaneo-{INSTANCE}.desktop"
    for destination in (menu / filename, desktop / filename):
        destination.write_text(entry, encoding="utf-8")
        destination.chmod(0o755)
        print(f"Acceso directo instalado en {destination}")
    if which("gio"):
        subprocess.run(
            ["gio", "set", str(desktop / filename), "metadata::trusted", "true"],
            check=False,
        )


def local_instance(port):
    connection = HTTPConnection(HOST, port, timeout=1)
    try:
        connection.request("GET", "/api/health")
        response = connection.getresponse()
        if response.status == 200:
            data = json.loads(response.read(4096))
            return data.get("app") == "folio" and data.get("instance") == INSTANCE
    except (OSError, HTTPException, ValueError, AttributeError):
        return False
    finally:
        connection.close()
    return False


def open_when_ready(port):
    for _ in range(50):
        if local_instance(port):
            subprocess.run(["xdg-open", f"http://{HOST}:{port}/"], check=False)
            return
        sleep(0.2)


def parse_port(value):
    port = int(value)
    if not 1024 <= port <= 65535:
        raise argparse.ArgumentTypeError("Elegí un puerto entre 1024 y 65535.")
    return port


def main():
    parser = argparse.ArgumentParser(description="Abre Folio o instala sus accesos directos de Linux.")
    parser.add_argument("--port", type=parse_port, default=PORT)
    parser.add_argument("--install-shortcuts", action="store_true", help="Agrega Folio al menú y al Escritorio.")
    parser.add_argument("--no-open", action="store_true", help="Inicia Folio sin abrir un navegador.")
    args = parser.parse_args()
    if args.install_shortcuts:
        try:
            install_shortcuts(args.port)
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            parser.exit(1, f"No se pudieron instalar los accesos directos. {error}\n")
        return

    if local_instance(args.port):
        if not args.no_open:
            open_when_ready(args.port)
        return

    try:
        from .server import serve
    except ImportError:
        parser.exit(1, "Instalá las dependencias de OCR siguiendo el README.\n")
    print(f"Abriendo Folio en http://{HOST}:{args.port}/. Para cerrarlo, pulsá Ctrl+C.", flush=True)
    if not args.no_open:
        Thread(target=open_when_ready, args=(args.port,), daemon=True).start()
    serve(args.port)


if __name__ == "__main__":
    main()
