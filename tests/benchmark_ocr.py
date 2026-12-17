"""Benchmark only the generated invoice. Never create resources or read document paths."""

import argparse
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from secrets import token_urlsafe
from statistics import median
import sys
from time import perf_counter

from ocr.reader import ModelError, Reader
from ocr.remote import runpod_client, scan_document
from ocr.worker import create_worker
from tests.vehicle_invoice import encoded, vehicle_sheet


EXPECTED = ("Toyota", "Hilux", "2025", "JTFABCD47P0123456", "Blanco", "USD", "45.000")


@contextmanager
def worker_client(mode, endpoint_id):
    if mode == "endpoint":
        with runpod_client(
            endpoint_id, os.environ.get("RUNPOD_API_KEY"), os.environ.get("FOLIO_WORKER_TOKEN"),
        ) as client:
            yield client
        return

    from fastapi.testclient import TestClient

    token = token_urlsafe(32)
    reader = Reader("cpu" if mode == "cpu" else "gpu:0")
    with TestClient(create_worker(token, reader=reader), headers={"X-Folio-Token": token}) as client:
        yield client


def check_result(result):
    if len(result["pages"]) != 1:
        raise ValueError("Se esperaba una sola página de la factura de prueba.")
    page = result["pages"][0]
    blocks = page["blocks"]
    text = "\n".join(block["text"] for block in blocks)
    boxes = sum(block["bbox"] is not None for block in blocks)
    missing = [value for value in EXPECTED if value not in text]
    canonical = json.dumps(
        {"pages": [{**page, "image": sha256(page["image"].encode()).hexdigest()}]},
        sort_keys=True, ensure_ascii=False, separators=(",", ":"),
    ).encode()
    return {
        "missing": missing, "blocks": len(blocks), "boxes": boxes,
        "result_sha256": sha256(canonical).hexdigest(),
        "passed": not missing and boxes > 0 and page["image"].startswith("data:image/jpeg;base64,"),
    }


def run(mode, repeat, endpoint_id=None):
    image = vehicle_sheet()
    fixtures = {"jpg": encoded(image, "JPEG", quality=94), "pdf": encoded(image, "PDF")}
    report = {
        "mode": mode,
        "sha256": {name: sha256(data).hexdigest() for name, data in fixtures.items()},
        "samples": [],
    }
    start = perf_counter()
    with worker_client(mode, endpoint_id) as client:
        ready = perf_counter()
        if mode != "endpoint":
            report["worker_startup_s"] = round(ready - start, 4)
            print("Worker startup (s)", report["worker_startup_s"], file=sys.stderr, flush=True)
        # The first PDF follows the JPG. A remote worker can still scale down between calls.
        for i in range(repeat + 1):
            for name, data in fixtures.items():
                before = perf_counter()
                result = scan_document(data, client, check_ready=mode == "endpoint")
                elapsed = perf_counter() - before
                row = {"format": name, "phase": "repeat" if i else "first",
                       "seconds": round(elapsed, 4), **check_result(result)}
                report["samples"].append(row)
                if not i and name == "jpg":
                    report["first_result_s"] = round(ready - start + elapsed, 4)
                print(json.dumps(row), file=sys.stderr, flush=True)
        if mode == "gpu":
            import paddle

            report["gpu"] = paddle.device.cuda.get_device_name(0)
            report["peak_paddle_bytes"] = paddle.device.cuda.max_memory_allocated(0)
            if report["peak_paddle_bytes"] <= 0:
                raise RuntimeError("No se pudo confirmar uso de memoria de la GPU.")
    report["repeat_median_s"] = {
        name: median(row["seconds"] for row in report["samples"]
                     if row["format"] == name and row["phase"] == "repeat")
        for name in fixtures if repeat
    }
    report["passed"] = all(row["passed"] for row in report["samples"])
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("gpu", "cpu", "endpoint"), default="gpu")
    parser.add_argument("--repeat", type=int, choices=range(6), default=3)
    parser.add_argument("--endpoint-id")
    args = parser.parse_args()
    if bool(args.endpoint_id) != (args.mode == "endpoint"):
        parser.error("Usá --endpoint-id solamente junto con --mode endpoint.")
    try:
        report = run(args.mode, args.repeat, args.endpoint_id)
    except ModelError as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(report, indent=2), flush=True)
    if not report["passed"]:
        raise SystemExit(1)
