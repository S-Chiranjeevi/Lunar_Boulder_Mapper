import { useState } from 'react';
import { Crosshair, ShieldAlert, Sun, X } from 'lucide-react';
import type {
  ImageMetadata,
  RiskClass,
  RiskGrid,
  ThresholdProfile,
} from '../../app/types/contracts';
import { clampFinite } from './coordinates';
import type { SelectedMapFeature } from './types';

interface InspectionPanelProps {
  selected: SelectedMapFeature;
  onClear: () => void;
  activeProfile?: ThresholdProfile;
  riskGrid?: RiskGrid | null;
  imageMetadata?: ImageMetadata | null;
}

const RISK_CLASS_TEXT: Record<RiskClass, string> = {
  safe: 'text-[#65b995]',
  caution: 'text-[#e3b35c]',
  unsafe: 'text-[#eb9d94]',
  uncertain: 'text-[#b5a3d4]',
};

function fmtNum(val: number | null | undefined, unit: string, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return 'unavailable';
  }
  return `${val.toFixed(digits)} ${unit}`;
}

export function InspectionPanel({
  selected,
  onClear,
  activeProfile,
  riskGrid = null,
  imageMetadata = null,
}: InspectionPanelProps) {
  const [sunElevationDeg, setSunElevationDeg] = useState(15);

  if (!selected) {
    return (
      <div className="ms-well p-3 flex flex-col gap-1.5 text-xs text-[#a8a498]">
        <div className="flex items-center gap-2 text-[#efece3] font-medium">
          <Crosshair className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
          <span>No Feature Selected</span>
        </div>
        <p className="text-[11px] text-[#737067] leading-relaxed">
          Click a boulder bounding box or RiskGrid cell on the map, or select a candidate below.
        </p>
      </div>
    );
  }

  if (selected.kind === 'detection') {
    const d = selected.detection;
    const pos = d.position;
    const unit = pos.frame === 'lunar_local_m' ? 'm' : 'px';
    const breakdown = pos.uncertainty_breakdown;

    return (
      <div className="ms-well p-3 flex flex-col gap-2.5 text-xs">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ms-border-subtle)]">
          <div className="flex items-center gap-2 min-w-0">
            <Crosshair className="w-3.5 h-3.5 text-[#4cc9f0] shrink-0" />
            <h3 className="text-xs font-semibold font-mono text-[#efece3] truncate">
              {d.detection_id}
            </h3>
          </div>
          <button type="button" onClick={onClear} className="ms-btn-ghost p-1" aria-label="Clear selection">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 tabular-nums">
          <dt className="text-[#737067]">Confidence</dt>
          <dd className="font-mono text-right text-[#efece3]">{(d.confidence * 100).toFixed(1)}%</dd>

          <dt className="text-[#737067]">Projected Size</dt>
          <dd className="font-mono text-right text-[#efece3]">{fmtNum(d.estimated_size_m, 'm')}</dd>

          <dt className="text-[#737067]">Size Uncertainty</dt>
          <dd className="font-mono text-right text-[#efece3]">
            {d.size_uncertainty_m !== null ? `±${d.size_uncertainty_m.toFixed(2)} m` : 'unavailable'}
          </dd>

          <dt className="text-[#737067]">Frame</dt>
          <dd className="font-mono text-right text-[#efece3]">{pos.frame}</dd>

          <dt className="text-[#737067]">Position (X, Y)</dt>
          <dd className="font-mono text-right text-[#efece3]">
            {pos.x.toFixed(2)}, {pos.y.toFixed(2)} {unit}
          </dd>

          <dt className="text-[#737067]">Pos. Uncertainty</dt>
          <dd className="font-mono text-right text-[#efece3]">
            {pos.uncertainty_m !== null ? `±${pos.uncertainty_m.toFixed(2)} m` : 'uncertain'}
          </dd>

          {breakdown && (
            <>
              <dt className="text-[#737067]">Model Loc. Error</dt>
              <dd className="font-mono text-right text-[#a8a498]">
                {fmtNum(breakdown.model_localization_m, 'm')}
              </dd>
              <dt className="text-[#737067]">Georef. Unc.</dt>
              <dd className="font-mono text-right text-[#a8a498]">
                {fmtNum(breakdown.georeferencing_m, 'm')}
              </dd>
            </>
          )}

          <dt className="text-[#737067]">Model</dt>
          <dd className="font-mono text-right text-[#a8a498] truncate">{d.model_version}</dd>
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
            resolvedProfile === 'rover' ? 'Rover' : 'Lander';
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
                    {sunElevationDeg.toFixed(1)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={45}
                  step={1}
                  value={sunElevationDeg}
                  onChange={(e) =>
                    setSunElevationDeg(clampFinite(Number(e.target.value), 5, 45, 15))
                  }
                  className="w-full accent-[#d83933] cursor-pointer"
                />
                <div className="flex justify-between font-mono text-[9px] text-slate-500">
                  <span>5.0° (South Pole)</span>
                  <span>15.0° default</span>
                  <span>45.0°</span>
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
          <div className="flex flex-col gap-1 pt-2 border-t border-[var(--ms-border-subtle)]">
            <span className="text-[11px] text-[#737067]">Position Reason Codes</span>
            <div className="flex flex-wrap gap-1">
              {pos.reason_codes.map((code) => (
                <span
                  key={code}
                  className="px-1.5 py-0.5 rounded bg-[#a48ec7]/10 border border-[#a48ec7]/30 font-mono text-[10px] text-[#c7b6e3]"
                >
                  {code}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const c = selected.cell;
  return (
    <div className="ms-well p-3 flex flex-col gap-2.5 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ms-border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-3.5 h-3.5 text-[var(--ms-accent)] shrink-0" />
          <h3 className="text-xs font-semibold font-mono text-[#efece3] truncate">
            Cell {c.cell_id}
          </h3>
        </div>
        <button type="button" onClick={onClear} className="ms-btn-ghost p-1" aria-label="Clear selection">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 tabular-nums">
        <dt className="text-[#737067]">Risk Class</dt>
        <dd className={`font-mono text-right uppercase font-semibold ${RISK_CLASS_TEXT[c.class]}`}>
          {c.class}
        </dd>

        <dt className="text-[#737067]">Boulder Count</dt>
        <dd className="font-mono text-right text-[#efece3]">{c.boulder_count}</dd>

        <dt className="text-[#737067]">Max Projected Size</dt>
        <dd className="font-mono text-right text-[#efece3]">{fmtNum(c.max_size_m, 'm')}</dd>

        <dt className="text-[#737067]">Coverage</dt>
        <dd className="font-mono text-right text-[#efece3]">{(c.coverage * 100).toFixed(1)}%</dd>

        <dt className="text-[#737067]">Center (X, Y)</dt>
        <dd className="font-mono text-right text-[#efece3]">
          {c.x.toFixed(2)}, {c.y.toFixed(2)}
        </dd>

        {c.size_risk && c.density_risk && (
          <>
            <dt className="text-[#737067]">Size / Density</dt>
            <dd className="font-mono text-right text-[#a8a498]">
              {c.size_risk} / {c.density_risk}
            </dd>
          </>
        )}
      </dl>

      <div className="flex flex-col gap-1 pt-2 border-t border-[var(--ms-border-subtle)]">
        <span className="text-[11px] text-[#737067]">Reason Codes</span>
        {c.reason_codes.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {c.reason_codes.map((code) => (
              <span
                key={code}
                className="px-1.5 py-0.5 rounded bg-[var(--ms-bg-elevated)] border border-[var(--ms-border-strong)] font-mono text-[10px] text-[#a8a498]"
              >
                {code}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[11px] text-[#737067]">None</span>
        )}
      </div>
    </div>
  );
}
