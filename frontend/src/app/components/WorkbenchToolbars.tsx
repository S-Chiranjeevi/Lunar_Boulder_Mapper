import {
  Activity,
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
          ? 'bg-[#0c1424]/92 backdrop-blur-md rounded-2xl px-4 py-3.5 border border-slate-700/70 flex flex-col gap-3 w-full shadow-lg'
          : 'bg-[#0c1424]/92 backdrop-blur-md rounded-xl px-3 py-1.5 border border-slate-700/70 flex items-center gap-3 shadow-lg'
      }
    >
      <div className={`flex items-center justify-between ${isMobile ? 'gap-3' : 'gap-2'} min-w-0`}>
        <div
          className={`flex items-center min-w-0 ${
            isMobile ? 'gap-3' : 'gap-2 pr-2 border-r border-slate-700/70'
          }`}
        >
          <span className="w-12 h-12 lg:w-6 lg:h-6 rounded-xl lg:rounded-lg border border-sky-400/40 bg-sky-500/15 flex items-center justify-center shrink-0">
            <Crosshair className="w-6 h-6 lg:w-3.5 lg:h-3.5 text-sky-400" />
          </span>
          <div className="leading-tight min-w-0 flex-1">
            <div className="flex items-center gap-2 lg:gap-1.5 text-base sm:text-lg lg:text-xs font-semibold text-slate-100 min-w-0">
              <span
                className={`truncate ${isMobile ? 'flex-1 min-w-0' : 'max-w-[160px]'}`}
              >
                {sceneTitle}
              </span>
              <span className="font-mono text-xs lg:text-[9px] px-2 lg:px-1.5 py-0.5 rounded-md lg:rounded bg-slate-800 text-slate-200 lg:text-slate-300 shrink-0">
                LRO NAC
              </span>
              <span className="font-mono text-xs lg:text-[9px] px-2 lg:px-1.5 py-0.5 rounded-md lg:rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                LOCKED
              </span>
            </div>
            <div className="font-mono text-xs sm:text-sm lg:text-[10px] text-slate-400 tabular-nums truncate mt-0.5 lg:mt-0">
              {subtitle}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 lg:gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onCycleScene(-1)}
            className="p-3 lg:p-1 rounded-xl lg:rounded-lg border border-slate-700/80 hover:border-sky-400/60 text-slate-200 lg:text-slate-300 cursor-pointer"
            title="Previous scene ([)"
            aria-label="Previous scene"
          >
            <ChevronLeft className="w-6 h-6 lg:w-3.5 lg:h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onCycleScene(1)}
            className="p-3 lg:p-1 rounded-xl lg:rounded-lg border border-slate-700/80 hover:border-sky-400/60 text-slate-200 lg:text-slate-300 cursor-pointer"
            title="Next scene (])"
            aria-label="Next scene"
          >
            <ChevronRight className="w-6 h-6 lg:w-3.5 lg:h-3.5" />
          </button>
        </div>
      </div>

      <div
        className={`rounded-xl lg:rounded-lg bg-[#070d19]/85 lg:bg-[#070d19]/80 border border-slate-800 p-1.5 lg:p-0.5 text-sm sm:text-base lg:font-mono lg:text-[10.5px] font-medium ${
          isMobile ? 'grid grid-cols-4 gap-1.5 w-full' : 'inline-flex shrink-0'
        }`}
      >
        {VIEW_MODE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectViewMode(tab.id)}
            className={`px-2.5 py-3 lg:px-2.5 lg:py-1 rounded-lg lg:rounded-md transition-colors cursor-pointer text-center truncate ${
              viewMode === tab.id
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50 font-semibold'
                : 'text-slate-300 lg:text-slate-400 hover:text-white lg:hover:text-slate-200 border border-transparent'
            }`}
          >
            {isMobile
              ? tab.id === '3d_orbit'
                ? 'Orbit'
                : tab.id === '3d_surface'
                  ? '3D'
                  : tab.id === '2d_map'
                    ? '2D Map'
                    : 'Rover'
              : tab.label}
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
  crossSectionMode?: boolean;
  onBackToOrbit: () => void;
  onTrySampleScene: () => void;
  onToggleImage: () => void;
  onToggleDetections: () => void;
  onToggleRiskGrid: () => void;
  onToggleSplitCompare: () => void;
  onToggleTraverseMode: () => void;
  onToggleCrossSectionMode?: () => void;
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
  crossSectionMode = false,
  onBackToOrbit,
  onTrySampleScene,
  onToggleImage,
  onToggleDetections,
  onToggleRiskGrid,
  onToggleSplitCompare,
  onToggleTraverseMode,
  onToggleCrossSectionMode,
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
    <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5 lg:gap-1.5 w-full lg:w-auto max-w-full">
      {viewMode !== '3d_orbit' && (
        <button
          type="button"
          onClick={onBackToOrbit}
          className="hidden lg:inline-flex bg-[#0c1424]/92 backdrop-blur-md px-3 py-1.5 rounded-xl font-mono text-[11px] text-slate-200 border border-slate-700/80 hover:border-sky-400/60 hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>3D ORBIT</span>
        </button>
      )}

      <button
        type="button"
        onClick={onTrySampleScene}
        className="flex-1 sm:flex-initial bg-[#0c1424]/92 backdrop-blur-md px-4 py-3 lg:px-2.5 lg:py-1.5 rounded-xl text-sm sm:text-base lg:text-xs font-medium lg:font-normal text-sky-200 border border-sky-400/35 hover:border-sky-400/70 inline-flex items-center justify-center gap-2 lg:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
      >
        <Sparkles className="w-5 h-5 lg:w-3.5 lg:h-3.5 text-sky-400 shrink-0" />
        <span>Sample scene</span>
      </button>

      {viewMode === '2d_map' && (
        <div className="w-full lg:w-auto bg-[#0c1424]/92 backdrop-blur-md p-1.5 lg:px-1.5 lg:py-1 rounded-xl border border-slate-700/70 grid grid-cols-2 sm:grid-cols-3 lg:inline-flex items-center gap-1.5 lg:gap-1 text-sm lg:text-xs shadow-lg shrink-0">
          {layerToggles.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`px-3.5 py-2.5 lg:px-2.5 lg:py-1 rounded-lg inline-flex items-center justify-center lg:justify-start gap-2 lg:gap-1.5 border transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                  item.active
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/50 font-medium'
                    : 'bg-transparent text-slate-300 lg:text-slate-400 border-transparent hover:text-white lg:hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5 lg:w-3.5 lg:h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <span className="hidden lg:inline-block h-4 w-px bg-slate-700/80 mx-0.5 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleSplitCompare}
            className={`px-3.5 py-2.5 lg:px-2.5 lg:py-1 rounded-lg inline-flex items-center justify-center lg:justify-start gap-2 lg:gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
              splitCompare
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50 font-medium'
                : 'bg-transparent text-slate-300 border-transparent hover:text-white'
            }`}
          >
            <Columns2 className="w-5 h-5 lg:w-3.5 lg:h-3.5 shrink-0" />
            <span>Split</span>
          </button>

          <button
            type="button"
            onClick={onToggleTraverseMode}
            aria-pressed={traverseMode}
            className={`px-3.5 py-2.5 lg:px-2.5 lg:py-1 rounded-lg inline-flex items-center justify-center lg:justify-start gap-2 lg:gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
              traverseMode
                ? 'bg-sky-500/25 text-sky-200 border-sky-400/60 font-medium'
                : 'bg-transparent text-slate-300 border-transparent hover:text-white'
            }`}
          >
            <Route className="w-5 h-5 lg:w-3.5 lg:h-3.5 shrink-0" />
            <span>Traverse</span>
          </button>

          {onToggleCrossSectionMode && (
            <button
              type="button"
              onClick={onToggleCrossSectionMode}
              aria-pressed={crossSectionMode}
              className={`px-3.5 py-2.5 lg:py-2 rounded-lg inline-flex items-center justify-center lg:justify-start gap-2 border transition-colors cursor-pointer whitespace-nowrap ${
                crossSectionMode
                  ? 'bg-[#d83933]/25 text-[#ffb4b0] border-[#d83933]/70 font-medium'
                  : 'bg-transparent text-slate-300 border-transparent hover:text-white'
              }`}
              title="Interactive Elevation & Hazard Cross-Section Profiler"
            >
              <Activity className="w-5 h-5 shrink-0" />
              <span>Cross-Section Profile</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
