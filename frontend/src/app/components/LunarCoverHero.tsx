import { ArrowRight } from 'lucide-react';

interface LunarCoverHeroProps {
  onLaunchMapper: () => void;
  onTrySampleScene: () => void;
  onOpenDetectionMap: () => void;
  onOpenThresholds: () => void;
  onOpenMissionProfiles: () => void;
}

export function LunarCoverHero({
  onLaunchMapper,
  onTrySampleScene,
  onOpenDetectionMap,
  onOpenThresholds,
  onOpenMissionProfiles,
}: LunarCoverHeroProps) {
  const columns = [
    {
      eyebrow: 'ORBITER DETECTION',
      title: 'YOLOv8 + SAHI Slicing',
      onClick: onOpenDetectionMap,
    },
    {
      eyebrow: 'PHYSICAL SCALING',
      title: 'GSD Meter Calibration',
      onClick: onOpenThresholds,
    },
    {
      eyebrow: 'MISSION PROFILES',
      title: 'Vikram Lander & Rover',
      onClick: onOpenMissionProfiles,
    },
  ];

  return (
    <section
      aria-label="MoonSafe Lunar Cover"
      className="relative flex-1 min-h-[calc(100vh-58px)] w-full overflow-hidden bg-black flex flex-col justify-between"
    >
      {/* Full-Bleed Real Lunar Surface / Terminator Backdrop */}
      <img
        src="/demo/PIA13648_M139802338L.jpg"
        alt="LRO Narrow Angle Camera view of lunar crater ejecta and boulder trails"
        className="absolute inset-0 h-full w-full object-cover object-right contrast-110 brightness-95 select-none pointer-events-none"
      />

      {/* Editorial Left-Darkening Gradient Overlay */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.58) 48%, rgba(0,0,0,0.18) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-56 pointer-events-none bg-gradient-to-t from-black/95 via-black/60 to-transparent"
      />

      {/* Left-Aligned Editorial Hero Block */}
      <div className="relative z-10 w-full max-w-[1360px] mx-auto px-6 sm:px-10 lg:px-14 pt-16 sm:pt-24 lg:pt-28 pb-10 flex-1 flex flex-col justify-center">
        <div className="max-w-2xl">
          <div className="nasa-eyebrow mb-4">
            LRO RECONNAISSANCE ORBITER // NAC HAZARD SCREENING
          </div>

          <h1
            className="font-sans font-bold text-white"
            style={{
              fontSize: 'clamp(2.5rem, 5vw, 4.25rem)',
              lineHeight: 1.05,
              letterSpacing: '-0.03em',
            }}
          >
            Mapping Safe Lunar Touchdowns
          </h1>

          <p className="mt-5 text-[15px] sm:text-base leading-relaxed text-[#e2e8f0] max-w-xl font-normal">
            Automated boulder detection and terrain hazard screening from LRO Narrow Angle Camera
            imagery—converting pixel detections into meter-scale lander and rover risk maps.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={onLaunchMapper}
              className="inline-flex items-center justify-center rounded-[4px] bg-[#d83933] hover:bg-[#b92b27] px-5 py-3 text-sm font-semibold text-white transition cursor-pointer"
            >
              Launch Hazard Mapper
            </button>

            <button
              type="button"
              onClick={onTrySampleScene}
              className="inline-flex items-center gap-2 text-sm font-semibold text-white/90 hover:text-white border border-white/25 hover:border-white/55 rounded-[4px] px-4 py-3 bg-black/35 hover:bg-black/55 transition cursor-pointer"
            >
              <span>Try Sample NAC Scene</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom 3-Column Editorial Strip */}
      <div className="relative z-10 w-full max-w-[1360px] mx-auto px-6 sm:px-10 lg:px-14 pb-8 sm:pb-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
          {columns.map((col) => (
            <button
              key={col.eyebrow}
              type="button"
              onClick={col.onClick}
              className="group text-left pt-4 border-t border-white/20 hover:border-white/60 transition cursor-pointer"
            >
              <div className="nasa-eyebrow mb-2">{col.eyebrow}</div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-sans text-base sm:text-[17px] font-semibold tracking-[-0.02em] text-white group-hover:text-slate-100">
                  {col.title}
                </span>
                <span className="w-6 h-6 rounded-full bg-[#d83933] group-hover:bg-[#b92b27] flex items-center justify-center text-white transition shrink-0">
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
