"""MoonSafe API detector adapter wiring Ultralytics YOLOv8 + SAHI sliced inference."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Mapping

_REPO_ROOT = Path(__file__).resolve().parents[3]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from ml.detector.config import DetectorConfig  # noqa: E402
from ml.detector.inference import (  # noqa: E402
    check_inference_availability,
    detect_boulders as _run_yolo,
    warmup_sahi_model,
)

MODEL_VERSION = "yolov8n-lunar-boulder-10pct-5ep-experimental"


def warmup_detector(
    weights_path: str | Path | None = None,
    *,
    device: str = "cpu",
    image_size: int = 640,
    confidence_threshold: float = 0.25,
) -> bool:
    """Preload and cache YOLO/SAHI model weights during FastAPI startup."""
    if weights_path is None:
        return False
    return warmup_sahi_model(
        weights_path,
        device=device,
        image_size=image_size,
        confidence_threshold=confidence_threshold,
    )


def check_detector_ready(
    weights_path: str | Path | None = None,
    *,
    slicing_backend: str = "auto",
) -> dict[str, Any]:
    """Return readiness diagnostics for YOLOv8 + SAHI inference."""
    cfg = DetectorConfig(
        weights_path=weights_path,
        model_version=MODEL_VERSION,
        slicing_backend=slicing_backend,  # type: ignore[arg-type]
    )
    return check_inference_availability(cfg)


def detect_boulders(
    image_path: str | Path,
    *,
    image_metadata: Mapping[str, Any] | None = None,
    weights_path: str | Path | None = None,
    options: Mapping[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Run Ultralytics YOLOv8 + SAHI sliced inference through ``ml.detector``."""
    if weights_path is None:
        raise FileNotFoundError(
            "Set MOONSAFE_WEIGHTS_PATH to a trained YOLOv8 boulder weights (.pt) file."
        )

    config_options = dict(options or {})
    config_options.setdefault("model_version", MODEL_VERSION)
    # Use SAHI sliced inference whenever sahi is installed (auto -> sahi when available).
    config_options.setdefault("slicing_backend", "auto")

    return _run_yolo(
        image_path,
        image_metadata=image_metadata,
        weights_path=weights_path,
        options=config_options,
    )


__all__ = ["MODEL_VERSION", "check_detector_ready", "detect_boulders", "warmup_detector"]
