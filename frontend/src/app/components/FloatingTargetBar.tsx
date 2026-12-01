import { ChevronLeft, ChevronRight, Layers, Orbit, Target } from 'lucide-react';

export type ConsoleCanvasMode = 'orbit3d' | 'scene3d' | 'map2d';

interface FloatingTargetBarProps {
  targetTitle: string;
  targetSubtitle: string;
  tagLabel: string;
  isLocked: boolean;
  canvasMode: ConsoleCanvasMode;
  onPrev: () => void;
  onNext: () => void;
  onSelectMode: (mode: ConsoleCanvasMode) => void;
}

export function FloatingTargetBar({
  targetTitle,
  targetSubtitle,
  tagLabel,
  isLocked,
  canvasMode,
  onPrev,
  onNext,
  onSelectMode,
}: FloatingTargetBarProps) {
  return (
    <div className="ms-panel px-3 py-1.5 flex items-center gap-3 shadow-2xl max-w-[96vw]">
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/40 flex items-center justify-center text-sky-300 shrink-0">
          <Target className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-slate-100 truncate max-w-[160px]">
              {targetTitle}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[9px] text-sky-300 uppercase">
              {tagLabel}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded border font-mono text-[9px] uppercase ${
                isLocked
                  ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {isLocked ? 'LOCKED' : 'STANDBY'}
            </span>
          </div>
          <div className="font-mono text-[10px] text-slate-400 truncate max-w-[230px]">
            {targetSubtitle}
          </div>
        </div>
      </div>

      {/* Cycle Target Arrows */}
      <div className="flex items-center gap-1 border-l border-slate-700/80 pl-2">
        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous lunar scene"
          title="Previous scene ([)"
          className="w-6 h-6 rounded bg-slate-900/90 border border-slate-700 hover:border-sky-400/60 flex items-center justify-center text-slate-300 hover:text-sky-300 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onNext}
          aria-label="Next lunar scene"
          title="Next scene (])"
          className="w-6 h-6 rounded bg-slate-900/90 border border-slate-700 hover:border-sky-400/60 flex items-center justify-center text-slate-300 hover:text-sky-300 cursor-pointer"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 3D Orbit / 3D Scene / 2D Hazard Map Switcher */}
      <div className="hidden sm:flex items-center gap-1 border-l border-slate-700/80 pl-2 font-mono text-[10px]">
        <button
          type="button"
          onClick={() => onSelectMode('orbit3d')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition cursor-pointer ${
            canvasMode === 'orbit3d'
              ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Orbit className="w-3 h-3" />
          <span>3D ORBIT</span>
        </button>
        <button
          type="button"
          onClick={() => onSelectMode('scene3d')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition cursor-pointer ${
            canvasMode === 'scene3d'
              ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>3D SURFACE</span>
        </button>
        <button
          type="button"
          onClick={() => onSelectMode('map2d')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition cursor-pointer ${
            canvasMode === 'map2d'
              ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="w-3 h-3" />
          <span>2D HAZARD MAP</span>
        </button>
      </div>
    </div>
  );
}
