import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Compass,
  Cpu,
  Globe,
  Layers,
  Menu,
  Mountain,
  ShieldCheck,
  Sliders,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { HeroMoonBackdrop } from '../../features/map/HeroMoonBackdrop';

const BG_VIDEO =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260511_230229_7c9bc431-46cf-489a-948d-e8144d8eb5d4.mp4';

interface CoverHeroPageProps {
  apiConnected: boolean | null;
  geminiConfigured?: boolean;
  sceneCount?: number;
  onOpenOrbit: () => void;
  onOpenSurface: () => void;
  onOpenMap: () => void;
  onOpenInput: () => void;
  onOpenThresholds: () => void;
  onOpenGemini: () => void;
  onOpenRover?: () => void;
  onOpenApiModal: () => void;
}

export function CoverHeroPage({
  apiConnected,
  geminiConfigured = false,
  sceneCount = 0,
  onOpenOrbit,
  onOpenSurface,
  onOpenMap,
  onOpenInput,
  onOpenThresholds,
  onOpenGemini,
  onOpenRover,
  onOpenApiModal,
}: CoverHeroPageProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [screeningOpen, setScreeningOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);

  const screeningActions = [
    {
      label: 'Upload NAC Raster',
      hint: 'Ingest imagery & auto-manifest',
      icon: Upload,
      action: onOpenInput,
    },
    {
      label: 'Joint ML + Gemini Consensus',
      hint: 'Mutual safety veto & landing zones',
      icon: Sparkles,
      action: onOpenGemini,
    },
    {
      label: 'Live Risk Thresholds',
      hint: 'Adjust boulder size & confidence sliders',
      icon: Sliders,
      action: onOpenThresholds,
    },
    {
      label: '3D Surface Relief',
      hint: 'Interactive elevation terrain mesh',
      icon: Mountain,
      action: onOpenSurface,
    },
  ];

  return (
    <div className="relative w-full min-h-[100dvh] lg:h-[100dvh] overflow-x-hidden overflow-y-auto lg:overflow-hidden bg-[#05070b] text-white">
      {/* Full-bleed Cosmic / Lunar Horizon Video Backdrop */}
      <video
        autoPlay
        muted
        loop
        playsInline
        src={BG_VIDEO}
        className="absolute inset-0 w-full h-full object-cover brightness-90 contrast-115 saturate-[0.55]"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#05070b] via-[#05070b]/75 to-[#05070b]/30"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05070b] via-transparent to-[#05070b]/80"
        aria-hidden="true"
      />

      {/* Realistic 3D Moon Backdrop */}
      <HeroMoonBackdrop />

      {/* Synced Foreground Rim Highlight Layer */}
      <div
        className="pointer-events-none absolute inset-0 z-[15] mix-blend-lighten"
        style={{
          WebkitMaskImage:
            'radial-gradient(ellipse 36% 52% at 49% 76%, rgba(0,0,0,1) 38%, rgba(0,0,0,0.85) 62%, transparent 88%)',
          maskImage:
            'radial-gradient(ellipse 36% 52% at 49% 76%, rgba(0,0,0,1) 38%, rgba(0,0,0,0.85) 62%, transparent 88%)',
        }}
        aria-hidden="true"
      >
        <video
          autoPlay
          muted
          loop
          playsInline
          src={BG_VIDEO}
          className="w-full h-full object-cover brightness-105 contrast-125 saturate-[0.72]"
        />
      </div>

      {/* NASA-Style Top Navigation Bar */}
      <header className="relative z-30 w-full bg-[#0b0d12]/85 backdrop-blur-md border-b border-white/10 h-14 px-5 sm:px-8 lg:px-12 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-md bg-[#2b8cff]/15 border border-[#2b8cff]/50 flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4 text-[#2b8cff]" />
          </span>
          <span className="font-mono text-xs sm:text-sm font-bold tracking-[0.14em] text-white uppercase truncate">
            MOONSAFE <span className="text-slate-500">//</span>{' '}
            <span className="text-[#2b8cff]">LRO NAC</span>
          </span>
        </div>

        {/* Center NASA Menu Links */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-7 relative">
          <button
            type="button"
            onClick={() => {
              setScreeningOpen(false);
              setDiscoverOpen(false);
            }}
            className="text-[14px] font-semibold text-white hover:text-[#2b8cff] transition-colors cursor-pointer"
          >
            Explore
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setScreeningOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[14px] font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
            >
              <span>Modules</span>
              <ChevronDown
                size={15}
                className={`text-slate-400 transition-transform ${screeningOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {screeningOpen && (
              <div className="absolute top-10 left-0 w-72 bg-[#0d111a]/95 backdrop-blur-xl border border-white/15 rounded-2xl p-2 flex flex-col gap-1 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
                {screeningActions.map(({ label, hint, icon: Icon, action }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setScreeningOpen(false);
                      action();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <Icon size={16} className="text-[#2b8cff] mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">{label}</div>
                      <div className="text-[11px] text-slate-400">{hint}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setScreeningOpen(false);
              onOpenOrbit();
            }}
            className="text-[14px] font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
          >
            3D Orbit
          </button>

          <button
            type="button"
            onClick={() => {
              setScreeningOpen(false);
              onOpenMap();
            }}
            className="text-[14px] font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
          >
            Hazard Map
          </button>

          <button
            type="button"
            onClick={() => setDiscoverOpen(true)}
            className="text-[14px] font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
          >
            Architecture
          </button>
        </nav>

        {/* Right Actions */}
        <div className="hidden lg:flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenApiModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#121722] border border-white/15 hover:border-[#2b8cff]/60 px-3 py-1.5 font-mono text-xs text-slate-200 cursor-pointer"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                apiConnected ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span>{apiConnected ? 'API LIVE' : 'API SETUP'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenMap}
            className="rounded-lg bg-[#2b8cff] hover:bg-[#1f7ae6] text-white text-xs font-semibold px-3.5 py-2 transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <span>Open Mapper</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Toggle navigation menu"
          className="lg:hidden text-white p-2 rounded-lg border border-white/15 bg-white/5 cursor-pointer shrink-0"
        >
          {menuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </header>

      {/* Mobile Menu Drawer */}
      {menuOpen && (
        <div className="absolute top-16 left-4 right-4 z-30 lg:hidden bg-[#0d111a]/95 backdrop-blur-xl border border-white/15 rounded-2xl p-4 flex flex-col gap-2 max-h-[calc(100dvh-5rem)] overflow-y-auto shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenMap();
            }}
            className="flex items-center justify-between w-full px-4 py-3 rounded-xl text-base font-semibold text-white hover:bg-white/10 cursor-pointer"
          >
            <span>Open Hazard Mapper</span>
            <Layers className="w-5 h-5 text-[#2b8cff]" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenInput();
            }}
            className="flex items-center justify-between w-full px-4 py-3 rounded-xl text-base font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <span>Input Scene / Upload</span>
            <Upload className="w-5 h-5 text-[#2b8cff]" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenOrbit();
            }}
            className="flex items-center justify-between w-full px-4 py-3 rounded-xl text-base font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <span>3D Orbit</span>
            <Globe className="w-5 h-5 text-[#2b8cff]" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenApiModal();
            }}
            className="flex items-center justify-between w-full px-4 py-3 rounded-xl text-base font-medium text-slate-200 hover:bg-white/10 cursor-pointer border-t border-white/10 mt-1 pt-3"
          >
            <span>{apiConnected ? 'API • LIVE' : 'API Setup'}</span>
          </button>
        </div>
      )}

      {/* Left-Aligned NASA Solar System Exploration Hero Stack */}
      <section className="relative z-20 flex flex-col justify-center min-h-[calc(100dvh-3.5rem)] px-6 sm:px-10 lg:px-16 py-12 lg:max-w-3xl pointer-events-none">
        <div className="pointer-events-auto flex flex-col items-start">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#2b8cff]/12 border border-[#2b8cff]/35 px-3.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-[#7db8ff] mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2b8cff]" />
            NASA LRO NAC // Planetary Surface Autonomy
          </div>

          <h1 className="font-extrabold text-5xl md:text-6xl text-white tracking-tight leading-[1.08]">
            <span className="block">Lunar Hazard</span>
            <span className="block">Screening</span>
          </h1>

          <p className="text-slate-300 text-base md:text-lg max-w-lg mt-4 leading-relaxed">
            Autonomous LRO NAC boulder detection, slope thresholds, and safe landing zone mapping.
          </p>

          {/* NASA-Style Tabular Stat Row */}
          <div className="mt-8 flex flex-wrap items-center gap-8 sm:gap-12">
            <div>
              <div className="text-[#2b8cff] font-mono font-bold text-4xl tracking-tight tabular-nums">
                0.50
              </div>
              <div className="text-white font-semibold text-sm mt-1">m/px NAC GSD</div>
            </div>
            <div>
              <div className="text-[#2b8cff] font-mono font-bold text-4xl tracking-tight tabular-nums">
                512
              </div>
              <div className="text-white font-semibold text-sm mt-1">px Sliced YOLO</div>
            </div>
            <div>
              <div className="text-[#2b8cff] font-mono font-bold text-4xl tracking-tight tabular-nums">
                &lt;50%
              </div>
              <div className="text-white font-semibold text-sm mt-1">Auto-Divert Failsafe</div>
            </div>
          </div>

          {/* Primary CTA Row */}
          <div className="mt-9 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={onOpenMap}
              className="rounded-xl bg-[#2b8cff] hover:bg-[#1f7ae6] text-white text-sm md:text-base font-semibold px-7 py-3.5 shadow-[0_12px_32px_rgba(43,140,255,0.35)] transition-colors cursor-pointer inline-flex items-center gap-2.5"
            >
              <span>Open Hazard Mapper</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            {onOpenRover && (
              <button
                type="button"
                onClick={onOpenRover}
                className="rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 text-sm font-semibold px-5 py-3.5 transition-colors cursor-pointer inline-flex items-center gap-2"
              >
                <Compass className="w-4 h-4 text-[#2b8cff]" />
                <span>Rover Guard</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDiscoverOpen(true)}
              className="rounded-xl bg-transparent hover:bg-white/5 border border-white/10 text-slate-300 hover:text-white text-sm font-medium px-4 py-3.5 transition-colors cursor-pointer inline-flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-[#2b8cff]" />
              <span>How It Works</span>
            </button>
          </div>

          <p className="text-[11px] font-mono text-slate-400 mt-5">
            Research prototype hazard screening system — not flight-certified landing guidance.
          </p>
        </div>
      </section>

      {/* Dual-AI Architecture Modal */}
      {discoverOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDiscoverOpen(false)}
        >
          <div
            className="bg-[#0d111a]/95 backdrop-blur-xl border border-white/15 rounded-2xl w-full max-w-2xl p-6 flex flex-col gap-5 shadow-[0_24px_60px_rgba(0,0,0,0.8)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#2b8cff]">
                  Dual-AI Architecture // MoonSafe
                </p>
                <h2 className="text-xl font-bold text-white mt-1">
                  How CV Detection + Gemini Consensus Work Together
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDiscoverOpen(false)}
                className="p-2 rounded-full border border-white/15 text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-[#2b8cff] font-mono text-[11px]">
                  <Cpu size={14} />
                  <span>01 · 512px YOLO</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  Tiled lunar boulder detector scans LRO NAC imagery and converts pixel boxes into
                  meter-scale hazard footprints and RiskGrid cells.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-[#2b8cff] font-mono text-[11px]">
                  <Sparkles size={14} />
                  <span>02 · Gemini Vision</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  Inspects zoomed terrain patches of top boulder-free candidates to spot crater
                  rims, scarps, and deep shadows invisible to box detectors.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-emerald-300 font-mono text-[11px]">
                  <ShieldCheck size={14} />
                  <span>03 · Auto-Failsafe</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  Monitors safe terrain thresholds and autonomously flags divert corridors and
                  descent throttle-down advisories when terrain safety drops below 50%.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
              <div className="font-mono text-[11px] text-slate-400 flex flex-wrap gap-3">
                <span>Scenes loaded: {sceneCount}</span>
                <span>·</span>
                <span className={geminiConfigured ? 'text-emerald-300' : 'text-amber-300'}>
                  Gemini: {geminiConfigured ? 'Ready (.env)' : 'Configure key'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDiscoverOpen(false);
                    onOpenInput();
                  }}
                  className="border border-white/15 text-white px-4 py-2 rounded-xl text-xs font-medium hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Upload Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscoverOpen(false);
                    onOpenGemini();
                  }}
                  className="bg-[#2b8cff] hover:bg-[#1f7ae6] text-white px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span>Open Landing Consensus</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
