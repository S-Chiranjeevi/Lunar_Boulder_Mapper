import { useState } from 'react';
import {
  ChevronDown,
  Download,
  Search,
} from 'lucide-react';
import type { ImageMetadata, ThresholdProfile } from '../types/contracts';

interface ShellHeaderProps {
  selectedImage: ImageMetadata | null;
  selectedProfile: ThresholdProfile;
  onSelectProfile: (profile: ThresholdProfile) => void;
  totalBoulders: number;
  safeTerrainPct: number | null;
  onExportReport: () => void;
  onOpenSearch: () => void;
  apiConnected: boolean | null;
  apiBaseUrl: string;
  onSaveApiBaseUrl: (url: string) => void;
  showCover: boolean;
  onOpenCover: () => void;
  onOpenWorkbench: () => void;
}

const PRESET_PILLS: Array<{ key: ThresholdProfile; label: string }> = [
  { key: 'lander', label: 'Lander' },
  { key: 'rover', label: 'Rover' },
  { key: 'custom', label: 'Custom' },
];

export function ShellHeader({
  selectedImage,
  selectedProfile,
  onSelectProfile,
  totalBoulders,
  safeTerrainPct,
  onExportReport,
  onOpenSearch,
  apiConnected,
  apiBaseUrl,
  onSaveApiBaseUrl,
  showCover,
  onOpenCover,
  onOpenWorkbench,
}: ShellHeaderProps) {
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);

  const resText =
    selectedImage &&
    selectedImage.gsd_x_m_per_px !== null &&
    selectedImage.gsd_y_m_per_px !== null
      ? `${selectedImage.gsd_x_m_per_px.toFixed(2)} m/px`
      : 'Unscaled';

  function handleSaveUrl(e: React.FormEvent) {
    e.preventDefault();
    onSaveApiBaseUrl(draftUrl);
    setShowApiConfig(false);
  }

  return (
    <header className="relative z-40 bg-black border-b border-white/[0.12] shrink-0">
      <div className="min-h-[58px] lg:h-[58px] px-4 sm:px-6 py-2 lg:py-0 grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-center gap-3">
        {/* Left: Explore / Cover toggle + sleek rectangular Search trigger */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={showCover ? onOpenWorkbench : onOpenCover}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:text-slate-300 transition cursor-pointer shrink-0"
            title={showCover ? 'Open interactive hazard workbench' : 'Return to MoonSafe cover page'}
          >
            <span>{showCover ? 'Explore' : 'Cover'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                showCover ? '-rotate-90' : ''
              }`}
            />
          </button>

          {!showCover && (
            <button
              type="button"
              onClick={onOpenWorkbench}
              className="hidden sm:inline-flex items-center text-xs font-medium text-slate-300 hover:text-white transition cursor-pointer shrink-0"
            >
              Overview
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSearch}
            className="inline-flex items-center justify-between gap-4 px-3 py-1.5 min-w-[150px] sm:min-w-[190px] rounded-[4px] bg-[#111317] border border-white/15 hover:border-white/35 text-xs text-slate-300 transition cursor-pointer shrink-0"
            title="Search lunar scenes & presets (Ctrl+K)"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-slate-300">Search</span>
            </span>
            <kbd className="font-mono text-[10px] text-slate-400">Ctrl+K</kbd>
          </button>

          {!showCover && (
            <span
              className="hidden xl:inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#94a3b8] whitespace-nowrap"
              title={`Active resolution: ${resText} · Boulders: ${totalBoulders} · Safe: ${
                safeTerrainPct !== null ? `${safeTerrainPct.toFixed(1)}%` : '--%'
              }`}
            >
              <span>{resText}</span>
              <span className="text-white/20">|</span>
              <span>{totalBoulders} rocks</span>
              {safeTerrainPct !== null && (
                <>
                  <span className="text-white/20">|</span>
                  <span className="text-emerald-400">{safeTerrainPct.toFixed(1)}% safe</span>
                </>
              )}
            </span>
          )}
        </div>

        {/* Center: Centered Mission Emblem + MOONSAFE // LRO NAC title */}
        <button
          type="button"
          onClick={onOpenCover}
          className="hidden lg:inline-flex items-center justify-center gap-2.5 px-2 py-1 text-white hover:opacity-90 transition cursor-pointer justify-self-center"
          title="MoonSafe Cover Page"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <circle cx="12" cy="12" r="9.5" stroke="rgba(255,255,255,0.85)" strokeWidth="1.4" />
            <circle cx="12" cy="12" r="4.5" fill="#1b1f26" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
            <path d="M2.5 14.5C7 9.5 17 7.5 22 9.5" stroke="#d83933" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="17.5" cy="8.5" r="1.5" fill="#d83933" />
          </svg>
          <span className="font-sans text-[13px] font-bold tracking-[-0.02em] text-white whitespace-nowrap">
            MOONSAFE <span className="font-mono text-[11px] font-normal text-[#94a3b8] ml-1">// LRO NAC</span>
          </span>
        </button>

        {/* Right: Profile Selector, API LIVE Pill, Export GeoJSON */}
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-end gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Mission vehicle class preset"
            className="inline-flex items-center rounded-[4px] bg-[#111317] border border-white/15 p-0.5 shrink-0"
          >
            {PRESET_PILLS.map((pill) => {
              const active = selectedProfile === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => onSelectProfile(pill.key)}
                  className={`px-2.5 py-1 rounded-[3px] text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-black font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setDraftUrl(apiBaseUrl);
              setShowApiConfig((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#111317] border border-white/15 hover:border-white/35 text-xs font-medium text-white transition cursor-pointer whitespace-nowrap shrink-0"
            title="Configure FastAPI Backend URL"
          >
            <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-slate-200">
              API
            </span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] font-mono text-[9px] font-bold uppercase tracking-[0.1em] ${
                apiConnected === true
                  ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                  : apiConnected === false
                    ? 'bg-[#d83933]/20 text-[#ff8b86] border border-[#d83933]/50'
                    : 'bg-white/10 text-slate-300 border border-white/15'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  apiConnected === true
                    ? 'bg-emerald-400'
                    : apiConnected === false
                      ? 'bg-[#d83933]'
                      : 'bg-slate-400'
                }`}
              />
              <span>
                {apiConnected === true
                  ? 'LIVE'
                  : apiConnected === false
                    ? 'OFFLINE'
                    : 'INIT'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onExportReport}
            disabled={!selectedImage}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-white/20 bg-transparent hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white transition cursor-pointer whitespace-nowrap"
            title="Export screening report JSON (image_px or lunar_local_m, non-Earth)"
          >
            <Download className="w-3.5 h-3.5 text-slate-300" />
            <span>Export GeoJSON</span>
          </button>
        </div>
      </div>

      {showApiConfig && (
        <form
          onSubmit={handleSaveUrl}
          className="px-4 sm:px-6 py-2.5 bg-[#0a0b0d] border-t border-white/[0.12] flex flex-col sm:flex-row sm:items-center gap-2 text-xs"
        >
          <label className="flex-1 flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#94a3b8] shrink-0">
              FastAPI Endpoint
            </span>
            <input
              type="url"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="Leave blank for same-origin /api, or enter http://localhost:8000"
              className="ms-input text-xs font-mono py-1.5 rounded-[4px] bg-black border-white/20"
            />
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              className="px-3 py-1.5 rounded-[4px] bg-[#d83933] hover:bg-[#b92b27] text-white text-xs font-semibold transition cursor-pointer"
            >
              Connect
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftUrl('');
                onSaveApiBaseUrl('');
                setShowApiConfig(false);
              }}
              className="px-3 py-1.5 rounded-[4px] border border-white/20 hover:bg-white/10 text-slate-200 text-xs font-medium transition cursor-pointer"
            >
              Reset
            </button>
          </div>
        </form>
      )}
    </header>
  );
}
