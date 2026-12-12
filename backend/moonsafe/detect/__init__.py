"""MoonSafe API adapter for the experimental lunar boulder YOLO detector."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Mapping

from ml.detector.inference import detect_boulders as _run_yolo, warmup_model as _warmup_yolo


MODEL_VERSION = "yolov8n-lunar-boulder-100pct-v2"


def warmup_detector(weights_path: str | Path | None = None) -> bool:
    """Pre-load YOLO weights in memory if configured and present on disk."""
    if weights_path is None:
        return False
    return _warmup_yolo(weights_path)


def _adaptive_tile_size(image_metadata: Mapping[str, Any] | None) -> int:
    if not image_metadata:
        return 1024
    w = int(image_metadata.get("width_px") or 0)
    h = int(image_metadata.get("height_px") or 0)
    max_dim = max(w, h)
    if max_dim <= 0:
        return 1024
    return min(1024, max(640, max_dim))


def detect_boulders(
    image_path: str | Path,
    *,
    image_metadata: Mapping[str, Any] | None = None,
    weights_path: str | Path | None = None,
    options: Mapping[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Run the trained YOLO model in a single fast pass (<10s CPU budget)."""
    if weights_path is None:
        raise FileNotFoundError(
            "Set MOONSAFE_WEIGHTS_PATH to the deployed lunar boulder checkpoint."
        )

    config_options = dict(options or {})
    config_options.setdefault("model_version", MODEL_VERSION)
    config_options.setdefault("slicing_backend", "builtin")
    config_options.setdefault("device", "cpu")
    # Force single-pass fast inference regardless of image size so screening finishes in <10s on CPU.
    config_options["max_inference_dim"] = 1024
    config_options["tile_size"] = _adaptive_tile_size(image_metadata)
    config_options["tile_overlap_ratio"] = 0.0
    config_options["image_size"] = 416
    config_options["per_tile_max_detections"] = 300

    return _run_yolo(
        image_path,
        image_metadata=image_metadata,
        weights_path=weights_path,
        options=config_options,
    )


__all__ = ["MODEL_VERSION", "detect_boulders", "warmup_detector"]
