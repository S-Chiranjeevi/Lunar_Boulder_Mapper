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
      <header className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-4 sm:px-8 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 sm:py-5">
        {/* Logo (Left) */}
        <div className="flex items-center gap-2.5 text-white font-semibold text-xl lg:text-base tracking-tight min-w-0">
          <InfinityIcon strokeWidth={1.7} className="w-9 h-9 lg:w-[22px] lg:h-[22px] text-slate-200 shrink-0" />
          <span className="truncate">MoonSafe</span>
          <span className="hidden lg:inline font-mono text-[10px] tracking-widest text-slate-400 pl-1 shrink-0">
            // LRO NAC
          </span>
        </div>

        {/* Center Liquid Glass Nav Pill */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 relative"
        >
          <div className="liquid-glass flex items-center gap-1 rounded-xl px-2 py-2">
            <button
              type="button"
              onClick={() => {
                setScreeningOpen(false);
                setDiscoverOpen(false);
              }}
              className={`flex items-center gap-0.5 px-3 py-1.5 rounded-md text-sm transition-colors cursor-pointer ${
                !discoverOpen && !screeningOpen
                  ? 'bg-white/15 text-white'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <span>Home</span>
            </button>

            <button
              type="button"
              onClick={() => setScreeningOpen((v) => !v)}
              className={`flex items-center gap-0.5 px-3 py-1.5 rounded-md text-sm transition-colors cursor-pointer ${
                screeningOpen ? 'bg-white/15 text-white' : 'text-white/70 hover:text-white'
              }`}
            >
              <span>Screening</span>
              <ChevronDown
                size={13}
                className={`mt-px transition-transform ${screeningOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setScreeningOpen(false);
                onOpenOrbit();
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md text-sm text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              <span>3D Orbit</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScreeningOpen(false);
                onOpenMap();
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md text-sm text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              <span>Hazard Map</span>
            </button>
          </div>

          {/* Screening Dropdown Menu */}
          {screeningOpen && (
            <div className="absolute top-[54px] left-12 w-72 liquid-glass bg-[#060d1b]/90 rounded-2xl p-2 flex flex-col gap-1 shadow-2xl">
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
                  <Icon size={15} className="text-sky-300 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white">{label}</div>
                    <div className="text-[11px] text-slate-400">{hint}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </nav>

        {/* CTAs (Right) */}
        <div className="hidden lg:flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenApiModal}
            className="liquid-glass text-white text-sm font-medium px-4 py-2.5 rounded-full hover:bg-white/5 transition-colors cursor-pointer"
          >
            {apiConnected ? 'API • Live' : 'API Setup'}
          </button>
          <button
            type="button"
            onClick={onOpenInput}
            className="bg-white text-black text-sm font-medium px-4 py-2.5 rounded-full hover:bg-white/90 transition-colors cursor-pointer"
          >
            Upload &amp; Scan
          </button>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Toggle navigation menu"
          className="lg:hidden liquid-glass text-white p-3 rounded-xl cursor-pointer shrink-0"
        >
          {menuOpen ? <X className="w-8 h-8" /> : <Menu className="w-8 h-8" />}
        </button>
      </header>

      {/* Mobile Menu Drawer */}
      {menuOpen && (
        <div className="absolute top-[calc(4.75rem+env(safe-area-inset-top))] left-4 right-4 z-30 lg:hidden liquid-glass bg-[#060d1b]/95 rounded-2xl p-4 flex flex-col gap-1.5 max-h-[calc(100dvh-6.5rem)] overflow-y-auto shadow-2xl">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenInput();
            }}
            className="flex items-center justify-between w-full px-4 py-3.5 rounded-lg text-base text-white/90 hover:bg-white/10 cursor-pointer"
          >
            <span>Upload NAC Raster</span>
            <Upload className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenGemini();
            }}
            className="flex items-center justify-between w-full px-4 py-3.5 rounded-lg text-base text-white/90 hover:bg-white/10 cursor-pointer"
          >
            <span>Joint ML + Gemini Consensus</span>
            <Sparkles className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenOrbit();
            }}
            className="flex items-center justify-between w-full px-4 py-3.5 rounded-lg text-base text-white/90 hover:bg-white/10 cursor-pointer"
          >
            <span>3D Orbit</span>
            <Globe className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenMap();
            }}
            className="flex items-center justify-between w-full px-4 py-3.5 rounded-lg text-base text-white/90 hover:bg-white/10 cursor-pointer"
          >
            <span>Hazard Map</span>
            <Layers className="w-6 h-6" />
          </button>
          <div className="flex gap-2 mt-2 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenApiModal();
              }}
              className="flex-1 liquid-glass text-white text-sm font-medium px-4 py-2.5 rounded-full hover:bg-white/5 transition-colors cursor-pointer"
            >
              {apiConnected ? 'API • Live' : 'API Setup'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenInput();
              }}
              className="flex-1 bg-white text-black text-sm font-medium px-4 py-2.5 rounded-full hover:bg-white/90 transition-colors cursor-pointer"
            >
              Upload &amp; Scan
            </button>
          </div>
        </div>
      )}

      {/* Hero Content (Bottom-Left) */}
      <section className="absolute bottom-0 left-0 right-0 lg:right-auto z-20 px-5 sm:px-8 lg:px-12 pb-[calc(1.75rem+env(safe-area-inset-bottom))] lg:pb-12 max-w-2xl">
        <p className="font-mono text-[11px] tracking-[0.12em] lg:tracking-[0.2em] uppercase text-slate-300/90 lg:text-slate-400 mb-2 lg:mb-3 break-words">
          LRO Reconnaissance Orbiter // Joint ML + Gemini Vision
        </p>
        <h1 className="text-white text-3xl sm:text-4xl lg:text-[3.5rem] font-medium leading-[1.15] lg:leading-tight tracking-tight mb-3 lg:mb-4 break-words">
          Mapping Safe Lunar Touchdowns
        </h1>
        <p className="text-slate-200/90 lg:text-slate-300/75 text-sm leading-relaxed mb-5 lg:mb-7 max-w-md break-words">
          Automated boulder detection and terrain hazard screening from LRO Narrow Angle Camera
          imagery—combining YOLOv8 detections with Gemini Vision consensus for safer lunar landing
          zones.
        </p>
        <div className="grid grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 lg:gap-3">
          <button
            type="button"
            onClick={onOpenMap}
            className="col-span-2 lg:col-span-1 bg-white text-black text-base font-semibold px-6 lg:px-7 py-3.5 lg:py-3 rounded-full hover:bg-white/90 transition-colors cursor-pointer text-center"
          >
            Launch Hazard Mapper
          </button>
          {onOpenRover && (
            <button
              type="button"
              onClick={onOpenRover}
              className="liquid-glass text-sky-200 border border-sky-400/40 text-sm lg:text-base font-medium px-4 lg:px-7 py-3 rounded-full hover:bg-sky-500/15 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Compass className="w-6 h-6 text-sky-300 shrink-0" />
              <span className="truncate">Rover Guard</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDiscoverOpen(true)}
            className="liquid-glass text-white text-sm lg:text-base font-medium px-4 lg:px-7 py-3 rounded-full hover:bg-white/5 transition-colors cursor-pointer text-center"
          >
            Discover How
          </button>
        </div>
      </section>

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
