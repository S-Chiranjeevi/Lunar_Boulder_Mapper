import { Flame, Layers, Route, SlidersHorizontal, Sun } from 'lucide-react';
import type { RiskClass } from '../../app/types/contracts';
import { clampFinite } from './coordinates';
import type { MapLayerState } from './types';

interface LayerControlsProps {
  layers: MapLayerState;
  onChange: (next: MapLayerState) => void;
  detectionCount: number;
  cellCount: number;
  landingCandidateCount?: number;
  safeZoneCount?: number;
  autoSafeZonesActive?: boolean;
  classCounts?: Record<RiskClass, number> | null;
  traverseActive?: boolean;
  onToggleTraverse?: () => void;
}

const RISK_CLASS_LABELS: Array<{ key: RiskClass; label: string; color: string }> = [
  { key: 'safe', label: 'Safe', color: '#5bb58b' },
  { key: 'caution', label: 'Caution', color: '#dda84d' },
  { key: 'unsafe', label: 'Unsafe', color: '#dc685c' },
  { key: 'uncertain', label: 'Uncertain', color: '#a48ec7' },
];

export function LayerControls({
  layers,
  onChange,
  detectionCount,
  cellCount,
  landingCandidateCount = 0,
  safeZoneCount = 0,
  autoSafeZonesActive = false,
  classCounts,
  traverseActive = false,
  onToggleTraverse,
}: LayerControlsProps) {
  function toggleRiskClass(cls: RiskClass) {
    onChange({
      ...layers,
      visibleRiskClasses: {
        ...layers.visibleRiskClasses,
        [cls]: !layers.visibleRiskClasses[cls],
      },
    });
  }

  return (
    <div className="flex flex-col gap-3.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[#efece3] font-semibold">
          <Layers className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
          <span>Map Layers</span>
        </div>
        <span className="font-mono text-[11px] text-[#737067]">2D Authoritative</span>
      </div>

      {/* NAC Raster */}
      <div className="ms-well p-2.5 flex flex-col gap-2">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-[#efece3] font-medium">LRO NAC Image</span>
          <input
            type="checkbox"
            checked={layers.showImage}
            onChange={(e) => onChange({ ...layers, showImage: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>

        {layers.showImage && (
          <label className="flex items-center justify-between gap-3 text-[11px] text-[#a8a498]">
            <span>Opacity</span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={layers.imageOpacity}
                onChange={(e) =>
                  onChange({
                    ...layers,
                    imageOpacity: clampFinite(Number(e.target.value), 0.1, 1, 1),
                  })
                }
                className="w-24 accent-[#d83933]"
              />
              <span className="font-mono tabular-nums w-10 text-right">
                {(layers.imageOpacity * 100).toFixed(1)}%
              </span>
            </div>
          </label>
        )}
      </div>

      {/* Detections */}
      <div className="ms-well p-2.5 flex flex-col gap-2">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-[#efece3] font-medium tabular-nums">
            Detections ({detectionCount})
          </span>
          <input
            type="checkbox"
            checked={layers.showDetections}
            onChange={(e) => onChange({ ...layers, showDetections: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>

        {layers.showDetections && (
          <label className="flex items-center justify-between gap-3 text-[11px] text-[#a8a498]">
            <span>Min conf</span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={0.95}
                step={0.05}
                value={layers.minDetectionConfidence}
                onChange={(e) =>
                  onChange({
                    ...layers,
                    minDetectionConfidence: clampFinite(Number(e.target.value), 0, 0.95, 0.25),
                  })
                }
                className="w-24 accent-[#d83933]"
              />
              <span className="font-mono tabular-nums w-8 text-right">
                {layers.minDetectionConfidence.toFixed(2)}
              </span>
            </div>
          </label>
        )}
      </div>

      {/* RiskGrid */}
      <div className="ms-well p-2.5 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-[#efece3] font-medium tabular-nums">
            RiskGrid Cells ({cellCount})
          </span>
          <input
            type="checkbox"
            checked={layers.showRiskGrid}
            onChange={(e) => onChange({ ...layers, showRiskGrid: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>

        {layers.showRiskGrid && (
          <>
            <label className="flex items-center justify-between gap-3 text-[11px] text-[#a8a498]">
              <span className="inline-flex items-center gap-1">
                <SlidersHorizontal className="w-3 h-3" />
                Fill opacity
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0.1}
                  max={0.9}
                  step={0.05}
                  value={layers.riskOpacity}
                  onChange={(e) =>
                    onChange({
                      ...layers,
                      riskOpacity: clampFinite(Number(e.target.value), 0.1, 0.9, 0.35),
                    })
                  }
                  className="w-24 accent-[#d83933]"
                />
                <span className="font-mono tabular-nums w-10 text-right">
                  {(layers.riskOpacity * 100).toFixed(1)}%
                </span>
              </div>
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              {RISK_CLASS_LABELS.map(({ key, label, color }) => {
                const count = classCounts ? classCounts[key] : null;
                const active = layers.visibleRiskClasses[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleRiskClass(key)}
                    className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--ms-bg-elevated)] border-[var(--ms-border-strong)] text-[#efece3]'
                        : 'bg-transparent border-[var(--ms-border-subtle)] text-[#737067]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: active ? color : '#525049' }}
                      />
                      <span>{label}</span>
                    </span>
                    {count !== null && (
                      <span className="font-mono text-[10px] text-[#a8a498] tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Coordinate Graticule & Landing Zones */}
      <div className="ms-well p-2.5 flex flex-col gap-2">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-[#efece3] font-medium">Coordinate Graticule</span>
          <input
            type="checkbox"
            checked={layers.showGraticule}
            onChange={(e) => onChange({ ...layers, showGraticule: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-[#efece3] font-medium tabular-nums">
            Joint Landing Zones ({landingCandidateCount})
          </span>
          <input
            type="checkbox"
            checked={layers.showLandingZones}
            onChange={(e) => onChange({ ...layers, showLandingZones: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="inline-flex items-center gap-1.5 text-[#efece3] font-medium tabular-nums">
            <span className="w-2 h-2 rounded-full bg-[#10b981] shrink-0" />
            <span>Safe Zones (LZ) ({safeZoneCount})</span>
            {autoSafeZonesActive && (
              <span className="px-1 py-0.5 rounded bg-[#10b981]/15 border border-[#10b981]/40 font-mono text-[9px] text-[#10b981]">
                AUTO
              </span>
            )}
          </span>
          <input
            type="checkbox"
            checked={layers.showSafeZones}
            onChange={(e) => onChange({ ...layers, showSafeZones: e.target.checked })}
            className="accent-[#10b981]"
          />
        </label>
      </div>

      {/* Polar Sun-Angle & Shadow-Sweep Simulator */}
      <div className="ms-well p-2.5 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="inline-flex items-center gap-1.5 text-[#efece3] font-medium">
            <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Solar Illumination &amp; Shadow Sweep</span>
          </span>
          <input
            type="checkbox"
            checked={layers.showShadowSweep}
            onChange={(e) => onChange({ ...layers, showShadowSweep: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>

        {layers.showShadowSweep && (
          <div className="flex flex-col gap-2 pt-1 border-t border-white/10 text-[11px] text-[#a8a498]">
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span>Sun Elevation</span>
                <span className="text-amber-300 font-semibold">
                  {layers.sunElevationDeg.toFixed(1)}°
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={45}
                step={1}
                value={layers.sunElevationDeg}
                onChange={(e) =>
                  onChange({
                    ...layers,
                    sunElevationDeg: clampFinite(Number(e.target.value), 5, 45, 15),
                  })
                }
                className="w-full accent-[#d83933]"
              />
              <div className="flex justify-between font-mono text-[9px] text-[#737067]">
                <span>5.0° Polar</span>
                <span>15.0°</span>
                <span>45.0°</span>
              </div>
            </label>

            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span>Sun Azimuth</span>
                <span className="text-sky-300 font-semibold">
                  {layers.sunAzimuthDeg.toFixed(1)}°
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={360}
                step={5}
                value={layers.sunAzimuthDeg}
                onChange={(e) =>
                  onChange({
                    ...layers,
                    sunAzimuthDeg: clampFinite(Number(e.target.value), 0, 360, 135),
                  })
                }
                className="w-full accent-[#d83933]"
              />
            </label>
          </div>
        )}
      </div>

      {/* Ejecta / Rockfall Density Heatmap */}
      <div className="ms-well p-2.5 flex flex-col gap-1.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="inline-flex items-center gap-1.5 text-[#efece3] font-medium">
            <Flame className="w-3.5 h-3.5 text-[#d83933] shrink-0" />
            <span>Ejecta / Rockfall Density</span>
          </span>
          <input
            type="checkbox"
            checked={layers.showRockfallDensity}
            onChange={(e) => onChange({ ...layers, showRockfallDensity: e.target.checked })}
            className="accent-[#d83933]"
          />
        </label>
        {layers.showRockfallDensity && (
          <div className="flex items-center justify-between font-mono text-[9.5px] text-[#a8a498] pt-1">
            <span className="text-sky-300">LOW</span>
            <span className="h-1.5 flex-1 mx-2 rounded-full bg-gradient-to-r from-[#38bdf8] via-[#f59e0b] to-[#d83933]" />
            <span className="text-[#ff8b86]">HIGH</span>
          </div>
        )}
      </div>

      {/* Point-to-Point Traverse Planner Toggle */}
      {onToggleTraverse && (
        <div className="ms-well p-2.5">
          <button
            type="button"
            onClick={onToggleTraverse}
            aria-pressed={traverseActive}
            className={`w-full inline-flex items-center justify-between gap-2 px-2.5 py-2 rounded-[4px] border text-[11px] font-medium transition cursor-pointer ${
              traverseActive
                ? 'bg-[#d83933] border-[#d83933] text-white font-semibold'
                : 'bg-[#111317] border-white/15 text-slate-200 hover:border-white/35'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Route className="w-3.5 h-3.5" />
              <span>Traverse Planner</span>
            </span>
            <span className="font-mono text-[9px] uppercase tracking-wider opacity-90">
              {traverseActive ? 'ACTIVE' : 'OFF'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
