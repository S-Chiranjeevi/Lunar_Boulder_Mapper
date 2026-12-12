import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Compass,
  Cpu,
  Globe,
  Infinity as InfinityIcon,
  Layers,
  Menu,
  Mountain,
  Radar,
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
    <div className="relative w-full min-h-[100dvh] lg:h-[100dvh] overflow-x-hidden overflow-y-auto lg:overflow-hidden bg-[#04070d]">
      {/* Reaching Hand Backdrop Video */}
      <video
        autoPlay
        muted
        loop
        playsInline
        src={BG_VIDEO}
        className="absolute inset-0 w-full h-full object-cover brightness-95 contrast-110 saturate-[0.6]"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#03060c] via-[#071122]/35 to-[#03060c]/65"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-[#03060c]/95 via-[#03060c]/70 to-transparent lg:hidden"
        aria-hidden="true"
      />

      {/* Realistic 3D Moon Floating Above Hand */}
      <HeroMoonBackdrop />

      {/* Synced Foreground Hand Rim Highlight Layer */}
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

      {/* Navbar */}
      <header className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-4 sm:px-8 lg:px-12 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 sm:py-5">
        {/* Logo (Left) */}
        <div className="flex items-center gap-3.5 lg:gap-3 text-white font-extrabold lg:font-bold text-4xl sm:text-5xl lg:text-lg tracking-tight min-w-0 drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] lg:drop-shadow-none">
          <span className="w-14 h-14 sm:w-16 sm:h-16 lg:w-9 lg:h-9 rounded-2xl lg:rounded-xl bg-sky-500/20 lg:bg-sky-500/15 border border-sky-400/50 lg:border-sky-400/35 flex items-center justify-center shrink-0 shadow-lg lg:shadow-none">
            <InfinityIcon strokeWidth={2.4} className="w-8 h-8 sm:w-9 sm:h-9 lg:w-5 lg:h-5 text-sky-300" />
          </span>
          <span className="truncate">MoonSafe</span>
        </div>

        {/* Center Liquid Glass Nav Pill */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 relative"
        >
          <div className="liquid-glass flex items-center gap-1 rounded-2xl px-2 py-1.5">
            <button
              type="button"
              onClick={() => {
                setScreeningOpen(false);
                setDiscoverOpen(false);
              }}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                !discoverOpen && !screeningOpen
                  ? 'bg-white/15 text-white'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <span>Home</span>
            </button>

            <button
              type="button"
              onClick={() => setScreeningOpen((v) => !v)}
              className={`flex items-center gap-1 px-3.5 py-2 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                screeningOpen ? 'bg-white/15 text-white' : 'text-white/75 hover:text-white'
              }`}
            >
              <span>Screening</span>
              <ChevronDown
                size={15}
                className={`mt-px transition-transform ${screeningOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setScreeningOpen(false);
                onOpenOrbit();
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] font-medium text-white/75 hover:text-white transition-colors cursor-pointer"
            >
              <span>3D Orbit</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScreeningOpen(false);
                onOpenMap();
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] font-medium text-white/75 hover:text-white transition-colors cursor-pointer"
            >
              <span>Hazard Map</span>
            </button>
          </div>

          {/* Screening Dropdown Menu */}
          {screeningOpen && (
            <div className="absolute top-[56px] left-12 w-72 liquid-glass bg-[#060d1b]/92 rounded-2xl p-2 flex flex-col gap-1 shadow-2xl">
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
                  <Icon size={17} className="text-sky-300 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{label}</div>
                    <div className="text-[11px] text-slate-400">{hint}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </nav>

        {/* CTAs (Right) */}
        <div className="hidden lg:flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenApiModal}
            className="liquid-glass text-white text-[13.5px] font-medium px-4 py-2.5 rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
          >
            {apiConnected ? 'API • Live' : 'API Setup'}
          </button>
          <button
            type="button"
            onClick={onOpenInput}
            className="bg-white text-slate-950 text-[13.5px] font-semibold px-4 py-2.5 rounded-xl hover:bg-white/90 transition-colors cursor-pointer inline-flex items-center gap-2"
          >
            <span>Open Mapper</span>
            <ArrowRight size={16} />
          </button>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Toggle navigation menu"
          className="lg:hidden liquid-glass text-white p-3.5 rounded-2xl cursor-pointer shrink-0 border border-white/20"
        >
          {menuOpen ? <X className="w-7 h-7" /> : <Menu className="w-7 h-7" />}
        </button>
      </header>

      {/* Mobile Menu Drawer */}
      {menuOpen && (
        <div className="absolute top-[calc(5.5rem+env(safe-area-inset-top))] left-4 right-4 z-30 lg:hidden liquid-glass bg-[#060d1b]/95 rounded-2xl p-5 flex flex-col gap-2 max-h-[calc(100dvh-7rem)] overflow-y-auto shadow-2xl">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenInput();
            }}
            className="flex items-center justify-between w-full px-4 py-4 rounded-xl text-lg font-medium text-white/95 hover:bg-white/10 cursor-pointer"
          >
            <span>Upload NAC Raster</span>
            <Upload className="w-6 h-6 text-sky-300" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenGemini();
            }}
            className="flex items-center justify-between w-full px-4 py-4 rounded-xl text-lg font-medium text-white/95 hover:bg-white/10 cursor-pointer"
          >
            <span>Joint ML + Gemini Consensus</span>
            <Sparkles className="w-6 h-6 text-sky-300" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenOrbit();
            }}
            className="flex items-center justify-between w-full px-4 py-4 rounded-xl text-lg font-medium text-white/95 hover:bg-white/10 cursor-pointer"
          >
            <span>3D Orbit</span>
            <Globe className="w-6 h-6 text-sky-300" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenMap();
            }}
            className="flex items-center justify-between w-full px-4 py-4 rounded-xl text-lg font-medium text-white/95 hover:bg-white/10 cursor-pointer"
          >
            <span>Hazard Map</span>
            <Layers className="w-6 h-6 text-sky-300" />
          </button>
          <div className="flex gap-2.5 mt-2 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenApiModal();
              }}
              className="flex-1 liquid-glass text-white text-base font-medium px-4 py-3.5 rounded-full hover:bg-white/5 transition-colors cursor-pointer"
            >
              {apiConnected ? 'API • Live' : 'API Setup'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenInput();
              }}
              className="flex-1 bg-white text-black text-base font-semibold px-4 py-3.5 rounded-full hover:bg-white/90 transition-colors cursor-pointer"
            >
              Upload &amp; Scan
            </button>
          </div>
        </div>
      )}

      {/* Hero Frontline (Left-oriented on desktop like previous, 3/4 viewport on mobile) */}
      <section className="absolute inset-x-0 lg:left-0 lg:right-auto top-[68%] sm:top-[67%] lg:top-1/2 -translate-y-1/2 lg:-translate-y-[54%] z-20 flex flex-col items-center lg:items-start text-center lg:text-left px-5 sm:px-10 lg:px-12 lg:max-w-xl pointer-events-none">
        <div className="max-w-3xl lg:max-w-xl w-full flex flex-col items-center lg:items-start pointer-events-auto">
          <div className="inline-flex items-center gap-2 px-4 py-2 lg:px-3 lg:py-1.5 rounded-full bg-[#070d19]/75 lg:bg-sky-500/15 backdrop-blur-md border border-sky-400/40 lg:border-sky-400/30 text-sky-200 text-sm sm:text-base lg:text-xs font-medium mb-4">
            <Radar size={18} className="text-sky-400 shrink-0 lg:w-3.5 lg:h-3.5" />
            <span>LRO NAC · Joint ML + Gemini Screening</span>
          </div>

          <h1 className="text-white text-[2.5rem] sm:text-6xl lg:text-[3.35rem] font-bold leading-[1.06] lg:leading-[1.07] tracking-[-0.03em] mb-4 drop-shadow-[0_4px_24px_rgba(0,0,0,0.75)] lg:drop-shadow-none break-words">
            Mapping Safe{' '}
            <span className="text-sky-400">Lunar Touchdowns.</span>
          </h1>

          <p className="text-slate-100/95 lg:text-slate-200/90 text-base sm:text-xl lg:text-[15.5px] leading-relaxed mb-6 max-w-2xl lg:max-w-md drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] lg:drop-shadow-none break-words">
            MoonSafe fuses YOLOv8n boulder detections with Gemini Vision terrain inspection into a
            unified hazard map built to flag landing risks before touchdown.
          </p>

          <div className="w-full sm:w-auto flex flex-col sm:flex-row lg:flex lg:flex-wrap items-stretch sm:items-center justify-center lg:justify-start gap-3">
            <button
              type="button"
              onClick={onOpenMap}
              className="bg-white text-slate-950 text-base sm:text-lg lg:text-[15px] font-semibold px-8 py-4 lg:px-6 lg:py-3 rounded-2xl lg:rounded-xl hover:bg-white/90 transition-colors cursor-pointer inline-flex items-center justify-center gap-2.5 lg:gap-2 shadow-xl lg:shadow-none"
            >
              <span>Open Hazard Mapper</span>
              <ArrowRight size={20} className="lg:w-[17px] lg:h-[17px]" />
            </button>
            <div className="grid grid-cols-2 sm:flex items-center gap-3">
              {onOpenRover && (
                <button
                  type="button"
                  onClick={onOpenRover}
                  className="liquid-glass bg-[#070d19]/65 lg:bg-transparent text-sky-200 border border-sky-400/45 lg:border-sky-400/40 text-base sm:text-lg lg:text-sm font-medium px-5 sm:px-7 lg:px-5 py-4 lg:py-3 rounded-2xl lg:rounded-xl hover:bg-sky-500/20 lg:hover:bg-sky-500/15 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <Compass className="w-5 h-5 lg:w-[18px] lg:h-[18px] text-sky-300 shrink-0" />
                  <span className="truncate">Rover Guard</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDiscoverOpen(true)}
                className="liquid-glass bg-[#070d19]/65 lg:bg-transparent text-white text-base sm:text-lg lg:text-sm font-medium px-5 sm:px-7 lg:px-5 py-4 lg:py-3 rounded-2xl lg:rounded-xl hover:bg-white/15 lg:hover:bg-white/10 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Sparkles size={19} className="w-5 h-5 lg:w-4 lg:h-4 text-sky-300 shrink-0" />
                <span>How It Works</span>
              </button>
            </div>
          </div>

          <p className="text-xs sm:text-sm lg:text-[11px] text-slate-300/90 lg:text-slate-400/85 mt-4 lg:mt-3.5 drop-shadow lg:drop-shadow-none">
            Research prototype hazard screening system — not flight-certified landing guidance.
          </p>
        </div>
      </section>

      {/* Bottom 4-Card Feature Strip (Desktop, inspired by BeatAhead) */}
      <div className="hidden lg:grid grid-cols-4 gap-4 absolute bottom-6 left-12 right-12 z-20 pt-4 border-t border-white/10">
        <button
          type="button"
          onClick={onOpenInput}
          className="text-left flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center shrink-0">
            <Cpu size={19} className="text-sky-300" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white truncate">YOLOv8n + RiskGrid</div>
            <div className="text-[11.5px] text-slate-400 truncate">Tiled boulder &amp; density scoring</div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenGemini}
          className="text-left flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center shrink-0">
            <Sparkles size={19} className="text-sky-300" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white truncate">Gemini Vision AI</div>
            <div className="text-[11.5px] text-slate-400 truncate">Crater, slope &amp; shadow check</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setDiscoverOpen(true)}
          className="text-left flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center shrink-0">
            <ShieldCheck size={19} className="text-emerald-300" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white truncate">Mutual Safety Veto</div>
            <div className="text-[11.5px] text-slate-400 truncate">Both models gate safe zones</div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenThresholds}
          className="text-left flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center shrink-0">
            <Sliders size={19} className="text-sky-300" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white truncate">Vehicle Thresholds</div>
            <div className="text-[11.5px] text-slate-400 truncate">Lander, rover &amp; AI advisor</div>
          </div>
        </button>
      </div>

      {/* Discover How: Interactive Dual-AI Architecture Modal */}
      {discoverOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDiscoverOpen(false)}
        >
          <div
            className="liquid-glass bg-[#060c18]/92 rounded-2xl w-full max-w-2xl p-6 flex flex-col gap-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-sky-300">
                  Dual-AI Architecture // MoonSafe
                </p>
                <h2 className="text-xl font-medium text-white mt-1">
                  How CV Detection + Gemini Consensus Work Together
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDiscoverOpen(false)}
                className="liquid-glass p-2 rounded-full text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sky-300 font-mono text-[11px]">
                  <Cpu size={14} />
                  <span>01 · YOLOv8n + WBF</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  Tiled lunar boulder detector scans LRO NAC imagery and converts pixel boxes into
                  meter-scale hazard footprints and RiskGrid cells.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sky-300 font-mono text-[11px]">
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
                  <span>03 · Mutual Veto</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  Fuses weighted ML + Gemini scores while giving both models hard veto power so
                  neither craters nor boulder fields slip through.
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
                  className="liquid-glass text-white px-4 py-2 rounded-full text-xs font-medium hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Upload Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscoverOpen(false);
                    onOpenGemini();
                  }}
                  className="bg-white text-black px-4 py-2 rounded-full text-xs font-medium hover:bg-white/90 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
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
