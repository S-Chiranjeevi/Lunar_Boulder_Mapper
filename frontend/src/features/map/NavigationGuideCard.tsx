import { Compass, Keyboard, Mouse, X } from 'lucide-react';

interface NavigationGuideCardProps {
  open: boolean;
  onToggle: () => void;
  viewModeLabel: string;
}

export function NavigationGuideCard({
  open,
  onToggle,
  viewModeLabel,
}: NavigationGuideCardProps) {
  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="ms-panel px-2.5 py-1.5 font-mono text-[10px] text-sky-300 hover:border-sky-400/60 transition cursor-pointer flex items-center gap-1.5"
        title="Open Navigation Guide"
      >
        <Compass className="w-3.5 h-3.5" />
        <span>NAV GUIDE [?]</span>
      </button>
    );
  }

  return (
    <section
      aria-label="Navigation Guide"
      className="ms-panel hud-reticle w-60 p-3 text-[11px] flex flex-col gap-2.5 hud-animate-in"
    >
      <div className="flex items-center justify-between border-b border-sky-400/15 pb-1.5">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-sky-300 uppercase">
          Navigation Guide
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-label="Close navigation guide"
          className="text-slate-400 hover:text-slate-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400 uppercase">
          <Keyboard className="w-3 h-3 text-sky-400" />
          <span>Keyboard</span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Cycle scenes</span>
          <span className="font-mono text-[10px] text-slate-400">[ &nbsp; ]</span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Search scenes</span>
          <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-sky-300">
            Ctrl+K
          </kbd>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Toggle 3D / 2D</span>
          <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-sky-300">
            M
          </kbd>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Close modal</span>
          <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-slate-400">
            Esc
          </kbd>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 pt-1.5 border-t border-sky-400/15">
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400 uppercase">
          <Mouse className="w-3 h-3 text-sky-400" />
          <span>{viewModeLabel}</span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Rotate / Pan</span>
          <span className="font-mono text-[10px] text-slate-400">Left drag</span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Zoom</span>
          <span className="font-mono text-[10px] text-slate-400">Scroll</span>
        </div>
      </div>
    </section>
  );
}
