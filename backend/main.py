"""FastAPI entrypoint for the MoonSafe Lunar Boulder Hazard Mapper backend.

Run from the repository root:
    uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000

Or from the ``backend/`` directory:
    uvicorn main:app --reload --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import importlib.util
import os
import sys
import threading
from pathlib import Path
from typing import Any, Mapping, Sequence

import uvicorn

_BACKEND_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _BACKEND_DIR.parent

for _path in (str(_BACKEND_DIR), str(_REPO_ROOT)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from moonsafe.api.adapters import DefaultDetectorAdapter  # noqa: E402
from moonsafe.api.app import create_app  # noqa: E402
from moonsafe.api.errors import MissingModelWeightsError, MoonSafeAPIError  # noqa: E402

_DEFAULT_CUSTOM_WEIGHTS = _REPO_ROOT / "models" / "moonsafe-yolov8n-lunar-10pct-5ep.pt"
_FALLBACK_WEIGHTS_NAME = "yolov8n.pt"
_FALLBACK_CACHE_LOCK = threading.Lock()
_FALLBACK_SAHI_MODELS: dict[tuple[str, str, int], Any] = {}


def resolve_custom_weights_path() -> Path | None:
    """Return configured or repo-bundled custom YOLO/ONNX weights, or None if absent."""
    env_weights = os.environ.get("MOONSAFE_WEIGHTS_PATH", "").strip()
    if env_weights:
        candidate = Path(env_weights)
        if not candidate.is_absolute():
            candidate = _REPO_ROOT / candidate
        if candidate.is_file():
            return candidate

    has_onnxruntime = importlib.util.find_spec("onnxruntime") is not None
    models_dir = _REPO_ROOT / "models"
    if has_onnxruntime and models_dir.is_dir():
        onnx_files = sorted(models_dir.glob("*.onnx"))
        if onnx_files:
            return onnx_files[0]

    if _DEFAULT_CUSTOM_WEIGHTS.is_file():
        return _DEFAULT_CUSTOM_WEIGHTS

    if models_dir.is_dir():
        pt_files = sorted(models_dir.glob("*.pt"))
        if pt_files:
            return pt_files[0]

    return None


class Yolov8SahiFallbackDetector:
    """Ultralytics YOLOv8 + SAHI sliced inference fallback using ``yolov8n.pt``."""

    def __init__(self, weights_name: str = _FALLBACK_WEIGHTS_NAME) -> None:
        self._weights_name = weights_name
        self._model: Any | None = None

    def check_available(self) -> None:
        missing = [pkg for pkg in ("torch", "ultralytics") if importlib.util.find_spec(pkg) is None]
        if missing:
            raise MissingModelWeightsError(
                f"Missing required ML dependencies for fallback inference: {', '.join(missing)}",
                details={"missing_dependencies": missing, "weights_path": self._weights_name},
            )

    def _get_sahi_model(self, device: str, image_size: int, conf_thresh: float) -> Any:
        from sahi import AutoDetectionModel

        key = (self._weights_name, device, image_size)
        with _FALLBACK_CACHE_LOCK:
            model = _FALLBACK_SAHI_MODELS.get(key)
            if model is None:
                model = AutoDetectionModel.from_pretrained(
                    model_type="ultralytics",
                    model_path=self._weights_name,
                    confidence_threshold=conf_thresh,
                    device=device,
                    image_size=image_size,
                )
                _FALLBACK_SAHI_MODELS[key] = model
            else:
                model.confidence_threshold = conf_thresh
            return model

    def warmup(self) -> None:
        if importlib.util.find_spec("torch") is None or importlib.util.find_spec("ultralytics") is None:
            return
        if importlib.util.find_spec("sahi") is not None:
            self._get_sahi_model("cpu", 640, 0.25)

    def detect(
        self,
        image_path: Path,
        image_metadata: Mapping[str, Any],
        *,
        options: Mapping[str, Any] | None = None,
    ) -> Sequence[Mapping[str, Any]]:
        self.check_available()
        opts = dict(options or {})
        conf_thresh = float(opts.get("confidence_threshold", 0.25))
        image_size = int(opts.get("image_size", 640))
        slice_size = int(opts.get("tile_size", 640))
        overlap_ratio = float(opts.get("tile_overlap_ratio", 0.1))
        device = str(opts.get("device") or "cpu")
        image_id = str(image_metadata.get("image_id") or image_path.stem)

        try:
            import torch
            from PIL import Image
            from ml.detector.inference import (
                MAX_INFERENCE_EDGE_PX,
                _resize_rgb_for_inference,
                _to_uint8_rgb,
            )
            from ml.detector.slicing import generate_tile_windows, merge_tile_detections

            with Image.open(image_path) as img:
                rgb = _to_uint8_rgb(img)
            resized_rgb, inv_scale_x, inv_scale_y = _resize_rgb_for_inference(
                rgb, max_edge=MAX_INFERENCE_EDGE_PX
            )
            height_px, width_px = resized_rgb.shape[:2]

            if importlib.util.find_spec("sahi") is not None:
                from sahi.predict import get_sliced_prediction

                detection_model = self._get_sahi_model(device, image_size, conf_thresh)
                with torch.inference_mode():
                    sahi_result = get_sliced_prediction(
                        image=resized_rgb,
                        detection_model=detection_model,
                        slice_width=slice_size,
                        slice_height=slice_size,
                        overlap_width_ratio=overlap_ratio,
                        overlap_height_ratio=overlap_ratio,
                        perform_standard_pred=False,
                        auto_slice_resolution=False,
                        postprocess_type="NMS",
                        postprocess_match_metric="IOS",
                        postprocess_match_threshold=0.5,
                        verbose=0,
                    )
                raw = [
                    {
                        "bbox_px": [
                            float(x1) * inv_scale_x,
                            float(y1) * inv_scale_y,
                            float(x2) * inv_scale_x,
                            float(y2) * inv_scale_y,
                        ],
                        "confidence": float(pred.score.value),
                    }
                    for pred in sahi_result.object_prediction_list
                    if float(pred.score.value) >= conf_thresh
                    for x1, y1, x2, y2 in [pred.bbox.to_xyxy()]
                ]
            else:
                from ultralytics import YOLO

                with _FALLBACK_CACHE_LOCK:
                    if self._model is None:
                        self._model = YOLO(self._weights_name)
                windows = generate_tile_windows(width_px, height_px, (slice_size, slice_size), overlap_ratio)
                tile_preds: list[dict[str, Any]] = []
                with torch.inference_mode():
                    for win in windows:
                        crop = resized_rgb[win.y0 : win.y1, win.x0 : win.x1]
                        results = self._model.predict(source=crop, imgsz=image_size, conf=conf_thresh, verbose=False)
                        for res in results:
                            boxes = getattr(res, "boxes", None)
                            if boxes is None or len(boxes) == 0:
                                continue
                            for box, conf in zip(boxes.xyxy.detach().cpu().tolist(), boxes.conf.detach().cpu().tolist()):
                                tile_preds.append(
                                    {
                                        "bbox_px": [
                                            max(0.0, min(float(width_px), float(box[0]) + win.x0)) * inv_scale_x,
                                            max(0.0, min(float(height_px), float(box[1]) + win.y0)) * inv_scale_y,
                                            max(0.0, min(float(width_px), float(box[2]) + win.x0)) * inv_scale_x,
                                            max(0.0, min(float(height_px), float(box[3]) + win.y0)) * inv_scale_y,
                                        ],
                                        "confidence": float(conf),
                                    }
                                )
                raw = merge_tile_detections(tile_preds, iou_threshold=0.5, ios_threshold=0.8, strategy="nms")

            return [
                {
                    "detection_id": f"{image_id}_det_{idx:04d}",
                    "image_id": image_id,
                    "bbox_px": det["bbox_px"],
                    "confidence": det["confidence"],
                    "model_version": f"{Path(self._weights_name).stem}-sahi-fallback",
                    "estimated_size_m": None,
                    "size_uncertainty_m": None,
                    "position": None,
                }
                for idx, det in enumerate(raw, start=1)
            ]
        except MoonSafeAPIError:
            raise
        except Exception as exc:
            raise MoonSafeAPIError(
                "detector_execution_failed",
                f"Fallback YOLO detection failed: {exc}",
                status_code=503,
                details={"exception_type": type(exc).__name__},
            ) from exc


def build_app():
    """Build the FastAPI app with CORS enabled, custom weights if present, or ``yolov8n.pt`` fallback."""
    data_dir = os.environ.get("MOONSAFE_DATA_DIR") or str(_REPO_ROOT / ".moonsafe_data")
    custom_weights = resolve_custom_weights_path()
    detector = (
        DefaultDetectorAdapter(weights_path=custom_weights)
        if custom_weights is not None
        else Yolov8SahiFallbackDetector(_FALLBACK_WEIGHTS_NAME)
    )
    return create_app(
        data_dir=data_dir,
        weights_path=custom_weights,
        detector=detector,
        cors_origins=["*"] if not os.environ.get("MOONSAFE_CORS_ORIGINS") else None,
    )


app = build_app()

if __name__ == "__main__":
    uvicorn.run(
        app,
        host=os.environ.get("API_HOST", "0.0.0.0"),
        port=int(os.environ.get("API_PORT", "8000")),
    )
