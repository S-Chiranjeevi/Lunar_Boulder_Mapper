"""Large-image tile slicing and cross-tile duplicate box merging."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Mapping, Sequence

try:
    import numpy as _np
except ImportError:  # pragma: no cover - pure-Python fallback if numpy is absent
    _np = None  # type: ignore[assignment]


@dataclass(frozen=True)
class TileWindow:
    """Pixel crop window [x0, y0, x1, y1] inside a source raster."""

    tile_id: str
    x0: int
    y0: int
    x1: int
    y1: int

    @property
    def width(self) -> int:
        return self.x1 - self.x0

    @property
    def height(self) -> int:
        return self.y1 - self.y0


def _axis_windows(total_len: int, tile_len: int, overlap_ratio: float) -> list[tuple[int, int]]:
    if total_len <= 0 or tile_len <= 0:
        raise ValueError("total_len and tile_len must be positive")
    if total_len <= tile_len:
        return [(0, total_len)]

    overlap_px = int(round(tile_len * overlap_ratio))
    stride = max(1, tile_len - overlap_px)
    starts: list[int] = []
    pos = 0
    while pos + tile_len < total_len:
        starts.append(pos)
        pos += stride
    last_start = max(0, total_len - tile_len)
    if not starts or starts[-1] != last_start:
        starts.append(last_start)
    return [(s, min(total_len, s + tile_len)) for s in starts]


def generate_tile_windows(
    width_px: int,
    height_px: int,
    tile_size: tuple[int, int] | None,
    overlap_ratio: float,
) -> list[TileWindow]:
    """Generate overlapping tile windows covering the full image raster."""
    if width_px <= 0 or height_px <= 0:
        raise ValueError("Image dimensions must be positive")
    if tile_size is None:
        return [TileWindow(tile_id="tile_0_0", x0=0, y0=0, x1=width_px, y1=height_px)]

    tile_w, tile_h = tile_size
    xs = _axis_windows(width_px, tile_w, overlap_ratio)
    ys = _axis_windows(height_px, tile_h, overlap_ratio)

    windows: list[TileWindow] = []
    for row_idx, (y0, y1) in enumerate(ys):
        for col_idx, (x0, x1) in enumerate(xs):
            windows.append(
                TileWindow(
                    tile_id=f"tile_{col_idx}_{row_idx}",
                    x0=x0,
                    y0=y0,
                    x1=x1,
                    y1=y1,
                )
            )
    return windows


def box_iou_and_ios(box_a: Sequence[float], box_b: Sequence[float]) -> tuple[float, float]:
    """Return (IoU, IoS) where IoS = intersection / min(area_a, area_b)."""
    ax1, ay1, ax2, ay2 = (float(v) for v in box_a)
    bx1, by1, bx2, by2 = (float(v) for v in box_b)

    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return (0.0, 0.0)

    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    min_area = min(area_a, area_b)
    iou = inter / union if union > 0.0 else 0.0
    ios = inter / min_area if min_area > 0.0 else 0.0
    return (iou, ios)


def merge_tile_detections(
    detections: Sequence[Mapping[str, Any]],
    *,
    iou_threshold: float = 0.5,
    ios_threshold: float = 0.8,
    strategy: str = "nms",
    max_detections: int = 1000,
) -> list[dict[str, Any]]:
    """Merge duplicate detections produced across overlapping tile boundaries.

    Supports:
    - ``nms``: keeps the highest-confidence box and suppresses duplicates whose
      IoU >= ``iou_threshold`` or IoS >= ``ios_threshold`` (catching partial-edge
      fragments inside overlapping regions).
    - ``wbf``: clusters matching boxes and computes a confidence-weighted
      average bounding box.
    """
    if strategy not in {"nms", "wbf"}:
        raise ValueError(f"Unsupported merge strategy: {strategy!r}")

    ordered = sorted(
        (dict(item) for item in detections),
        key=lambda d: float(d["confidence"]),
        reverse=True,
    )
    if not ordered:
        return []

    if strategy == "nms":
        if _np is not None:
            return _merge_nms_numpy(ordered, iou_threshold, ios_threshold, max_detections)
        kept: list[dict[str, Any]] = []
        kept_coords: list[tuple[float, float, float, float]] = []
        for candidate in ordered:
            c_box = candidate["bbox_px"]
            cx1, cy1, cx2, cy2 = float(c_box[0]), float(c_box[1]), float(c_box[2]), float(c_box[3])
            is_dup = False
            for idx, (ex1, ey1, ex2, ey2) in enumerate(kept_coords):
                if cx2 <= ex1 or ex2 <= cx1 or cy2 <= ey1 or ey2 <= cy1:
                    continue
                iou, ios = box_iou_and_ios(c_box, kept[idx]["bbox_px"])
                if iou >= iou_threshold or ios >= ios_threshold:
                    is_dup = True
                    break
            if not is_dup:
                kept.append(candidate)
                kept_coords.append((cx1, cy1, cx2, cy2))
                if len(kept) >= max_detections:
                    break
        return kept

    if _np is not None:
        return _merge_wbf_numpy(ordered, iou_threshold, ios_threshold, max_detections)

    # Weighted box fusion (WBF) pure-Python fallback over overlapping tile predictions.
    clusters: list[list[dict[str, Any]]] = []
    cluster_rep_boxes: list[list[float]] = []
    cluster_w_sums: list[list[float]] = []
    cluster_w_totals: list[float] = []

    for candidate in ordered:
        c_box = [float(v) for v in candidate["bbox_px"]]
        cx1, cy1, cx2, cy2 = c_box
        matched_idx: int | None = None
        best_iou = -1.0
        for idx, rep_box in enumerate(cluster_rep_boxes):
            if cx2 <= rep_box[0] or rep_box[2] <= cx1 or cy2 <= rep_box[1] or rep_box[3] <= cy1:
                continue
            iou, ios = box_iou_and_ios(c_box, rep_box)
            if (iou >= iou_threshold or ios >= ios_threshold) and iou > best_iou:
                best_iou = iou
                matched_idx = idx

        w = max(1e-6, float(candidate["confidence"]))
        if matched_idx is None:
            clusters.append([candidate])
            cluster_rep_boxes.append(c_box)
            cluster_w_sums.append([c_box[0] * w, c_box[1] * w, c_box[2] * w, c_box[3] * w])
            cluster_w_totals.append(w)
        else:
            clusters[matched_idx].append(candidate)
            w_sum = cluster_w_sums[matched_idx]
            w_tot = cluster_w_totals[matched_idx] + w
            cluster_w_totals[matched_idx] = w_tot
            for axis in range(4):
                w_sum[axis] += c_box[axis] * w
            cluster_rep_boxes[matched_idx] = [w_sum[axis] / w_tot for axis in range(4)]

    merged: list[dict[str, Any]] = []
    for cluster, fused_box in zip(clusters, cluster_rep_boxes):
        top = dict(cluster[0])
        top["bbox_px"] = [round(v, 4) if math.isfinite(v) else v for v in fused_box]
        top["confidence"] = max(float(d["confidence"]) for d in cluster)
        merged.append(top)

    merged.sort(key=lambda d: float(d["confidence"]), reverse=True)
    return merged[:max_detections]


def _merge_nms_numpy(
    ordered: list[dict[str, Any]],
    iou_threshold: float,
    ios_threshold: float,
    max_detections: int,
) -> list[dict[str, Any]]:
    boxes = _np.array([d["bbox_px"] for d in ordered], dtype=_np.float64)
    areas = _np.maximum(0.0, boxes[:, 2] - boxes[:, 0]) * _np.maximum(0.0, boxes[:, 3] - boxes[:, 1])

    cap = min(max_detections, len(ordered))
    kept_boxes = _np.empty((cap, 4), dtype=_np.float64)
    kept_areas = _np.empty(cap, dtype=_np.float64)
    kept: list[dict[str, Any]] = []
    n_kept = 0

    for i, candidate in enumerate(ordered):
        cx1, cy1, cx2, cy2 = boxes[i]
        c_area = areas[i]
        is_dup = False
        if n_kept > 0:
            kb = kept_boxes[:n_kept]
            mask = (kb[:, 2] > cx1) & (kb[:, 0] < cx2) & (kb[:, 3] > cy1) & (kb[:, 1] < cy2)
            if _np.any(mask):
                sub = kb[mask]
                sub_areas = kept_areas[:n_kept][mask]
                iw = _np.maximum(0.0, _np.minimum(sub[:, 2], cx2) - _np.maximum(sub[:, 0], cx1))
                ih = _np.maximum(0.0, _np.minimum(sub[:, 3], cy2) - _np.maximum(sub[:, 1], cy1))
                inter = iw * ih
                pos = inter > 0.0
                if _np.any(pos):
                    inter_p = inter[pos]
                    sub_a = sub_areas[pos]
                    union = sub_a + c_area - inter_p
                    iou = _np.where(union > 0.0, inter_p / union, 0.0)
                    min_a = _np.minimum(sub_a, c_area)
                    ios = _np.where(min_a > 0.0, inter_p / min_a, 0.0)
                    if _np.any((iou >= iou_threshold) | (ios >= ios_threshold)):
                        is_dup = True
        if not is_dup:
            kept_boxes[n_kept] = boxes[i]
            kept_areas[n_kept] = c_area
            n_kept += 1
            kept.append(candidate)
            if n_kept >= max_detections:
                break
    return kept


def _merge_wbf_numpy(
    ordered: list[dict[str, Any]],
    iou_threshold: float,
    ios_threshold: float,
    max_detections: int,
) -> list[dict[str, Any]]:
    n = len(ordered)
    boxes = _np.array([d["bbox_px"] for d in ordered], dtype=_np.float64)
    confs = _np.array([float(d["confidence"]) for d in ordered], dtype=_np.float64)
    weights = _np.maximum(1e-6, confs)
    areas = _np.maximum(0.0, boxes[:, 2] - boxes[:, 0]) * _np.maximum(0.0, boxes[:, 3] - boxes[:, 1])

    rep_boxes = _np.empty((n, 4), dtype=_np.float64)
    rep_areas = _np.empty(n, dtype=_np.float64)
    w_sums = _np.empty((n, 4), dtype=_np.float64)
    w_totals = _np.empty(n, dtype=_np.float64)
    cluster_tops: list[dict[str, Any]] = []
    cluster_max_conf: list[float] = []
    m = 0

    for i, candidate in enumerate(ordered):
        c_box = boxes[i]
        cx1, cy1, cx2, cy2 = c_box
        c_area = areas[i]
        w = float(weights[i])
        matched_idx: int | None = None

        if m > 0:
            rb = rep_boxes[:m]
            mask = (rb[:, 2] > cx1) & (rb[:, 0] < cx2) & (rb[:, 3] > cy1) & (rb[:, 1] < cy2)
            if _np.any(mask):
                cand_indices = _np.flatnonzero(mask)
                sub = rb[cand_indices]
                sub_areas = rep_areas[:m][cand_indices]
                iw = _np.maximum(0.0, _np.minimum(sub[:, 2], cx2) - _np.maximum(sub[:, 0], cx1))
                ih = _np.maximum(0.0, _np.minimum(sub[:, 3], cy2) - _np.maximum(sub[:, 1], cy1))
                inter = iw * ih
                pos = inter > 0.0
                if _np.any(pos):
                    pos_indices = cand_indices[pos]
                    inter_p = inter[pos]
                    sub_a = sub_areas[pos]
                    union = sub_a + c_area - inter_p
                    iou = _np.where(union > 0.0, inter_p / union, 0.0)
                    min_a = _np.minimum(sub_a, c_area)
                    ios = _np.where(min_a > 0.0, inter_p / min_a, 0.0)
                    valid = (iou >= iou_threshold) | (ios >= ios_threshold)
                    if _np.any(valid):
                        best_local = int(_np.argmax(_np.where(valid, iou, -1.0)))
                        matched_idx = int(pos_indices[best_local])

        if matched_idx is None:
            rep_boxes[m] = c_box
            rep_areas[m] = c_area
            w_sums[m] = c_box * w
            w_totals[m] = w
            cluster_tops.append(candidate)
            cluster_max_conf.append(float(confs[i]))
            m += 1
        else:
            w_sums[matched_idx] += c_box * w
            new_tot = w_totals[matched_idx] + w
            w_totals[matched_idx] = new_tot
            fused = w_sums[matched_idx] / new_tot
            rep_boxes[matched_idx] = fused
            rep_areas[matched_idx] = max(0.0, float(fused[2] - fused[0])) * max(0.0, float(fused[3] - fused[1]))
            if float(confs[i]) > cluster_max_conf[matched_idx]:
                cluster_max_conf[matched_idx] = float(confs[i])

    merged: list[dict[str, Any]] = []
    for idx in range(m):
        top = dict(cluster_tops[idx])
        fused_box = rep_boxes[idx]
        top["bbox_px"] = [round(float(v), 4) if math.isfinite(float(v)) else float(v) for v in fused_box]
        top["confidence"] = cluster_max_conf[idx]
        merged.append(top)

    merged.sort(key=lambda d: float(d["confidence"]), reverse=True)
    return merged[:max_detections]
