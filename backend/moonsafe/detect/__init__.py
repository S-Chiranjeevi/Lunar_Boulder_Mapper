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
        return 640
    w = int(image_metadata.get("width_px") or 0)
    h = int(image_metadata.get("height_px") or 0)
    max_dim = max(w, h)
    # Match the 640px training scale (1:1 pixel ratio) up to 2048px for max recall;
    # only widen tiles on very large rasters to prevent CPU timeouts.
    if max_dim >= 2600:
        return 960
    return 640


def detect_boulders(
    image_path: str | Path,
    *,
    image_metadata: Mapping[str, Any] | None = None,
    weights_path: str | Path | None = None,
    options: Mapping[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Run the trained YOLO model through the existing tiled inference pipeline."""
    if weights_path is None:
        raise FileNotFoundError(
            "Set MOONSAFE_WEIGHTS_PATH to the deployed lunar boulder checkpoint."
        )

    config_options = dict(options or {})
    config_options.setdefault("model_version", MODEL_VERSION)
    config_options.setdefault("slicing_backend", "builtin")
    config_options.setdefault("device", "cpu")
    config_options.setdefault("tile_size", _adaptive_tile_size(image_metadata))
    config_options.setdefault("tile_overlap_ratio", 0.15)
    config_options.setdefault("image_size", 640)

    return _run_yolo(
        image_path,
        image_metadata=image_metadata,
        weights_path=weights_path,
        options=config_options,
    )


__all__ = ["MODEL_VERSION", "detect_boulders", "warmup_detector"]
