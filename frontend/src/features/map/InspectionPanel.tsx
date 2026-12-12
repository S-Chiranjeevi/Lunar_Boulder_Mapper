import { useState } from 'react';
import { ArrowUpRight, Crosshair, Info, ShieldAlert, Sun, X } from 'lucide-react';
import type {
  CoordinateFrame,
  ImageMetadata,
  RiskClass,
  RiskGrid,
  ThresholdConfig,
  ThresholdProfile,
} from '../../app/types/contracts';
import { getLinkedDetectionsForCell } from './coordinates';
import type { DetectionWithGeo, RiskCellWithBounds, SelectedMapFeature } from './types';

interface InspectionPanelProps {
  selected: SelectedMapFeature;
  onClear: () => void;
  detections?: DetectionWithGeo[];
  riskGrid?: RiskGrid | null;
  activeThresholds?: Partial<ThresholdConfig>;
  activeProfile?: ThresholdProfile;
  imageMetadata?: ImageMetadata | null;
  onSelectFeature?: (feature: SelectedMapFeature) => void;
}

const REASON_CODE_EXPLANATIONS: Record<string, string> = {
  boulder_size_exceeds_unsafe_threshold:
    'Largest detected boulder in this cell meets or exceeds the unsafe diameter threshold.',
  boulder_size_exceeds_caution_threshold:
    'Largest detected boulder in this cell meets or exceeds the caution diameter threshold.',
  boulder_count_exceeds_unsafe_threshold:
    'Number of detected boulders in this cell meets or exceeds the unsafe count threshold.',
  boulder_count_exceeds_caution_threshold:
    'Number of detected boulders in this cell meets or exceeds the caution count threshold.',
  boulder_density_exceeds_unsafe_threshold:
    'Boulder density per covered area meets or exceeds the unsafe density limit.',
  boulder_density_exceeds_caution_threshold:
    'Boulder density per covered area meets or exceeds the caution density limit.',
  size_and_density_disagree_worst_case_wins:
    'Size risk and density risk disagreed; conservative worst-case severity determined this class.',
  size_and_density_disagree_size_wins:
    'Size risk and density risk disagreed; size-priority policy selected the size risk class.',
  size_and_density_disagree_density_wins:
    'Size risk and density risk disagreed; density-priority policy selected the density risk class.',
  missing_image_coverage:
    'Image coverage is reported as missing, so reliable terrain screening cannot be established.',
  partial_image_coverage:
    'Image has partial coverage without a per-cell coverage mask; cell reliability cannot be confirmed.',
  insufficient_cell_coverage:
    'Image footprint covers less than the minimum required fraction of this cell.',
  missing_gsd_cannot_resolve_size:
    'Image pixel scale (m/px) is missing, so physical boulder sizes cannot be computed.',
  image_resolution_cannot_resolve_unsafe_threshold:
    'Image pixel scale is too coarse to resolve boulders down to the unsafe threshold size.',
  image_resolution_cannot_resolve_caution_threshold:
    'Image pixel scale is too coarse to resolve boulders down to the caution threshold size.',
  missing_boulder_size_estimate:
    'At least one detection inside this cell lacks a projected size estimate in metres.',
  boulder_size_uncertainty_too_high:
    'Estimated boulder size uncertainty exceeds the configured tolerance.',
  boulder_relative_size_uncertainty_too_high:
    'Relative size uncertainty exceeds the configured tolerance.',
  detection_confidence_below_threshold:
    'At least one detection in this cell falls below the configured confidence cutoff.',
  position_uncertainty_too_high:
    'Detection position uncertainty exceeds the configured limit.',
  detection_position_uncertain:
    'At least one detection in this cell has an uncertain position.',
  unreferenced_image_px_frame:
    'No valid lunar transform is present; cell coordinates are image pixels (image_px), not lunar metres or Earth lat/long.',
  unavailable_lunar_georeferencing:
    'Lunar georeferencing is unavailable, so position in lunar metres is unknown.',
  missing_image_to_lunar_transform:
    'No image_to_lunar transform was supplied; pixel coordinates are preserved and marked uncertain.',
  coordinate_frame_not_lunar_local_m:
    'Image metadata frame is image_px rather than lunar_local_m.',
  rejected_earth_crs:
    'Transform declared an Earth geographic/lat-long CRS and was rejected.',
  transform_marked_unreliable:
    'Georeferencing transform is flagged unreliable in metadata.',
  model_localization_error_unknown:
    'Detector did not supply pixel localization error; no fixed 1-pixel error was assumed.',
  georeferencing_uncertainty_unknown:
    'Transform metadata did not specify a georeferencing uncertainty in metres.',
};

function explainReasonCode(code: string): string {
  return REASON_CODE_EXPLANATIONS[code] ?? code.replace(/_/g, ' ');
}

function fmtNum(val: number | null | undefined, unit: string, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return 'N/A (unavailable)';
  }
  return `${val.toFixed(digits)} ${unit}`;
}

function classSummaryText(cell: RiskCellWithBounds): string {
  if (cell.class === 'uncertain') {
    return 'Marked UNCERTAIN because coverage, pixel scale, or detection/position reliability preconditions were not met.';
  }
  if (cell.class === 'unsafe') {
    return 'Marked UNSAFE (screening only) because boulder size or count/density exceeded the configured unsafe cutoff.';
  }
  if (cell.class === 'caution') {
    return 'Marked CAUTION (screening only) because boulder size or count/density exceeded the caution cutoff without triggering unsafe.';
  }
  return 'Marked SAFE under illustrative screening thresholds only (no boulder exceeded caution limits; not a landing safety guarantee).';
}

function badgeClassesForClass(cls: RiskClass): string {
  if (cls === 'unsafe') return 'bg-red-500/20 border-red-400/50 text-red-200';
  if (cls === 'caution') return 'bg-amber-500/20 border-amber-400/50 text-amber-200';
  if (cls === 'uncertain') return 'bg-violet-500/20 border-violet-400/50 text-violet-200';
  return 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200';
}

export function InspectionPanel({
  selected,
  onClear,
  detections = [],
  riskGrid = null,
  activeThresholds,
  activeProfile,
  imageMetadata = null,
  onSelectFeature,
}: InspectionPanelProps) {
  const [sunElevationDeg, setSunElevationDeg] = useState(15);

  if (!selected) {
    return (
      <section className="ms-panel-elevated p-3.5 flex flex-col gap-1.5 text-xs text-slate-400">
        <div className="flex items-center gap-2 text-slate-200">
          <Crosshair className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <h3 className="text-xs font-semibold uppercase tracking-wider">
            Map Feature Inspector
          </h3>
        </div>
        <p className="text-[11px] leading-relaxed">
          Click any RiskGrid cell or boulder detection on the 2D map to inspect why a cell was
          classified safe, caution, unsafe, or uncertain, along with reason codes and linked
          detections.
        </p>
      </section>
    );
  }

  if (selected.kind === 'detection') {
    const d = selected.detection;
    const pos = d.position;
    const isLunar = pos.frame === 'lunar_local_m';
    const unit = isLunar ? 'm' : 'px';
    const breakdown = pos.uncertainty_breakdown;
    const confPct = Math.max(0, Math.min(100, d.confidence * 100));

    const verdict = pos.uncertain
      ? { label: 'UNCERTAIN POS', cls: 'bg-violet-500/20 border-violet-400/50 text-violet-200' }
      : d.estimated_size_m !== null &&
          d.estimated_size_m >= (activeThresholds?.unsafe_boulder_size_m ?? 1.0)
        ? { label: 'EXCEEDS UNSAFE', cls: 'bg-red-500/20 border-red-400/50 text-red-200' }
        : d.estimated_size_m !== null &&
            d.estimated_size_m >= (activeThresholds?.caution_boulder_size_m ?? 0.5)
          ? { label: 'EXCEEDS CAUTION', cls: 'bg-amber-500/20 border-amber-400/50 text-amber-200' }
          : { label: 'BELOW CAUTION', cls: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' };

    return (
      <section className="ms-panel-elevated p-3.5 flex flex-col gap-3 text-xs hud-animate-in hud-reticle">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Crosshair className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <h3 className="text-xs font-mono font-semibold text-slate-100 truncate">
              {d.detection_id}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`px-2 py-0.5 rounded border font-mono text-[10px] ${verdict.cls}`}>
              {verdict.label}
            </span>
            <button
              type="button"
              onClick={onClear}
              aria-label="Clear selected detection"
              className="text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Confidence Meter */}
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-400">Detector Score (uncalibrated)</span>
            <span className="font-mono text-sky-300 font-semibold">{confPct.toFixed(1)}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-300"
              style={{ width: `${confPct}%` }}
            />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px]">
          <dt className="text-slate-400">Projected Size</dt>
          <dd className="font-mono text-right text-slate-100">
            {fmtNum(d.estimated_size_m, 'm')}
            {d.size_uncertainty_m !== null ? ` ±${d.size_uncertainty_m.toFixed(2)}` : ''}
          </dd>

          <dt className="text-slate-400">3D Height</dt>
          <dd className="font-mono text-right text-slate-400">Shadow-estimated below</dd>

          <dt className="text-slate-400">Coordinate Frame</dt>
          <dd className="font-mono text-right text-sky-300">
            {isLunar ? 'lunar_local_m' : 'image_px (pixels)'}
          </dd>

          <dt className="text-slate-400">Position (X, Y)</dt>
          <dd className="font-mono text-right text-slate-100 break-all">
            {pos.x.toFixed(2)}, {pos.y.toFixed(2)} {unit}
          </dd>

          <dt className="text-slate-400">Position Uncertainty</dt>
          <dd className="font-mono text-right text-slate-100">
            {pos.uncertainty_m !== null ? `±${pos.uncertainty_m.toFixed(2)} m` : 'uncertain'}
          </dd>

          {breakdown && (
            <>
              <dt className="text-slate-400">Model Loc. Error</dt>
              <dd className="font-mono text-right text-slate-200">
                {fmtNum(breakdown.model_localization_m, 'm')}
              </dd>
              <dt className="text-slate-400">Georef. Uncertainty</dt>
              <dd className="font-mono text-right text-slate-200">
                {fmtNum(breakdown.georeferencing_m, 'm')}
              </dd>
            </>
          )}
        </dl>

        {/* Solar Shadow Height Estimator */}
        {(() => {
          const gsdFallback = imageMetadata?.gsd_x_m_per_px ?? 0.5;
          const bboxExtentPx = Math.max(
            Math.abs(d.bbox_px[2] - d.bbox_px[0]),
            Math.abs(d.bbox_px[3] - d.bbox_px[1]),
          );
          const shadowLengthM = d.estimated_size_m ?? bboxExtentPx * gsdFallback;
          const estimatedHeightM =
            shadowLengthM * Math.tan((sunElevationDeg * Math.PI) / 180);
          const resolvedProfile: ThresholdProfile =
            activeProfile ?? riskGrid?.threshold_profile ?? 'lander';
          const clearanceLimitM = resolvedProfile === 'rover' ? 0.3 : 0.5;
          const clearanceLabel =
            resolvedProfile === 'rover' ? 'Pragyan-class Rover' : 'Vikram-class Lander';
          const isHazard = estimatedHeightM > clearanceLimitM;

          return (
            <div className="rounded-[6px] bg-[#111317] border border-white/15 p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Sun className="w-3.5 h-3.5 text-[#d83933] shrink-0" />
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-200 truncate">
                    Solar Shadow Height Estimator
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-[3px] border font-mono text-[10px] font-bold tracking-wider shrink-0 ${
                    isHazard
                      ? 'bg-[#d83933]/20 border-[#d83933] text-[#ff938e]'
                      : 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300'
                  }`}
                >
                  {isHazard ? 'CLEARANCE HAZARD' : 'PASS'}
                </span>
              </div>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">Sun Elevation Angle</span>
                  <span className="font-mono text-white font-semibold">
                    {sunElevationDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={45}
                  step={1}
                  value={sunElevationDeg}
                  onChange={(e) => setSunElevationDeg(Number(e.target.value))}
                  className="w-full accent-[#d83933] cursor-pointer"
                />
                <div className="flex justify-between font-mono text-[9px] text-slate-500">
                  <span>5° (South Pole)</span>
                  <span>15° default</span>
                  <span>45°</span>
                </div>
              </label>

              <dl className="grid grid-cols-2 gap-y-1 gap-x-2 pt-2 border-t border-white/10 text-[11px]">
                <dt className="text-slate-400">Shadow Extent</dt>
                <dd className="font-mono text-right text-slate-200">
                  {shadowLengthM.toFixed(2)} m
                </dd>

                <dt className="text-slate-400">Est. Boulder Height</dt>
                <dd
                  className={`font-mono text-right font-semibold ${
                    isHazard ? 'text-[#ff938e]' : 'text-emerald-300'
                  }`}
                >
                  {estimatedHeightM.toFixed(2)} m
                </dd>

                <dt className="text-slate-400">Clearance Limit</dt>
                <dd className="font-mono text-right text-slate-200">
                  {clearanceLimitM.toFixed(2)} m ({clearanceLabel})
                </dd>
              </dl>
            </div>
          );
        })()}

        {pos.reason_codes && pos.reason_codes.length > 0 && (
          <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800/80">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">
              Position Notes
            </span>
            <ul className="flex flex-col gap-1">
              {pos.reason_codes.map((code) => (
                <li
                  key={code}
                  className="rounded bg-violet-950/45 border border-violet-500/30 p-1.5 text-[10px] text-violet-100"
                >
                  <div className="font-mono text-violet-300 break-all">{code}</div>
                  <div className="text-slate-300 mt-0.5">{explainReasonCode(code)}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  const c = selected.cell;
  const gridFrame: CoordinateFrame = riskGrid?.coordinate_frame ?? 'image_px';
  const cellCenterUnit = gridFrame === 'lunar_local_m' ? 'm' : 'px';
  const linked = getLinkedDetectionsForCell(c, detections, gridFrame);

  const gridConfig = (
    riskGrid as (RiskGrid & { threshold_config?: Partial<ThresholdConfig> }) | null
  )?.threshold_config;
  const effectiveCautionSize =
    activeThresholds?.caution_boulder_size_m ?? gridConfig?.caution_boulder_size_m;
  const effectiveUnsafeSize =
    activeThresholds?.unsafe_boulder_size_m ?? gridConfig?.unsafe_boulder_size_m;
  const effectiveCautionCount =
    activeThresholds?.caution_boulder_count ?? gridConfig?.caution_boulder_count;
  const effectiveUnsafeCount =
    activeThresholds?.unsafe_boulder_count ?? gridConfig?.unsafe_boulder_count;
  const effectiveMinCov =
    (activeThresholds as { min_valid_coverage?: number } | undefined)?.min_valid_coverage ??
    activeThresholds?.min_cell_coverage ??
    (gridConfig as { min_valid_coverage?: number } | undefined)?.min_valid_coverage;

  return (
    <section className="ms-panel-elevated p-3.5 flex flex-col gap-3 text-xs hud-animate-in hud-reticle">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <h3 className="text-xs font-mono font-semibold text-slate-100 truncate">{c.cell_id}</h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2 py-0.5 rounded border font-mono text-[10px] uppercase ${badgeClassesForClass(
              c.class,
            )}`}
          >
            {c.class}
          </span>
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear selected cell"
            className="text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Plain-language Verdict Summary */}
      <p className="text-[11px] text-slate-200 leading-relaxed bg-slate-900/75 border border-slate-800 rounded-lg p-2.5">
        {classSummaryText(c)}
      </p>

      {/* Cell Metrics */}
      <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px]">
        <dt className="text-slate-400">Boulder Count</dt>
        <dd className="font-mono text-right text-slate-100">{c.boulder_count}</dd>

        <dt className="text-slate-400">Max Projected Size</dt>
        <dd className="font-mono text-right text-slate-100">{fmtNum(c.max_size_m, 'm')}</dd>

        <dt className="text-slate-400">Cell Coverage</dt>
        <dd className="font-mono text-right text-slate-100">{(c.coverage * 100).toFixed(1)}%</dd>

        <dt className="text-slate-400">Cell Center ({cellCenterUnit})</dt>
        <dd className="font-mono text-right text-slate-100 break-all">
          {c.x.toFixed(1)}, {c.y.toFixed(1)} {cellCenterUnit}
        </dd>

        <dt className="text-slate-400">Coordinate Frame</dt>
        <dd className="font-mono text-right text-sky-300">
          {gridFrame === 'lunar_local_m' ? 'lunar_local_m' : 'image_px (pixels)'}
        </dd>

        {c.size_risk && c.density_risk && (
          <>
            <dt className="text-slate-400">Size / Density Risk</dt>
            <dd className="font-mono text-right text-slate-200 uppercase">
              {c.size_risk} / {c.density_risk}
            </dd>
          </>
        )}
      </dl>

      {/* Threshold Context */}
      <div className="rounded-lg bg-[#090d16] border border-slate-800 p-2.5 flex flex-col gap-1 text-[10px]">
        <div className="flex items-center justify-between text-slate-300 font-medium">
          <span>Active Threshold Context</span>
          <span className="font-mono uppercase text-amber-300">
            {riskGrid?.threshold_profile ?? 'custom'} · illustrative
          </span>
        </div>
        <div className="font-mono text-slate-400 grid grid-cols-2 gap-x-2 gap-y-0.5 mt-0.5">
          <span>Cell size: {riskGrid ? `${riskGrid.cell_size_m} m` : 'N/A'}</span>
          <span>
            Min cov: {effectiveMinCov !== undefined ? `${(effectiveMinCov * 100).toFixed(0)}%` : 'N/A'}
          </span>
          <span>
            Size cutoffs:{' '}
            {effectiveCautionSize !== undefined && effectiveUnsafeSize !== undefined
              ? `${effectiveCautionSize} / ${effectiveUnsafeSize} m`
              : 'N/A'}
          </span>
          <span>
            Count cutoffs:{' '}
            {effectiveCautionCount !== undefined && effectiveUnsafeCount !== undefined
              ? `${effectiveCautionCount} / ${effectiveUnsafeCount}`
              : 'N/A'}
          </span>
        </div>
      </div>

      {/* Readable Reason Codes */}
      <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800/80">
        <span className="text-[10px] uppercase tracking-wider text-slate-400">
          Why This Cell Has Class “{c.class}”
        </span>
        {c.reason_codes.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {c.reason_codes.map((code) => (
              <li
                key={code}
                className="rounded-md bg-slate-900/85 border border-slate-700/80 p-2 text-[11px]"
              >
                <div className="font-mono text-[10px] text-sky-300 break-all">{code}</div>
                <div className="text-slate-200 mt-0.5 leading-snug">{explainReasonCode(code)}</div>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-[11px] text-slate-400">
            No hazard or uncertainty reason codes emitted for this cell.
          </span>
        )}
      </div>

      {/* Linked Detections (only when explicitly supported by cell.detection_ids or cell.bounds) */}
      <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wider text-slate-400">
            Linked Detections
          </span>
          {linked.available && (
            <span className="font-mono text-[10px] text-slate-400">
              {linked.detections.length} matched
            </span>
          )}
        </div>

        {!linked.available ? (
          <div className="flex items-start gap-1.5 text-[10px] text-slate-400 bg-slate-900/60 border border-slate-800 rounded p-2">
            <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Cell bounds or detection IDs are absent in this RiskGrid payload, so individual
              detections are not inferred.
            </span>
          </div>
        ) : linked.detections.length === 0 ? (
          <p className="text-[11px] text-slate-400">
            Zero detections mapped within this cell’s bounds.
          </p>
        ) : (
          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto hud-scroll pr-0.5">
            {linked.detections.map((det) => (
              <button
                key={det.detection_id}
                type="button"
                onClick={() => onSelectFeature?.({ kind: 'detection', detection: det })}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-slate-900/85 border border-slate-700/80 hover:border-sky-400/60 text-left text-[11px] transition cursor-pointer"
              >
                <span className="font-mono text-sky-200 truncate">{det.detection_id}</span>
                <span className="flex items-center gap-2 font-mono text-[10px] text-slate-300 shrink-0">
                  <span>
                    {det.estimated_size_m !== null
                      ? `${det.estimated_size_m.toFixed(2)} m`
                      : 'unscaled'}
                  </span>
                  <span>{(det.confidence * 100).toFixed(0)}%</span>
                  <ArrowUpRight className="w-3 h-3 text-sky-400" />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
