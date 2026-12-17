"""Install Folio's optional WebGPU runtime and PP-OCRv5 models outside Git."""

from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from .models import ROOT as MODEL_ROOT, checksum


ROOT = MODEL_ROOT / "webgpu"
RUNTIME = Path(__file__).resolve().parents[1] / "node_modules/onnxruntime-web/dist"
DETECTOR = "PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d"
READER = "latin_PP-OCRv5_mobile_rec_onnx/resolve/89d3a50e2c27e2e7cceeab0e944c25c807d5db4f"
# Only these six files are served. The runtime matches onnxruntime-web in package-lock.json.
FILES = {
    "ort.webgpu.min.mjs": (70_742, "329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379"),
    "ort-wasm-simd-threaded.asyncify.mjs": (53_457, "59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302"),
    "ort-wasm-simd-threaded.asyncify.wasm": (28_747_738, "ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec"),
    "det.onnx": (4_826_518, "a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d"),
    "rec.onnx": (8_042_023, "7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498"),
    "alphabet.txt": (1_780, "7d9a79b05fedf8d3d29c7819a0257bc26aeaa109d9935618141338b61c823efd"),
}


def ready():
    try:
        for name, (size, _) in FILES.items():
            path = ROOT / name
            if path.is_symlink() or not path.is_file() or path.stat().st_size != size:
                return False
        return True
    except OSError:
        return False


def download(model, name, output):
    url = f"https://huggingface.co/PaddlePaddle/{model}/{name}"
    subprocess.run(
        ["curl", "--fail", "--location", "--retry", "2", "--connect-timeout", "20",
         "--speed-limit", "1000", "--speed-time", "60", "--output", str(output), url],
        check=True,
    )


def prepare():
    import yaml

    ROOT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=ROOT) as directory:
        for name, (size, digest) in FILES.items():
            target = ROOT / name
            if not target.is_symlink() and target.is_file() and checksum(target) == digest:
                continue
            print(f"Instalando {name}…", flush=True)
            staged = Path(directory) / name
            if name == "alphabet.txt":
                config = Path(directory) / "inference.yml"
                download(READER, "inference.yml", config)
                if checksum(config) != "0bbe984570f597af3638e50bdf2e8276f3ab26a61966096538b3b0d1849f5c84":
                    raise ValueError("No se pudo verificar el diccionario de reconocimiento.")
                characters = yaml.safe_load(config.read_bytes())["PostProcess"]["character_dict"]
                staged.write_text("".join(characters), encoding="utf-8")
            elif name.endswith(".onnx"):
                download(DETECTOR if name == "det.onnx" else READER, "inference.onnx", staged)
            else:
                if not (RUNTIME / name).is_file():
                    raise ValueError("Ejecutá npm ci en la raíz del proyecto.")
                shutil.copyfile(RUNTIME / name, staged)
            if staged.stat().st_size != size or checksum(staged) != digest:
                raise ValueError(f"No se pudo verificar la integridad de {name}.")
            staged.replace(target)


if __name__ == "__main__":
    try:
        prepare()
    except (ImportError, OSError, subprocess.CalledProcessError, ValueError) as error:
        sys.exit(f"No se completó la instalación de WebGPU. {error}")
    print(f"WebGPU instalado en {ROOT}.")
