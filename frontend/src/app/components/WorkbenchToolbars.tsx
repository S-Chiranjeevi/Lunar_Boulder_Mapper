import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Crosshair,
  Eye,
  Grid3x3,
  Route,
  Sparkles,
} from 'lucide-react';
import type { ImageMetadata } from '../types/contracts';
import type { MapLayerState } from '../../features/map/types';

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
}

/**
 * Displays active scene telemetry, previous/next scene cycling, and the 3D/2D view-mode switcher.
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
}: TelemetrySceneBarProps) {
  const isMobile = variant === 'mobile';
  const subtitle = selectedImage
    ? `${selectedImage.width_px}×${selectedImage.height_px} px · ${gsdDisplay} m/px NAC`
    : coordsLabel;

  return (
    <div
      className={
        isMobile
          ? 'bg-[#111317]/95 backdrop-blur-md rounded-[6px] px-2.5 py-2 border border-white/15 flex flex-col gap-2 w-full shadow-lg'
          : 'bg-[#111317]/95 backdrop-blur-md rounded-[6px] px-3 py-1.5 border border-white/15 flex items-center gap-3 shadow-lg'
      }
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div
          className={`flex items-center gap-2 min-w-0 ${
            isMobile ? '' : 'pr-2 border-r border-white/15'
          }`}
        >
          <span className="w-9 h-9 lg:w-6 lg:h-6 rounded-full border border-[#d83933]/60 bg-[#d83933]/15 flex items-center justify-center shrink-0">
            <Crosshair className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5 text-[#d83933]" />
          </span>
          <div className="leading-tight min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100 min-w-0">
              <span
                className={`truncate ${isMobile ? 'flex-1 min-w-0' : 'max-w-[160px]'}`}
              >
                {sceneTitle}
              </span>
              <span className="font-mono text-[9px] px-1 py-0.5 rounded bg-white/10 text-slate-300 shrink-0">
                LRO NAC
              </span>
              <span className="font-mono text-[9px] px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 shrink-0">
                LOCKED
              </span>
            </div>
            <div className="font-mono text-[10px] text-slate-400 tabular-nums truncate">
              {subtitle}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 lg:gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onCycleScene(-1)}
            className="p-2 lg:p-1 rounded border border-white/15 hover:border-[#d83933]/70 text-slate-300 cursor-pointer"
            title="Previous scene ([)"
            aria-label="Previous scene"
          >
            <ChevronLeft className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onCycleScene(1)}
            className="p-2 lg:p-1 rounded border border-white/15 hover:border-[#d83933]/70 text-slate-300 cursor-pointer"
            title="Next scene (])"
            aria-label="Next scene"
          >
            <ChevronRight className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5" />
          </button>
        </div>
      </div>

      <div
        className={`rounded bg-black/60 border border-white/15 p-0.5 font-mono text-[10px] sm:text-[10.5px] ${
          isMobile ? 'grid grid-cols-2 sm:grid-cols-4 gap-0.5 w-full' : 'inline-flex shrink-0'
        }`}
      >
        {VIEW_MODE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectViewMode(tab.id)}
            className={`px-2 py-2 lg:px-2.5 lg:py-1 rounded-[3px] transition-colors cursor-pointer text-center truncate ${
              viewMode === tab.id
                ? 'bg-[#d83933] text-white font-semibold'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface OverlayActionToolbarProps {
  viewMode: WorkbenchViewMode;
  layers: MapLayerState;
  filteredDetectionsCount: number;
  riskGridCellCount: number;
  splitCompare: boolean;
  traverseMode: boolean;
  onBackToOrbit: () => void;
  onTrySampleScene: () => void;
  onToggleImage: () => void;
  onToggleDetections: () => void;
  onToggleRiskGrid: () => void;
  onToggleSplitCompare: () => void;
  onToggleTraverseMode: () => void;
}

/**
 * Renders the 3D Orbit return button, sample scene trigger, and 2D hazard layer/tool toggles.
 */
export function OverlayActionToolbar({
  viewMode,
  layers,
  filteredDetectionsCount,
  riskGridCellCount,
  splitCompare,
  traverseMode,
  onBackToOrbit,
  onTrySampleScene,
  onToggleImage,
  onToggleDetections,
  onToggleRiskGrid,
  onToggleSplitCompare,
  onToggleTraverseMode,
}: OverlayActionToolbarProps) {
  const layerToggles = [
    {
      key: 'image',
      label: 'Raw Orbiter',
      active: layers.showImage,
      icon: Eye,
      onClick: onToggleImage,
    },
    {
      key: 'detections',
      label: `YOLO Detections (${filteredDetectionsCount})`,
      active: layers.showDetections,
      icon: Crosshair,
      onClick: onToggleDetections,
    },
    {
      key: 'grid',
      label: `Hazard Grid (${riskGridCellCount})`,
      active: layers.showRiskGrid,
      icon: Grid3x3,
      onClick: onToggleRiskGrid,
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 max-w-full">
      {viewMode !== '3d_orbit' && (
        <button
          type="button"
          onClick={onBackToOrbit}
          className="bg-[#111317]/95 backdrop-blur-md px-2.5 py-1.5 sm:px-3 rounded-[4px] font-mono text-[11px] text-slate-200 border border-white/15 hover:border-[#d83933]/70 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-[18px] h-[18px] lg:w-3 lg:h-3 text-[#d83933] shrink-0" />
          <span>3D ORBIT</span>
        </button>
      )}

      <button
        type="button"
        onClick={onTrySampleScene}
        className="bg-[#111317]/95 backdrop-blur-md px-2.5 py-1.5 sm:px-3 rounded-[4px] text-xs text-slate-200 border border-white/15 hover:border-[#d83933]/70 inline-flex items-center gap-1.5 cursor-pointer"
      >
        <Sparkles className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5 text-[#d83933] shrink-0" />
        <span>Try a sample scene</span>
      </button>

      {viewMode === '2d_map' && (
        <div className="bg-[#111317]/95 backdrop-blur-md px-1.5 py-1 rounded-[6px] border border-white/15 inline-flex flex-wrap items-center gap-1 text-xs shadow-lg max-w-full">
          {layerToggles.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`px-2.5 py-1.5 lg:py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer tabular-nums ${
                  item.active
                    ? 'bg-white text-black border-white font-semibold'
                    : 'bg-transparent text-slate-300 border-transparent hover:text-white'
                }`}
              >
                <Icon className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <span className="hidden sm:inline-block h-4 w-px bg-white/15 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleSplitCompare}
            className={`px-2.5 py-1.5 lg:py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
              splitCompare
                ? 'bg-white text-black border-white font-semibold'
                : 'bg-[#111317] text-slate-200 border-white/15 hover:border-white/35'
            }`}
          >
            <Columns2 className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5 shrink-0" />
            <span>Split-Compare</span>
          </button>

          <button
            type="button"
            onClick={onToggleTraverseMode}
            aria-pressed={traverseMode}
            className={`px-2.5 py-1.5 lg:py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
              traverseMode
                ? 'bg-[#d83933] text-white border-[#d83933] font-semibold'
                : 'bg-[#111317] text-slate-200 border-white/15 hover:border-white/35'
            }`}
          >
            <Route className="w-[18px] h-[18px] lg:w-3.5 lg:h-3.5 shrink-0" />
            <span>Traverse Planner</span>
          </button>
        </div>
      )}
    </div>
  );
}
