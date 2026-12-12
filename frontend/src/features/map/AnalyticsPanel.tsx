import { useMemo } from 'react';
import { BarChart3 } from 'lucide-react';
import type { RiskClass, RiskGrid, ThresholdConfig } from '../../app/types/contracts';
import type { DetectionWithGeo } from './types';

interface AnalyticsPanelProps {
  detections: DetectionWithGeo[];
  riskGrid: RiskGrid | null;
  thresholds?: ThresholdConfig | null;
  onSelectDetection: (det: DetectionWithGeo) => void;
}

const CLASS_META: Array<{ key: RiskClass; label: string; color: string }> = [
  { key: 'safe', label: 'Safe', color: '#5bb58b' },
  { key: 'caution', label: 'Caution', color: '#dda84d' },
  { key: 'unsafe', label: 'Unsafe', color: '#dc685c' },
  { key: 'uncertain', label: 'Uncertain', color: '#a48ec7' },
];

export function AnalyticsPanel({
  detections,
  riskGrid,
  thresholds,
  onSelectDetection,
}: AnalyticsPanelProps) {
  const classBreakdown = useMemo(() => {
    const counts: Record<RiskClass, number> = {
      safe: 0,
      caution: 0,
      unsafe: 0,
      uncertain: 0,
    };
    if (!riskGrid) return { counts, total: 0 };
    for (const cell of riskGrid.cells) {
      counts[cell.class] += 1;
    }
    return { counts, total: riskGrid.cells.length };
  }, [riskGrid]);

  const sizeHistogram = useMemo(() => {
    if (detections.length === 0) return null;
    const hasMeters = detections.some(
      (d) => d.estimated_size_m !== null && Number.isFinite(d.estimated_size_m),
    );
    const items = detections
      .map((det) => {
        const val = hasMeters
          ? det.estimated_size_m
          : Math.max(det.bbox_px[2] - det.bbox_px[0], det.bbox_px[3] - det.bbox_px[1]);
        return val !== null && Number.isFinite(val) ? { det, val } : null;
      })
      .filter((x): x is { det: DetectionWithGeo; val: number } => x !== null);

    if (items.length === 0) return null;

    const minVal = Math.min(...items.map((i) => i.val));
    const maxVal = Math.max(...items.map((i) => i.val));
    const lo = Math.max(0, Math.floor(minVal * 10) / 10);
    const hi = Math.max(lo + (hasMeters ? 0.5 : 8), Math.ceil(maxVal * 10) / 10);
    const binCount = 8;
    const step = (hi - lo) / binCount;

    const bins = Array.from({ length: binCount }, (_, idx) => ({
      start: lo + idx * step,
      end: lo + (idx + 1) * step,
      items: [] as DetectionWithGeo[],
    }));

    for (const item of items) {
      const idx = Math.min(binCount - 1, Math.max(0, Math.floor((item.val - lo) / step)));
      bins[idx].items.push(item.det);
    }

    const maxCount = Math.max(1, ...bins.map((b) => b.items.length));
    return {
      unit: hasMeters ? 'm' : 'px',
      lo,
      hi,
      bins,
      maxCount,
      cautionCutoff: hasMeters ? thresholds?.caution_boulder_size_m ?? null : null,
      unsafeCutoff: hasMeters ? thresholds?.unsafe_boulder_size_m ?? null : null,
    };
  }, [detections, thresholds]);

  const topReasons = useMemo(() => {
    if (!riskGrid) return [];
    const counts = new Map<string, number>();
    for (const cell of riskGrid.cells) {
      for (const code of cell.reason_codes) {
        counts.set(code, (counts.get(code) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [riskGrid]);

  const confBands = useMemo(() => {
    const bands = [
      { label: '<40%', min: 0, max: 0.4, count: 0 },
      { label: '40–60%', min: 0.4, max: 0.6, count: 0 },
      { label: '60–80%', min: 0.6, max: 0.8, count: 0 },
      { label: '80%+', min: 0.8, max: 1.01, count: 0 },
    ];
    for (const d of detections) {
      const match = bands.find((b) => d.confidence >= b.min && d.confidence < b.max);
      if (match) match.count += 1;
    }
    return bands;
  }, [detections]);

  return (
    <div className="flex flex-col gap-3.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[#efece3] font-semibold">
          <BarChart3 className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
          <span>Scene Distribution</span>
        </div>
        <span className="font-mono text-[10px] text-[#737067]">screening metrics</span>
      </div>

      {/* RiskGrid Breakdown */}
      <div className="ms-well p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#efece3] font-medium">RiskGrid Composition</span>
          <span className="font-mono text-[#737067] tabular-nums">
            {classBreakdown.total} cells
          </span>
        </div>

        {classBreakdown.total > 0 ? (
          <>
            <div className="h-2.5 w-full rounded-sm overflow-hidden flex bg-[var(--ms-bg-surface)]">
              {CLASS_META.map(({ key, color }) => {
                const count = classBreakdown.counts[key];
                if (count === 0) return null;
                const pct = (count / classBreakdown.total) * 100;
                return (
                  <div
                    key={key}
                    style={{ width: `${pct}%`, backgroundColor: color }}
                    title={`${key}: ${count} (${pct.toFixed(1)}%)`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] font-mono tabular-nums">
              {CLASS_META.map(({ key, label, color }) => {
                const count = classBreakdown.counts[key];
                const pct = (count / classBreakdown.total) * 100;
                return (
                  <div key={key} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[#a8a498]">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      {label}
                    </span>
                    <span className="text-[#efece3]">
                      {count} <span className="text-[#737067]">({pct.toFixed(0)}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <p className="text-[11px] text-[#737067]">Run screening to view RiskGrid distribution.</p>
        )}
      </div>

      {/* Boulder Size-Frequency Distribution */}
      <div className="ms-well p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#efece3] font-medium">
            {sizeHistogram?.unit === 'm'
              ? 'Projected Boulder Size (m)'
              : 'Detection Extent (px)'}
          </span>
          <span className="font-mono text-[#737067] tabular-nums">
            n = {detections.length}
          </span>
        </div>

        {sizeHistogram ? (
          <>
            <svg
              viewBox="0 0 280 96"
              className="w-full h-24 overflow-visible"
              role="img"
              aria-label="Boulder size histogram"
            >
              {/* Baseline */}
              <line x1="0" y1="78" x2="280" y2="78" stroke="rgba(232,226,210,0.16)" strokeWidth="1" />

              {sizeHistogram.bins.map((bin, idx) => {
                const barW = 280 / sizeHistogram.bins.length;
                const h = (bin.items.length / sizeHistogram.maxCount) * 66;
                const x = idx * barW + 2;
                const w = Math.max(4, barW - 4);
                const y = 78 - h;
                const mid = (bin.start + bin.end) / 2;
                let fill = '#4cc9f0';
                if (sizeHistogram.unsafeCutoff !== null && mid >= sizeHistogram.unsafeCutoff) {
                  fill = '#dc685c';
                } else if (
                  sizeHistogram.cautionCutoff !== null &&
                  mid >= sizeHistogram.cautionCutoff
                ) {
                  fill = '#dda84d';
                }

                return (
                  <g
                    key={idx}
                    className={bin.items.length > 0 ? 'cursor-pointer' : undefined}
                    onClick={() => {
                      if (bin.items.length > 0) onSelectDetection(bin.items[0]);
                    }}
                  >
                    <rect
                      x={x}
                      y={bin.items.length > 0 ? y : 77}
                      width={w}
                      height={bin.items.length > 0 ? Math.max(2, h) : 1}
                      rx="1.5"
                      fill={bin.items.length > 0 ? fill : 'rgba(232,226,210,0.12)'}
                      opacity={bin.items.length > 0 ? 0.85 : 0.4}
                    >
                      <title>
                        {`${bin.start.toFixed(2)}–${bin.end.toFixed(2)} ${sizeHistogram.unit}: ${bin.items.length} detections`}
                      </title>
                    </rect>
                    {bin.items.length > 0 && (
                      <text
                        x={x + w / 2}
                        y={Math.max(10, y - 3)}
                        textAnchor="middle"
                        fill="#a8a498"
                        fontSize="8"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {bin.items.length}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Threshold Marker Lines */}
              {sizeHistogram.cautionCutoff !== null &&
                sizeHistogram.cautionCutoff >= sizeHistogram.lo &&
                sizeHistogram.cautionCutoff <= sizeHistogram.hi && (
                  <line
                    x1={
                      ((sizeHistogram.cautionCutoff - sizeHistogram.lo) /
                        (sizeHistogram.hi - sizeHistogram.lo)) *
                      280
                    }
                    y1="4"
                    x2={
                      ((sizeHistogram.cautionCutoff - sizeHistogram.lo) /
                        (sizeHistogram.hi - sizeHistogram.lo)) *
                      280
                    }
                    y2="78"
                    stroke="#dda84d"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                )}
              {sizeHistogram.unsafeCutoff !== null &&
                sizeHistogram.unsafeCutoff >= sizeHistogram.lo &&
                sizeHistogram.unsafeCutoff <= sizeHistogram.hi && (
                  <line
                    x1={
                      ((sizeHistogram.unsafeCutoff - sizeHistogram.lo) /
                        (sizeHistogram.hi - sizeHistogram.lo)) *
                      280
                    }
                    y1="4"
                    x2={
                      ((sizeHistogram.unsafeCutoff - sizeHistogram.lo) /
                        (sizeHistogram.hi - sizeHistogram.lo)) *
                      280
                    }
                    y2="78"
                    stroke="#dc685c"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                )}

              {/* Axis ticks */}
              <text
                x="0"
                y="91"
                fill="#737067"
                fontSize="8.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {sizeHistogram.lo.toFixed(sizeHistogram.unit === 'm' ? 1 : 0)} {sizeHistogram.unit}
              </text>
              <text
                x="280"
                y="91"
                textAnchor="end"
                fill="#737067"
                fontSize="8.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {sizeHistogram.hi.toFixed(sizeHistogram.unit === 'm' ? 1 : 0)} {sizeHistogram.unit}
              </text>
            </svg>
            <p className="text-[10px] text-[#737067]">
              Click any bar to jump to a boulder in that bin.
              {sizeHistogram.unit === 'px' && ' Metric sizes require GSD metadata.'}
            </p>
          </>
        ) : (
          <p className="text-[11px] text-[#737067]">No detections to plot.</p>
        )}
      </div>

      {/* Confidence Bands */}
      {detections.length > 0 && (
        <div className="ms-well p-3 flex flex-col gap-2">
          <span className="text-[11px] text-[#efece3] font-medium">Detector Confidence</span>
          <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
            {confBands.map((band) => (
              <div
                key={band.label}
                className="bg-[var(--ms-bg-surface)] border border-[var(--ms-border-subtle)] rounded px-2 py-1.5 text-center"
              >
                <div className="text-[#efece3] font-semibold">{band.count}</div>
                <div className="text-[#737067] mt-0.5">{band.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Cell Reason Codes */}
      {topReasons.length > 0 && (
        <div className="ms-well p-3 flex flex-col gap-2">
          <span className="text-[11px] text-[#efece3] font-medium">Top Cell Reason Codes</span>
          <div className="flex flex-col gap-1.5">
            {topReasons.map(([code, count]) => {
              const pct = classBreakdown.total > 0 ? (count / classBreakdown.total) * 100 : 0;
              return (
                <div key={code} className="flex flex-col gap-0.5 text-[10px] font-mono">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#a8a498] truncate">{code}</span>
                    <span className="text-[#efece3] tabular-nums shrink-0">{count}</span>
                  </div>
                  <div className="h-1 rounded-sm bg-[var(--ms-bg-surface)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--ms-accent)]"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
