"""Shared native PaddleOCR pipeline. Each reader stays on one inference thread."""

import os

from .document import decode_pages, page_blocks, reviewed_page
from .models import LAYOUT, READER, model_dir


class ModelError(RuntimeError):
    pass


class Reader:
    def __init__(self, device="cpu"):
        self.device = device
        self.model = None

    def scan(self, data):
        return {"pages": [reviewed_page(image, self.recognize(image)) for image in decode_pages(data)]}

    def recognize(self, image):
        if self.model is None:
            try:
                self.model = self.load_model()
            except Exception as error:
                raise ModelError from error
        import numpy as np

        bgr = np.ascontiguousarray(np.asarray(image)[:, :, ::-1])
        parsed = next(iter(self.model.predict(bgr)), None)
        if parsed is None:
            raise RuntimeError("Resultado de OCR vacío.")
        return page_blocks(image, parsed)

    def load_model(self):
        os.environ.update(
            PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK="True",
            HF_HUB_OFFLINE="1",
            TRANSFORMERS_OFFLINE="1",
            FLAGS_minloglevel="3",
        )
        if self.device != "cpu":
            import paddle

            if not paddle.is_compiled_with_cuda() or not paddle.device.cuda.device_count():
                raise ModelError("Se requiere PaddlePaddle con una GPU NVIDIA disponible.")
            paddle.set_device(self.device)

        from paddleocr import PaddleOCRVL

        return PaddleOCRVL(
            pipeline_version="v1.8",
            device=self.device,
            layout_detection_model_dir=str(model_dir(LAYOUT)),
            vl_rec_model_dir=str(model_dir(READER)),
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_queues=False,
            vl_rec_backend="native",
        )
