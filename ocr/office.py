"""Explicitly enabled Windows office gateway. Credentials stay on the host."""

import ctypes
import json
from pathlib import Path

from .document import DocumentError
from .remote import runpod_client, scan_document


def read_settings(path):
    """Read the machine-protected DPAPI blob from a service-only directory."""
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.c_void_p)]

    data = Path(path).read_bytes()
    buf = ctypes.create_string_buffer(data)
    encrypted = Blob(len(data), ctypes.addressof(buf))
    plain = Blob()
    if not ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(encrypted), None, None, None, None, 1, ctypes.byref(plain)
    ):
        raise OSError("No se pudo leer la configuración de OCR.")
    try:
        return json.loads(ctypes.string_at(plain.data, plain.size))
    finally:
        ctypes.memset(plain.data, 0, plain.size)
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(plain.data))


def scan_with_fallback(reader, data, settings_file):
    """Try the configured private endpoint once. Keep the local predictor on its own thread."""
    try:
        settings = read_settings(settings_file)
        with runpod_client(settings["endpoint"], settings["key"], settings["token"]) as client:
            result = scan_document(data, client, check_ready=True)
        return {**result, "provider": "runpod"}
    except DocumentError:
        raise
    except Exception:
        # The UI receives only a provider label. Never log credentials, payloads or remote errors.
        pass
    return {**reader.scan(data), "provider": "local"}
