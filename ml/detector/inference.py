"""YOLO boulder detection inference with large-image slicing and SAHI support."""

from __future__ import annotations

import contextlib
import importlib.util
import os
import threading
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import numpy as np
from PIL import Image

from .config import DetectorConfig
from .exceptions import DetectorDependencyError, DetectorError, MissingWeightsError
from .slicing import generate_tile_windows, merge_tile_detections

TilePredictorFn = Callable[[np.ndarray, DetectorConfig], Sequence[Mapping[str, Any]]]


def _has_package(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def check_inference_availability(config: DetectorConfig) -> dict[str, Any]:
    """Report honestly whether YOLO inference can run with the current config/env."""
    missing_deps: list[str] = []
    if not _has_package("torch"):
        missing_deps.append("torch")
    if not _has_package("ultralytics"):
        missing_deps.append("ultralytics")
    if config.slicing_backend == "sahi" and not _has_package("sahi"):
        missing_deps.append("sahi")

    weights_ok = config.weights_path is not None and Path(config.weights_path).is_file()
    reasons: list[str] = []
    if not weights_ok:
        reasons.append(
            "Model weights are not configured or missing on disk."
            if config.weights_path is None
            else f"Weights file does not exist: {config.weights_path}"
        )
    if missing_deps:
        reasons.append(f"Missing required runtime packages: {', '.join(missing_deps)}")

    return {
        "available": weights_ok and not missing_deps,
        "weights_path": str(config.weights_path) if config.weights_path is not None else None,
        "weights_present": weights_ok,
        "missing_dependencies": missing_deps,
        "slicing_backend": config.slicing_backend,
        "reason": "; ".join(reasons) if reasons else None,
    }


def _inference_context() -> contextlib.AbstractContextManager[Any]:
    if _has_package("torch"):
        import torch  # type: ignore[import-not-found]

        return torch.inference_mode()
    return contextlib.nullcontext()


def _to_uint8_rgb(image: Image.Image) -> np.ndarray:
    """Convert 8-bit, 16-bit, or float NAC imagery to HxWx3 uint8 RGB for YOLO."""
    if image.mode in {"I;16", "I;16B", "I;16L", "I", "F"}:
        arr = np.asarray(image, dtype=np.float32)
        finite_mask = np.isfinite(arr)
        if not np.any(finite_mask):
            return np.zeros((*arr.shape, 3), dtype=np.uint8)
        lo = float(np.min(arr[finite_mask]))
        hi = float(np.max(arr[finite_mask]))
        if hi > lo:
            clean = np.where(finite_mask, arr, lo)
            norm = np.clip((clean - lo) * (255.0 / (hi - lo)), 0.0, 255.0).astype(np.uint8)
        else:
            norm = np.zeros(arr.shape, dtype=np.uint8)
        return np.repeat(norm[:, :, None], 3, axis=2)

    if image.mode == "L":
        gray = np.asarray(image, dtype=np.uint8)
        return np.repeat(gray[:, :, None], 3, axis=2)

    if image.mode == "RGB":
        return np.asarray(image, dtype=np.uint8)

    rgb = image.convert("RGB")
    return np.asarray(rgb, dtype=np.uint8)


_MODEL_CACHE: dict[Path, Any] = {}
_MODEL_CACHE_LOCK = threading.Lock()
_MAX_INFERENCE_EDGE_PX = 1024
_PRE_MERGE_MAX_DETECTIONS = 400


class _UltralyticsTilePredictor:
    """Lazy wrapper around PyTorch + Ultralytics YOLO for tile prediction."""

    def __init__(self, weights_path: Path) -> None:
        self._weights_path = weights_path.resolve()
        self._model: Any | None = None

    def _load(self) -> Any:
        if self._model is not None:
            return self._model
        with _MODEL_CACHE_LOCK:
            cached = _MODEL_CACHE.get(self._weights_path)
            if cached is not None:
                self._model = cached
                return self._model
            if not _has_package("torch") or not _has_package("ultralytics"):
                raise DetectorDependencyError(
                    "PyTorch ('torch') and 'ultralytics' are required for YOLO inference."
                )
            if os.environ.get("RENDER") or os.environ.get("OMP_NUM_THREADS") == "1":
                import torch  # type: ignore[import-not-found]

                torch.set_num_threads(1)
            from ultralytics import YOLO  # type: ignore[import-not-found]

            model = YOLO(str(self._weights_path))
            _MODEL_CACHE[self._weights_path] = model
            self._model = model
            return self._model

    def _predict_kwargs(self, config: DetectorConfig, *, batch_size: int | None = None) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "imgsz": config.image_size,
            "conf": config.confidence_threshold,
            "iou": config.iou_threshold,
            "max_det": config.per_tile_max_detections,
            "classes": [config.boulder_class_id],
            "verbose": False,
        }
        if config.device is not None:
            kwargs["device"] = config.device
        if batch_size is not None:
            kwargs["batch"] = batch_size
        return kwargs

    @staticmethod
    def _extract_result_preds(result: Any) -> list[dict[str, Any]]:
        preds: list[dict[str, Any]] = []
        boxes = getattr(result, "boxes", None)
        if boxes is None or len(boxes) == 0:
            return preds
        xyxy = boxes.xyxy.detach().cpu().tolist()
        confs = boxes.conf.detach().cpu().tolist()
        for box, conf in zip(xyxy, confs):
            preds.append({"bbox_px": [float(v) for v in box], "confidence": float(conf)})
        return preds

    def __call__(self, tile_rgb: np.ndarray, config: DetectorConfig) -> list[dict[str, Any]]:
        model = self._load()
        with _inference_context():
            results = model.predict(source=tile_rgb, **self._predict_kwargs(config))
        preds: list[dict[str, Any]] = []
        for result in results:
            preds.extend(self._extract_result_preds(result))
        return preds

    def predict_batch(
        self,
        tiles_rgb: Sequence[np.ndarray],
        config: DetectorConfig,
        *,
        chunk_size: int | None = None,
    ) -> list[list[dict[str, Any]]]:
        """Run batched tile prediction in a single forward pass with cached weights."""
        if not tiles_rgb:
            return []
        model = self._load()
        step = len(tiles_rgb) if chunk_size is None or chunk_size <= 0 else chunk_size
        all_preds: list[list[dict[str, Any]]] = []
        with _inference_context():
            for start in range(0, len(tiles_rgb), step):
                batch = [np.ascontiguousarray(t) for t in tiles_rgb[start : start + step]]
                results = model.predict(source=batch, **self._predict_kwargs(config, batch_size=len(batch)))
                for result in results:
                    all_preds.append(self._extract_result_preds(result))
        return all_preds


def _run_sahi_inference(
    image_rgb: np.ndarray,
    config: DetectorConfig,
) -> list[dict[str, Any]]:
    """Optional SAHI sliced prediction path when SAHI is installed and selected."""
    if not _has_package("sahi"):
        raise DetectorDependencyError("sahi is required when slicing_backend='sahi'")
    if config.weights_path is None or not Path(config.weights_path).is_file():
        raise MissingWeightsError("Trained YOLO weights are required for SAHI inference.")

    from sahi import AutoDetectionModel  # type: ignore[import-not-found]
    from sahi.predict import get_sliced_prediction  # type: ignore[import-not-found]

    tile_dims = config.tile_dimensions or (image_rgb.shape[1], image_rgb.shape[0])
    detection_model = AutoDetectionModel.from_pretrained(
        model_type="ultralytics",
        model_path=str(config.weights_path),
        confidence_threshold=config.confidence_threshold,
        device=config.device or "cpu",
        image_size=config.image_size,
    )
    sahi_result = get_sliced_prediction(
        image=image_rgb,
        detection_model=detection_model,
        slice_width=tile_dims[0],
        slice_height=tile_dims[1],
        overlap_width_ratio=config.tile_overlap_ratio,
        overlap_height_ratio=config.tile_overlap_ratio,
        postprocess_type="NMS",
        postprocess_match_metric="IOS",
        postprocess_match_threshold=config.merge_iou_threshold,
        verbose=0,
    )
    raw: list[dict[str, Any]] = []
    for pred in sahi_result.object_prediction_list:
        if pred.category.id != config.boulder_class_id:
            continue
        x1, y1, x2, y2 = pred.bbox.to_xyxy()
        raw.append(
            {
                "bbox_px": [float(x1), float(y1), float(x2), float(y2)],
                "confidence": float(pred.score.value),
            }
        )
    return raw


class BoulderDetector:
    """YOLO boulder detector with large-image sliced inference and duplicate merging."""

    def __init__(
        self,
        config: DetectorConfig | None = None,
        *,
        tile_predictor: TilePredictorFn | None = None,
    ) -> None:
        self.config = config or DetectorConfig()
        self._tile_predictor = tile_predictor

    def availability_status(self) -> dict[str, Any]:
        if self._tile_predictor is not None:
            return {
                "available": True,
                "weights_path": str(self.config.weights_path) if self.config.weights_path else None,
                "weights_present": True,
                "missing_dependencies": [],
                "slicing_backend": "builtin",
                "reason": None,
            }
        return check_inference_availability(self.config)

    def is_available(self) -> bool:
        return bool(self.availability_status()["available"])

    def _require_ready(self) -> TilePredictorFn:
        if self._tile_predictor is not None:
            return self._tile_predictor

        status = check_inference_availability(self.config)
        if not status["weights_present"]:
            raise MissingWeightsError(
                status["reason"] or "Trained YOLO weights are unavailable for inference."
            )
        if status["missing_dependencies"]:
            raise DetectorDependencyError(
                status["reason"] or "Missing PyTorch/Ultralytics dependencies for inference."
            )
        assert self.config.weights_path is not None
        return _UltralyticsTilePredictor(Path(self.config.weights_path))

    def detect(
        self,
        image_path: str | Path,
        *,
        image_id: str | None = None,
        image_metadata: Mapping[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Detect boulders in an image and emit the shared Detection contract.

        Leaves ``estimated_size_m``, ``size_uncertainty_m``, and ``position``
        unset (``None``) for the downstream geospatial module.
        """
        path = Path(image_path)
        if not path.is_file():
            raise DetectorError(f"Image file does not exist: {path}")

        resolved_image_id = (
            image_id
            or (image_metadata.get("image_id") if image_metadata is not None else None)
            or path.stem
        )

        predictor = self._require_ready()

        with Image.open(path) as img:
            rgb = _to_uint8_rgb(img)
        orig_height_px, orig_width_px = rgb.shape[:2]
        effective_max_dim = (
            self.config.max_inference_dim
            if self.config.max_inference_dim is not None
            else _MAX_INFERENCE_EDGE_PX
        )
        max_dim = max(orig_width_px, orig_height_px)
        if max_dim > effective_max_dim:
            scale = effective_max_dim / float(max_dim)
            inf_width_px = max(1, int(round(orig_width_px * scale)))
            inf_height_px = max(1, int(round(orig_height_px * scale)))
            rgb = np.asarray(
                Image.fromarray(rgb).resize((inf_width_px, inf_height_px), Image.Resampling.BILINEAR),
                dtype=np.uint8,
            )
            inv_scale_x = float(orig_width_px) / float(inf_width_px)
            inv_scale_y = float(orig_height_px) / float(inf_height_px)
        else:
            inf_width_px, inf_height_px = orig_width_px, orig_height_px
            inv_scale_x = 1.0
            inv_scale_y = 1.0

        use_sahi = (
            self._tile_predictor is None
            and (
                self.config.slicing_backend == "sahi"
                or (self.config.slicing_backend == "auto" and _has_package("sahi"))
            )
        )

        if use_sahi:
            raw_detections = _run_sahi_inference(rgb, self.config)
            if inv_scale_x != 1.0 or inv_scale_y != 1.0:
                for det in raw_detections:
                    x1, y1, x2, y2 = det["bbox_px"]
                    det["bbox_px"] = [
                        x1 * inv_scale_x,
                        y1 * inv_scale_y,
                        x2 * inv_scale_x,
                        y2 * inv_scale_y,
                    ]
        else:
            windows = generate_tile_windows(
                inf_width_px,
                inf_height_px,
                self.config.tile_dimensions,
                self.config.tile_overlap_ratio,
            )
            tile_detections: list[dict[str, Any]] = []
            tile_crops = [rgb[win.y0 : win.y1, win.x0 : win.x1] for win in windows]
            if hasattr(predictor, "predict_batch"):
                batch_preds = predictor.predict_batch(tile_crops, self.config)
            else:
                batch_preds = [predictor(tile_crop, self.config) for tile_crop in tile_crops]

            for win, preds in zip(windows, batch_preds):
                for pred in preds:
                    conf = float(pred["confidence"])
                    if conf < self.config.confidence_threshold:
                        continue
                    bx1, by1, bx2, by2 = (float(v) for v in pred["bbox_px"])
                    gx1 = max(0.0, min(float(orig_width_px), (bx1 + win.x0) * inv_scale_x))
                    gy1 = max(0.0, min(float(orig_height_px), (by1 + win.y0) * inv_scale_y))
                    gx2 = max(0.0, min(float(orig_width_px), (bx2 + win.x0) * inv_scale_x))
                    gy2 = max(0.0, min(float(orig_height_px), (by2 + win.y0) * inv_scale_y))
                    if gx2 <= gx1 or gy2 <= gy1:
                        continue
                    tile_detections.append(
                        {
                            "bbox_px": [gx1, gy1, gx2, gy2],
                            "confidence": conf,
                        }
                    )

            if len(tile_detections) > _PRE_MERGE_MAX_DETECTIONS:
                tile_detections.sort(key=lambda d: float(d["confidence"]), reverse=True)
                tile_detections = tile_detections[:_PRE_MERGE_MAX_DETECTIONS]

            raw_detections = merge_tile_detections(
                tile_detections,
                iou_threshold=self.config.merge_iou_threshold,
                ios_threshold=self.config.merge_ios_threshold,
                strategy=self.config.merge_strategy,
                max_detections=self.config.max_detections,
            )

        filtered = [
            det for det in raw_detections if float(det["confidence"]) >= self.config.confidence_threshold
        ][: self.config.max_detections]

        return [
            {
                "detection_id": f"{resolved_image_id}_det_{idx:04d}",
                "image_id": resolved_image_id,
                "bbox_px": [float(v) for v in det["bbox_px"]],
                "confidence": float(det["confidence"]),
                "model_version": self.config.model_version,
                "estimated_size_m": None,
                "size_uncertainty_m": None,
                "position": None,
            }
            for idx, det in enumerate(filtered, start=1)
        ]


def warmup_model(weights_path: str | Path) -> bool:
    """Pre-load YOLO weights and run a tiny dummy pass so the first scan is instant."""
    path = Path(weights_path)
    if not path.is_file():
        return False
    predictor = _UltralyticsTilePredictor(path)
    model = predictor._load()
    try:
        dummy = np.zeros((64, 64, 3), dtype=np.uint8)
        model.predict(source=dummy, imgsz=320, conf=0.5, verbose=False, device="cpu")
    except Exception:
        pass
    return True


def detect_boulders(
    image_path: str | Path,
    *,
    image_metadata: Mapping[str, Any] | None = None,
    weights_path: str | Path | None = None,
    options: Mapping[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Top-level inference entrypoint compatible with MoonSafe API adapters."""
    opts = dict(options or {})
    if weights_path is not None:
        opts.setdefault("weights_path", weights_path)
    opts.setdefault("tile_size", 640)
    opts.setdefault("tile_overlap_ratio", 0.1)
    opts.setdefault("image_size", 640)
    opts.setdefault("merge_strategy", "nms")
    opts.setdefault("slicing_backend", "builtin")
    config = DetectorConfig(**opts)
    detector = BoulderDetector(config)
    return detector.detect(image_path, image_metadata=image_metadata)
