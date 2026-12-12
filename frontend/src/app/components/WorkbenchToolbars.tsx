import { ChevronLeft, ChevronRight, Crosshair } from 'lucide-react';
import type { ImageMetadata } from '../types/contracts';

export type WorkbenchViewMode = '3d_orbit' | '3d_surface' | '2d_map' | 'rover_monitor';

const VIEW_MODE_TABS: ReadonlyArray<{ id: WorkbenchViewMode; label: string }> = [
  { id: '3d_orbit', label: '3D ORBIT' },
  { id: '3d_surface', label: '3D SURFACE' },
  { id: '2d_map', label: '2D HAZARD MAP' },
  { id: 'rover_monitor', label: 'ROVER GUARD' },
];

interface TelemetrySceneBarProps {
  sceneTitle: string;
  selectedImage: ImageMetadata | null;
  gsdDisplay: string;
  coordsLabel: string;
  viewMode: WorkbenchViewMode;
  onCycleScene: (delta: number) => void;
  onSelectViewMode: (mode: WorkbenchViewMode) => void;
  variant: 'desktop' | 'mobile';
  showSceneCycle?: boolean;
  showModeTabs?: boolean;
}

/**
 * Compact scene telemetry pill showing active lunar scene, coordinates, GSD, and cycling controls.
 */
export function TelemetrySceneBar({
  sceneTitle,
  selectedImage,
  gsdDisplay,
  coordsLabel,
  viewMode,
  onCycleScene,
  onSelectViewMode,
  variant,
  showModeTabs = false,
}: TelemetrySceneBarProps) {
  const isMobile = variant === 'mobile';
  const summaryText = selectedImage
    ? `${sceneTitle} · ${selectedImage.width_px}×${selectedImage.height_px} px · ${gsdDisplay} m/px NAC`
    : `${sceneTitle} · ${coordsLabel}`;

  if (!isMobile) {
    return (
      <div className="bg-[#0d111a]/90 backdrop-blur-md rounded-full px-3.5 py-1 border border-white/15 inline-flex items-center gap-2.5 shadow-lg max-w-full">
        <Crosshair className="w-3.5 h-3.5 text-[#2b8cff] shrink-0" />
        <span className="font-mono text-[11px] text-slate-200 tabular-nums truncate max-w-[460px]">
          {summaryText}
        </span>
        <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
          LOCKED
        </span>
        <div className="flex items-center gap-1 pl-1 border-l border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => onCycleScene(-1)}
            className="p-0.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
            title="Previous scene ([)"
            aria-label="Previous scene"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onCycleScene(1)}
            className="p-0.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
            title="Next scene (])"
            aria-label="Next scene"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        {showModeTabs && (
          <div className="hidden xl:flex items-center gap-1 pl-2 border-l border-white/10 font-mono text-[10px]">
            {VIEW_MODE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectViewMode(tab.id)}
                className={`px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                  viewMode === tab.id
                    ? 'bg-[#2b8cff]/20 text-[#7db8ff] border border-[#2b8cff]/50 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[#0d111a]/92 backdrop-blur-md rounded-xl px-3 py-2 border border-white/15 flex items-center justify-between gap-2 w-full shadow-lg">
      <div className="flex items-center gap-2 min-w-0">
        <Crosshair className="w-4 h-4 text-[#2b8cff] shrink-0" />
        <span className="font-mono text-[11px] text-slate-200 tabular-nums truncate">
          {summaryText}
        </span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onCycleScene(-1)}
          className="p-1.5 rounded-lg border border-white/15 text-slate-200 cursor-pointer"
          aria-label="Previous scene"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onCycleScene(1)}
          className="p-1.5 rounded-lg border border-white/15 text-slate-200 cursor-pointer"
          aria-label="Next scene"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
