"""Training-ready PyTorch + Ultralytics YOLO pipeline for MoonSafe."""

from __future__ import annotations

import importlib.util
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np

from .config import TrainConfig
from .dataset import PreparedDatasetSummary, validate_prepared_dataset
from .exceptions import DetectorDependencyError

logger = logging.getLogger(__name__)
FALLBACK_BASE_WEIGHTS = "yolov8s.pt"


@dataclass(frozen=True)
class TrainingPlan:
    """Readiness check for training a YOLO boulder detector from prepared data."""

    ready: bool
    dataset: PreparedDatasetSummary
    missing_dependencies: tuple[str, ...]
    base_weights: str
    notes: str


def prepare_training_plan(config: TrainConfig) -> TrainingPlan:
    """Validate prepared dataset labels and ML runtime readiness before training."""
    dataset = validate_prepared_dataset(config.dataset_path)
    missing: list[str] = []
    if importlib.util.find_spec("torch") is None:
        missing.append("torch")
    if importlib.util.find_spec("ultralytics") is None:
        missing.append("ultralytics")

    ready = not missing
    notes = (
        "Dataset labels and PyTorch/Ultralytics runtime verified; ready to train."
        if ready
        else f"Dataset verified ({dataset.train_images} train images), but missing packages: {', '.join(missing)}"
    )
    return TrainingPlan(
        ready=ready,
        dataset=dataset,
        missing_dependencies=tuple(missing),
        base_weights=str(config.base_weights),
        notes=notes,
    )


def load_yolo_with_fallback(
    base_weights: str | Path,
    *,
    yolo_factory: Callable[[str], Any] | None = None,
) -> tuple[Any, str]:
    """Load requested base weights, falling back to yolov8s.pt when yolo11s.pt is unavailable."""
    if yolo_factory is None:
        from ultralytics import YOLO  # type: ignore[import-not-found]

        yolo_factory = YOLO

    requested = str(base_weights)
    try:
        return yolo_factory(requested), requested
    except Exception as exc:
        if Path(requested).name != "yolo11s.pt":
            raise
        logger.warning(
            "Unable to load %s (%s); falling back to %s.",
            requested,
            exc,
            FALLBACK_BASE_WEIGHTS,
        )
        return yolo_factory(FALLBACK_BASE_WEIGHTS), FALLBACK_BASE_WEIGHTS


def extract_validation_summary(val_results: Any) -> dict[str, Any]:
    """Extract Precision, Recall, mAP50, mAP50-95, and optimal F1 threshold from YOLO metrics."""
    results_dict = getattr(val_results, "results_dict", None) or {}
    box = getattr(val_results, "box", None)

    def _first_float(keys: tuple[str, ...], attr: str) -> float | None:
        for key in keys:
            val = results_dict.get(key)
            if isinstance(val, (int, float)) and np.isfinite(val):
                return round(float(val), 6)
        raw = getattr(box, attr, None) if box is not None else None
        if isinstance(raw, (int, float)) and np.isfinite(raw):
            return round(float(raw), 6)
        return None

    precision = _first_float(("metrics/precision(B)", "metrics/precision"), "mp")
    recall = _first_float(("metrics/recall(B)", "metrics/recall"), "mr")
    map50 = _first_float(("metrics/mAP50(B)", "metrics/mAP50"), "map50")
    map50_95 = _first_float(("metrics/mAP50-95(B)", "metrics/mAP50-95"), "map")

    optimal_f1: float | None = None
    optimal_conf: float | None = None
    f1_curve = getattr(box, "f1_curve", None) if box is not None else None
    px_grid = getattr(box, "px", None) if box is not None else None

    if f1_curve is not None:
        curve_arr = np.asarray(f1_curve, dtype=np.float64)
        if curve_arr.size > 0:
            if curve_arr.ndim >= 2:
                curve_1d = np.nanmean(curve_arr, axis=tuple(range(curve_arr.ndim - 1)))
            else:
                curve_1d = curve_arr
            if curve_1d.size > 0 and np.any(np.isfinite(curve_1d)):
                best_idx = int(np.nanargmax(curve_1d))
                optimal_f1 = round(float(curve_1d[best_idx]), 6)
                if px_grid is not None:
                    px_arr = np.asarray(px_grid, dtype=np.float64).ravel()
                    if best_idx < px_arr.size and np.isfinite(px_arr[best_idx]):
                        optimal_conf = round(float(np.clip(px_arr[best_idx], 0.0, 1.0)), 4)
                if optimal_conf is None:
                    optimal_conf = round(
                        float(best_idx) / float(max(1, curve_1d.size - 1)), 4
                    )

    if optimal_f1 is None and precision is not None and recall is not None and (precision + recall) > 0:
        optimal_f1 = round((2.0 * precision * recall) / (precision + recall), 6)

    return {
        "precision": precision,
        "recall": recall,
        "map50": map50,
        "map50_95": map50_95,
        "optimal_f1": optimal_f1,
        "optimal_confidence_threshold": optimal_conf,
    }


def train_boulder_detector(config: TrainConfig) -> dict[str, Any]:
    """Train an Ultralytics YOLO boulder model on prepared dataset output.

    Does not fabricate weights or training metrics when labels or runtime
    dependencies are unavailable.
    """
    plan = prepare_training_plan(config)
    if not plan.ready:
        raise DetectorDependencyError(
            f"Cannot start YOLO training; missing packages: {', '.join(plan.missing_dependencies)}"
        )

    model, resolved_weights = load_yolo_with_fallback(config.base_weights)
    close_mosaic = (
        0
        if config.mosaic <= 0.0
        else min(config.close_mosaic, max(0, config.epochs - 1))
    )
    train_kwargs: dict[str, Any] = {
        "data": str(plan.dataset.data_yaml_path),
        "imgsz": config.image_size,
        "epochs": config.epochs,
        "patience": config.patience,
        "batch": config.batch_size,
        "project": str(config.project_dir),
        "name": config.run_name,
        "seed": config.seed,
        "workers": config.workers,
        "fraction": config.fraction,
        "optimizer": config.optimizer,
        "cos_lr": config.cos_lr,
        "lrf": config.lrf,
        "warmup_epochs": config.warmup_epochs,
        "mosaic": config.mosaic,
        "close_mosaic": close_mosaic,
        "scale": config.scale,
        "mixup": config.mixup,
        "copy_paste": config.copy_paste,
        "erasing": config.erasing,
        "hsv_h": config.hsv_h,
        "hsv_s": config.hsv_s,
        "hsv_v": config.hsv_v,
        "box": config.box,
        "flipud": config.flipud,
        "fliplr": config.fliplr,
        "max_det": config.max_detections,
        "exist_ok": True,
    }
    if config.device is not None:
        train_kwargs["device"] = config.device
    if config.learning_rate is not None:
        train_kwargs["lr0"] = config.learning_rate

    results = model.train(**train_kwargs)
    save_dir = Path(getattr(results, "save_dir", Path(config.project_dir) / config.run_name))
    save_dir.mkdir(parents=True, exist_ok=True)
    best_weights = save_dir / "weights" / "best.pt"

    val_source = results
    if best_weights.is_file():
        eval_model, _ = load_yolo_with_fallback(best_weights)
        val_kwargs: dict[str, Any] = {
            "data": str(plan.dataset.data_yaml_path),
            "split": "val",
            "imgsz": config.image_size,
            "batch": config.batch_size,
            "workers": config.workers,
            "max_det": config.max_detections,
            "verbose": False,
        }
        if config.device is not None:
            val_kwargs["device"] = config.device
        val_source = eval_model.val(**val_kwargs)

    val_summary = extract_validation_summary(val_source)
    logger.info(
        "Validation metrics — Precision: %s | Recall: %s | mAP50: %s | mAP50-95: %s | Optimal F1 conf: %s (F1=%s)",
        val_summary["precision"],
        val_summary["recall"],
        val_summary["map50"],
        val_summary["map50_95"],
        val_summary["optimal_confidence_threshold"],
        val_summary["optimal_f1"],
    )

    metadata_payload = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "model_version": config.model_version,
        "base_weights_requested": str(config.base_weights),
        "base_weights_resolved": resolved_weights,
        "best_weights_path": str(best_weights.resolve()) if best_weights.is_file() else None,
        "image_size": config.image_size,
        "optimal_confidence_threshold": val_summary["optimal_confidence_threshold"],
        "optimal_f1": val_summary["optimal_f1"],
        "validation_metrics": {
            "precision": val_summary["precision"],
            "recall": val_summary["recall"],
            "map50": val_summary["map50"],
            "map50_95": val_summary["map50_95"],
        },
        "dataset": {
            "train_images": plan.dataset.train_images,
            "train_positive_labels": plan.dataset.train_positive_labels,
            "train_negative_labels": plan.dataset.train_negative_labels,
            "train_negative_ratio": plan.dataset.train_negative_ratio,
            "val_images": plan.dataset.val_images,
        },
        "hyperparameters": {
            "epochs": config.epochs,
            "patience": config.patience,
            "mosaic": config.mosaic,
            "close_mosaic": close_mosaic,
            "scale": config.scale,
            "mixup": config.mixup,
            "copy_paste": config.copy_paste,
            "hsv_v": config.hsv_v,
            "box": config.box,
        },
    }
    metadata_path = save_dir / "model_metadata.json"
    metadata_text = json.dumps(metadata_payload, indent=2) + "\n"
    metadata_path.write_text(metadata_text, encoding="utf-8")
    if best_weights.parent.is_dir():
        (best_weights.parent / "model_metadata.json").write_text(
            metadata_text, encoding="utf-8"
        )

    return {
        "model_version": config.model_version,
        "resolved_base_weights": resolved_weights,
        "data_yaml": str(plan.dataset.data_yaml_path),
        "save_dir": str(save_dir),
        "best_weights_path": str(best_weights) if best_weights.is_file() else None,
        "model_metadata_path": str(metadata_path.resolve()),
        "train_images": plan.dataset.train_images,
        "val_images": plan.dataset.val_images,
        "validation_metrics": metadata_payload["validation_metrics"],
        "optimal_f1": val_summary["optimal_f1"],
        "optimal_confidence_threshold": val_summary["optimal_confidence_threshold"],
    }
