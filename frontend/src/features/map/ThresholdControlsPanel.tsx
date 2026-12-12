import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import {
  ILLUSTRATIVE_PROFILES,
  type ThresholdConfig,
  type ThresholdProfile,
} from '../../app/types/contracts';
import type { ThresholdRecalcPayload } from './types';

interface ThresholdControlsPanelProps {
  activeProfile: ThresholdProfile;
  currentThresholds?: ThresholdConfig | null;
  disabled: boolean;
  isUpdating: boolean;
  updateError: string | null;
  updateSuccess?: boolean;
  confidenceCutoff?: number;
  onConfidenceCutoffChange?: (value: number) => void;
  onApply: (payload: ThresholdRecalcPayload) => void;
}

export function ThresholdControlsPanel({
  activeProfile,
  currentThresholds,
  disabled,
  isUpdating,
  updateError,
  updateSuccess = false,
  confidenceCutoff = 0.25,
  onConfidenceCutoffChange,
  onApply,
}: ThresholdControlsPanelProps) {
  const seed = currentThresholds ?? ILLUSTRATIVE_PROFILES[activeProfile].defaults;
  const [profile, setProfile] = useState<ThresholdProfile>(activeProfile);
  const [cellSizeM, setCellSizeM] = useState<number>(seed.cell_size_m);
  const [cautionSizeM, setCautionSizeM] = useState<number>(seed.caution_boulder_size_m);
  const [unsafeSizeM, setUnsafeSizeM] = useState<number>(seed.unsafe_boulder_size_m);
  const [maxDensityPer100m2, setMaxDensityPer100m2] = useState<number>(() => {
    const areaRatio = Math.max(0.01, (seed.cell_size_m * seed.cell_size_m) / 100);
    return Math.max(0.5, Math.min(10, Number((seed.unsafe_boulder_count / areaRatio).toFixed(1))));
  });
  const [minCoverage, setMinCoverage] = useState<number>(
    (seed as { min_valid_coverage?: number }).min_valid_coverage ?? seed.min_cell_coverage ?? 0.8,
  );
  const [localConf, setLocalConf] = useState<number>(confidenceCutoff);

  useEffect(() => {
    setLocalConf(confidenceCutoff);
  }, [confidenceCutoff]);

  useEffect(() => {
    setProfile(activeProfile);
    if (currentThresholds) {
      setCellSizeM(currentThresholds.cell_size_m);
      setCautionSizeM(currentThresholds.caution_boulder_size_m);
      setUnsafeSizeM(currentThresholds.unsafe_boulder_size_m);
      const areaRatio = Math.max(
        0.01,
        (currentThresholds.cell_size_m * currentThresholds.cell_size_m) / 100,
      );
      setMaxDensityPer100m2(
        Math.max(
          0.5,
          Math.min(10, Number((currentThresholds.unsafe_boulder_count / areaRatio).toFixed(1))),
        ),
      );
      setMinCoverage(
        (currentThresholds as { min_valid_coverage?: number }).min_valid_coverage ??
          currentThresholds.min_cell_coverage ??
          0.8,
      );
    } else {
      const defaults = ILLUSTRATIVE_PROFILES[activeProfile].defaults;
      setCellSizeM(defaults.cell_size_m);
      setCautionSizeM(defaults.caution_boulder_size_m);
      setUnsafeSizeM(defaults.unsafe_boulder_size_m);
      const areaRatio = Math.max(0.01, (defaults.cell_size_m * defaults.cell_size_m) / 100);
      setMaxDensityPer100m2(
        Math.max(
          0.5,
          Math.min(10, Number((defaults.unsafe_boulder_count / areaRatio).toFixed(1))),
        ),
      );
      setMinCoverage(defaults.min_cell_coverage);
    }
  }, [activeProfile, currentThresholds]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const safeUnsafeSize = Math.max(cautionSizeM, unsafeSizeM);
    const areaRatio = Math.max(0.01, (cellSizeM * cellSizeM) / 100);
    const unsafeCount = Math.max(1, Math.round(maxDensityPer100m2 * areaRatio));
    const cautionCount = Math.max(0, Math.min(unsafeCount, Math.ceil(unsafeCount * 0.4)));
    setUnsafeSizeM(safeUnsafeSize);
    onConfidenceCutoffChange?.(localConf);

    onApply({
      threshold_profile: profile,
      thresholds: {
        cell_size_m: cellSizeM,
        caution_boulder_size_m: cautionSizeM,
        unsafe_boulder_size_m: safeUnsafeSize,
        caution_boulder_count: cautionCount,
        unsafe_boulder_count: unsafeCount,
        min_valid_coverage: minCoverage,
        min_detection_confidence: localConf,
      },
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10.5px] tracking-wider text-sky-300 uppercase">
          LIVE THRESHOLD SLIDERS
        </span>
        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-950/60 border border-amber-500/45 text-amber-300 uppercase">
          {profile} · UNVALIDATED
        </span>
      </div>

      <div className="ms-well p-3.5 border-slate-700/70 rounded-lg flex flex-col gap-4">
        {/* Max Safe Boulder Size */}
        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200 font-medium">Max Safe Boulder Size</span>
            <span className="font-mono font-semibold text-emerald-400 tabular-nums">
              {cautionSizeM.toFixed(2)} m
            </span>
          </div>
          <input
            type="range"
            min={0.25}
            max={8.0}
            step={0.1}
            value={cautionSizeM}
            onChange={(e) => {
              const next = Number(e.target.value);
              setProfile('custom');
              setCautionSizeM(next);
              if (unsafeSizeM < next) setUnsafeSizeM(next);
            }}
            className="ms-slider w-full"
          />
        </label>

        {/* Unsafe Boulder Size */}
        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200 font-medium">Unsafe Boulder Size</span>
            <span className="font-mono font-semibold text-rose-400 tabular-nums">
              {unsafeSizeM.toFixed(2)} m
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={10.0}
            step={0.1}
            value={unsafeSizeM}
            onChange={(e) => {
              const next = Number(e.target.value);
              setProfile('custom');
              setUnsafeSizeM(Math.max(cautionSizeM, next));
            }}
            className="ms-slider w-full"
          />
        </label>

        {/* Max Density (per 100 m²) */}
        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200 font-medium">Max Density (per 100 m²)</span>
            <span className="font-mono font-semibold text-amber-300 tabular-nums">
              {maxDensityPer100m2.toFixed(1)} / 100 m²
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={15.0}
            step={0.5}
            value={maxDensityPer100m2}
            onChange={(e) => {
              setProfile('custom');
              setMaxDensityPer100m2(Number(e.target.value));
            }}
            className="ms-slider w-full"
          />
        </label>

        {/* Confidence Cutoff */}
        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200 font-medium">Confidence Cutoff</span>
            <span className="font-mono font-semibold text-sky-400 tabular-nums">
              {Math.round(localConf * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={0.9}
            step={0.05}
            value={localConf}
            onChange={(e) => {
              const next = Number(e.target.value);
              setLocalConf(next);
              onConfidenceCutoffChange?.(next);
            }}
            className="ms-slider w-full"
          />
        </label>

        <button
          type="submit"
          disabled={disabled || isUpdating}
          className="w-full py-2 px-3 rounded-md border border-slate-600/80 bg-[#0b1322] hover:border-sky-400/70 hover:bg-[#101c31] text-slate-100 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
          <span>{isUpdating ? 'Recalculating RiskGrid…' : 'Apply & Recalculate RiskGrid'}</span>
        </button>
      </div>

      {updateError && (
        <p
          role="alert"
          className="text-[11px] text-rose-200 bg-rose-950/40 border border-rose-500/40 rounded px-2.5 py-2"
        >
          {updateError}
        </p>
      )}

      {updateSuccess && !updateError && (
        <p className="text-[11px] text-emerald-200 bg-emerald-950/35 border border-emerald-500/35 rounded px-2.5 py-2 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>RiskGrid recalculated from stored detections.</span>
        </p>
      )}
    </form>
  );
}
