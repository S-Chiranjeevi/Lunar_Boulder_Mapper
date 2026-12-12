# MoonSafe Boulder Detector (`ml.detector`)

PyTorch + Ultralytics YOLO boulder box detection and training scaffolding for
MoonSafe, consuming prepared YOLO datasets and emitting the shared `Detection`
shape with `estimated_size_m`, `size_uncertainty_m`, and `position` left unset
(`null`) for `moonsafe.geo`.

## Status & Honesty

- **No fabricated model weights or benchmark metrics are emitted at runtime.**
  When `weights_path` is unset or missing, `check_inference_availability(config)`
  reports missing weights clearly and `BoulderDetector.detect(...)` raises
  `MissingWeightsError` (subclass of `FileNotFoundError`) rather than emitting
  synthetic boxes.
- `prepare_training_plan(train_config)` and `train_boulder_detector(train_config)`
  validate real prepared YOLO `data.yaml` + `.txt` labels and raise
  `DatasetUnavailableError` if labels are missing.
- `python -m ml.detector.train` trains a configured Ultralytics checkpoint and
  evaluates the resulting best checkpoint on the prepared held-out `test`
  split. It writes the measured Ultralytics metrics and run provenance to
  `evaluation_report.json`; it does not infer physical size or lunar position.

## Reproducible Prototype Run

Install PyTorch for the target compute device and Ultralytics in the active
Python environment, then prepare the lunar BOULDERING subset with
`python -m ml.data.prepare_dataset` (see `ml/data/README.md`). For example:

```powershell
python -m ml.detector.train `
  --dataset D:\data\moonsafe-yolo `
  --project D:\runs\moonsafe `
  --name lunar-boulder-prototype `
  --weights yolov8n.pt `
  --epochs 5 `
  --fraction 0.1 `
  --image-size 640 `
  --batch 8 `
  --device cpu `
  --seed 42
```

The default training configuration uses lunar small-object settings
(`mosaic=0.0`, `erasing=0.0`, `scale=0.2`, `flipud=0.5`, `fliplr=0.5`,
`cos_lr=True`, `optimizer="AdamW"`, `max_detections=1000`) so median `6x6` px
LRO NAC boulders are not shrunk below feature stride or randomly erased during
training. Validation and held-out test splits remain complete. Review
`evaluation_report.json`, per-epoch training logs, confusion matrix, and plots
together. The reported test metrics are from grouped-out source observations in
this dataset only; they do not establish generalization to unseen lighting
regimes, mission safety, geographic accuracy, or physical boulder-size accuracy.

### Recorded local runs

- **Exploratory 10%-5ep baseline (`moonsafe-yolov8n-lunar-10pct-5ep.pt`)**:
  5 epochs on 10% (326 train tiles), `mosaic=1.0`, `scale=0.5`, `erasing=0.4`.
  Held-out test (700 tiles, 17,845 boxes, `imgsz=640`): precision `0.3032`,
  recall `0.2924`, `mAP@0.5 = 0.1915`, `mAP@0.5:0.95 = 0.0539`.
- **Upgraded 100% clean run (`models/moonsafe-yolov8n-lunar-100pct-v2.pt`)**:
  trained across 100% of `lunar-yolo/train` (3,255 tiles across 41 observations)
  with zero observation leakage and small-object hyperparameters. Held-out test
  (700 tiles, `max_det=1000`): precision `0.5144`, recall `0.4439`,
  `mAP@0.5 = 0.4309`, `mAP@0.5:0.95 = 0.1373` at `imgsz=640`; and precision
  `0.5362`, recall `0.4857`, `mAP@0.5 = 0.4814`, `mAP@0.5:0.95 = 0.1577` at
  `imgsz=800` (default tiled inference scale).

## Large-Image Sliced Inference & SAHI Evaluation

Large LRO NAC strips exceed single-pass YOLO input sizes (`640x640`).
- **Built-in sliding-window slicing (`slicing.py`)**: generates configurable
  overlapping tiles (`tile_size`, `tile_overlap_ratio`), normalizes 8/16/float
  grayscale rasters to 3-channel uint8 RGB, maps tile boxes back to full-image
  pixel coordinates, and merges boundary duplicates via `nms` (IoU + IoS edge
  suppression) or `wbf` (confidence-weighted box fusion).
- **SAHI evaluation**: `slicing_backend="sahi"` (or `"auto"` when `sahi` is
  installed) delegates sliced prediction to SAHI's `AutoDetectionModel` +
  `get_sliced_prediction`. Built-in slicing is kept as the default fallback so
  16-bit NAC normalization, overlap merging, and tests do not require `sahi` to
  be installed.

## Configuration

`DetectorConfig` exposes `model_version`, `weights_path`, `image_size`,
`confidence_threshold`, `iou_threshold`, `tile_size`, `tile_overlap_ratio`,
`merge_iou_threshold`, `merge_ios_threshold`, `merge_strategy`, and
`slicing_backend`.
