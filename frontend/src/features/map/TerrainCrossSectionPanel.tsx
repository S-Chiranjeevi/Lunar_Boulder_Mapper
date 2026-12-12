import { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, X } from 'lucide-react';
import type { RiskClass } from '../../app/types/contracts';
import type { CrossSectionProfile } from './lunarAnalytics';

interface TerrainCrossSectionPanelProps {
  pointCount: number;
  profile: CrossSectionProfile | null;
  onClear: () => void;
}

const RISK_COLOR: Record<RiskClass, string> = {
  safe: '#10b981',
  caution: '#dda84d',
  unsafe: '#d83933',
  uncertain: '#a48ec7',
};

export function TerrainCrossSectionPanel({
  pointCount,
  profile,
  onClear,
}: TerrainCrossSectionPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
      }
    };
  }, []);

  function scheduleHoverIdx(idx: number | null) {
    pendingHoverRef.current = idx;
    if (hoverRafRef.current !== null) return;
    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = null;
      setHoverIdx(pendingHoverRef.current);
    });
  }

  const width = 600;
  const height = 96;
  const padX = 8;
  const padTop = 12;
  const padBot = 16;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBot;

  let minH = -2.0;
  let maxH = 3.0;
  if (profile && profile.samples.length > 0) {
    for (const s of profile.samples) {
      minH = Math.min(minH, s.reliefM - 0.3);
      maxH = Math.max(maxH, s.totalHeightM + 0.5);
    }
  }
  const rangeH = Math.max(1.5, maxH - minH);

  const toSvgX = (idx: number, total: number) =>
    padX + (total <= 1 ? 0 : (idx / (total - 1)) * plotW);
  const toSvgY = (h: number) => padTop + ((maxH - h) / rangeH) * plotH;

  const hoveredSample =
    profile && hoverIdx !== null && profile.samples[hoverIdx] ? profile.samples[hoverIdx] : null;

  return (
    <div className="pointer-events-auto rounded-[6px] bg-[#111317]/95 backdrop-blur-md border border-slate-500/40 shadow-2xl overflow-hidden text-[11px] text-slate-100">
      {/* Compact Header Strip */}
      <div className="px-3 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-black/35">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-white">
            Cross-Section Profile (A → B)
          </span>
          {profile && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tabular-nums ml-1">
              <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-sky-300">
                {profile.totalDistanceM.toFixed(2)} m
              </span>
              <span
                className={`px-1.5 py-0.5 rounded bg-white/5 border border-white/10 ${
                  profile.maxObstacleHeightM > 0 ? 'text-amber-300' : 'text-slate-300'
                }`}
              >
                Max Rock {profile.maxObstacleHeightM.toFixed(2)} m
              </span>
              <span
                className={`px-1.5 py-0.5 rounded bg-white/5 border border-white/10 ${
                  profile.safeClearancePct >= 75
                    ? 'text-emerald-300'
                    : profile.safeClearancePct >= 40
                      ? 'text-amber-300'
                      : 'text-[#ff8b86]'
                }`}
              >
                {profile.safeClearancePct.toFixed(1)}% Safe Clearance
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {profile && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="px-1.5 py-0.5 rounded border border-white/15 hover:border-white/35 text-slate-300 hover:text-white inline-flex items-center gap-1 font-mono text-[10px] cursor-pointer"
              aria-label={collapsed ? 'Expand cross-section chart' : 'Collapse cross-section chart'}
            >
              {collapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              <span>{collapsed ? 'Show' : 'Hide'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClear}
            className="px-2 py-0.5 rounded border border-white/15 hover:border-[#d83933] text-slate-200 hover:text-white inline-flex items-center gap-1 font-mono text-[10px] cursor-pointer"
          >
            <X className="w-3 h-3 text-[#d83933]" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!collapsed && (
        <div className="px-3 py-2">
          {pointCount === 0 ? (
            <p className="font-mono text-[11px] text-slate-300">
              Click <span className="text-[#38bdf8] font-semibold">Point A</span> anywhere on the 2D Hazard Map to start a terrain &amp; boulder transect.
            </p>
          ) : pointCount === 1 || !profile ? (
            <p className="font-mono text-[11px] text-slate-300">
              <span className="text-[#38bdf8] font-semibold">Point A</span> locked. Click{' '}
              <span className="text-amber-300 font-semibold">Point B</span> to sample 60 elevation &amp; obstacle points.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="relative w-full">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="w-full h-24 rounded-[4px] bg-[#090b0f] border border-white/10"
                  onMouseLeave={() => scheduleHoverIdx(null)}
                >
                  {/* Baseline 0m */}
                  <line
                    x1={padX}
                    x2={width - padX}
                    y1={toSvgY(0)}
                    y2={toSvgY(0)}
                    stroke="rgba(148,163,184,0.22)"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />

                  {/* RiskGrid color bands per sample */}
                  {profile.samples.map((s, idx) => {
                    const x0 = toSvgX(idx, profile.samples.length);
                    const segW = plotW / Math.max(1, profile.samples.length - 1);
                    return (
                      <rect
                        key={`band_${idx}`}
                        x={x0 - segW * 0.5}
                        y={padTop}
                        width={segW + 0.5}
                        height={plotH}
                        fill={RISK_COLOR[s.riskClass]}
                        opacity={0.14}
                      />
                    );
                  })}

                  {/* Relative luminance relief curve */}
                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={1.6}
                    points={profile.samples
                      .map((s, idx) => `${toSvgX(idx, profile.samples.length)},${toSvgY(s.reliefM)}`)
                      .join(' ')}
                  />

                  {/* Boulder obstacle spikes & colored points */}
                  {profile.samples.map((s, idx) => {
                    const cx = toSvgX(idx, profile.samples.length);
                    const yBase = toSvgY(s.reliefM);
                    const yTop = toSvgY(s.totalHeightM);
                    const color = RISK_COLOR[s.riskClass];
                    return (
                      <g
                        key={`pt_${idx}`}
                        onMouseEnter={() => scheduleHoverIdx(idx)}
                        className="cursor-crosshair"
                      >
                        {s.boulderSpikeM > 0 && (
                          <line
                            x1={cx}
                            x2={cx}
                            y1={yBase}
                            y2={yTop}
                            stroke="#d83933"
                            strokeWidth={3}
                          />
                        )}
                        <circle
                          cx={cx}
                          cy={yTop}
                          r={hoverIdx === idx ? 3.5 : s.boulderSpikeM > 0 ? 2.5 : 1.4}
                          fill={s.boulderSpikeM > 0 ? '#f59e0b' : color}
                        />
                        <rect
                          x={cx - plotW / (profile.samples.length * 2)}
                          y={0}
                          width={plotW / profile.samples.length}
                          height={height}
                          fill="transparent"
                        />
                      </g>
                    );
                  })}

                  {/* Distance axis ticks */}
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const x = padX + frac * plotW;
                    const label = `${(frac * profile.totalDistanceM).toFixed(0)}m`;
                    return (
                      <text
                        key={frac}
                        x={x}
                        y={height - 3}
                        textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                        fill="#94a3b8"
                        fontSize="8.5"
                        fontFamily="ui-monospace, monospace"
                      >
                        {label}
                      </text>
                    );
                  })}
                </svg>

                {hoveredSample && (
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-300 tabular-nums">
                    <span>
                      @{hoveredSample.distM.toFixed(2)} m · Relief{' '}
                      {hoveredSample.reliefM >= 0 ? '+' : ''}
                      {hoveredSample.reliefM.toFixed(2)} m
                    </span>
                    <span>
                      Boulder Spike:{' '}
                      <strong className="text-amber-300">
                        {hoveredSample.boulderSpikeM.toFixed(2)} m
                      </strong>{' '}
                      ·{' '}
                      <span style={{ color: RISK_COLOR[hoveredSample.riskClass] }}>
                        {hoveredSample.riskClass.toUpperCase()}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
