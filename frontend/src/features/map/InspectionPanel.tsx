import { Crosshair, ShieldAlert, X } from 'lucide-react';
import type { RiskClass } from '../../app/types/contracts';
import type { SelectedMapFeature } from './types';

interface InspectionPanelProps {
  selected: SelectedMapFeature;
  onClear: () => void;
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

export function InspectionPanel({ selected, onClear }: InspectionPanelProps) {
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
