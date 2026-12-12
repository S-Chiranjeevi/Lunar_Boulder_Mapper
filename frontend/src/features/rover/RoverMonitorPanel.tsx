import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Compass,
  Crosshair,
  Gauge,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface RoverMonitorPanelProps {
  autoStart?: boolean;
  onCriticalAlert?: (alert: RoverAlertEvent | null) => void;
}

export async function requestRoverGyroPermission(): Promise<'granted' | 'denied' | 'not_needed'> {
  if (typeof window === 'undefined') return 'not_needed';
  const OrientationCtor = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (OrientationCtor && typeof OrientationCtor.requestPermission === 'function') {
    try {
      return await OrientationCtor.requestPermission();
    } catch {
      return 'denied';
    }
  }
  return 'not_needed';
}

export interface RoverAlertEvent {
  id: string;
  timestamp: string;
  severity: 'caution' | 'critical';
  source: 'pothole' | 'tilt';
  message: string;
}

interface TelemetryState {
  pitchDeg: number;
  rollDeg: number;
  yawDeg: number;
  hasRealGyro: boolean;
}

interface PotholeDetectionResult {
  score: number; // 0..100
  areaPercent: number;
  sector: 'LEFT' | 'CENTER' | 'RIGHT' | 'NONE';
  boxes: Array<{ x: number; y: number; w: number; h: number; depthScore: number }>;
}

const ANALYSIS_W = 160;
const ANALYSIS_H = 120;

function normalizeAngle180(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a < -180) a += 360;
  return a;
}

/**
 * Analyze the lower forward-ground ROI (bottom 60% of the camera frame) for
 * deep dark depressions/potholes with high edge/rim contrast relative to local terrain.
 */
function analyzePotholeFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sensitivity: number, // 0..100 (default 60)
): PotholeDetectionResult {
  const { data } = ctx.getImageData(0, 0, w, h);
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const idx = i * 4;
    lum[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  // Ground ROI: bottom 60% of frame, excluding extreme 5% borders
  const yStart = Math.floor(h * 0.4);
  const yEnd = h - 2;
  const xStart = Math.floor(w * 0.05);
  const xEnd = Math.floor(w * 0.95);

  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = xStart; x < xEnd; x += 1) {
      const v = lum[y * w + x];
      sum += v;
      sumSq += v * v;
      count += 1;
    }
  }
  const mean = count > 0 ? sum / count : 128;
  const variance = count > 0 ? Math.max(0, sumSq / count - mean * mean) : 0;
  const std = Math.sqrt(variance);

  // Adaptive darkness threshold: sensitive to sudden dark pit relative to ground mean.
  // Higher sensitivity -> detects shallower/lighter holes; lower -> only very deep dark pits.
  const sensFactor = 0.55 + ((100 - sensitivity) / 100) * 0.9; // ~0.55..1.45
  const darkCutoff = Math.max(12, Math.min(mean * 0.62, mean - std * sensFactor));

  // Coarse grid (10x8 cells inside ROI) to cluster deep dark depressions + rim gradient
  const cols = 10;
  const rows = 6;
  const roiW = xEnd - xStart;
  const roiH = yEnd - yStart;
  const cellW = roiW / cols;
  const cellH = roiH / rows;

  const boxes: PotholeDetectionResult['boxes'] = [];
  let totalPitPixels = 0;
  let weightedX = 0;
  let maxCellScore = 0;

  for (let r = 0; r < rows; r += 1) {
    const cy0 = Math.floor(yStart + r * cellH);
    const cy1 = Math.floor(yStart + (r + 1) * cellH);
    for (let c = 0; c < cols; c += 1) {
      const cx0 = Math.floor(xStart + c * cellW);
      const cx1 = Math.floor(xStart + (c + 1) * cellW);

      let cellDark = 0;
      let cellPixels = 0;
      let cellLumSum = 0;
      let edgeEnergy = 0;

      for (let y = cy0; y < cy1; y += 1) {
        for (let x = cx0; x < cx1; x += 1) {
          const idx = y * w + x;
          const v = lum[idx];
          cellLumSum += v;
          cellPixels += 1;
          if (v < darkCutoff) {
            cellDark += 1;
          }
          if (x > 0 && y > 0) {
            const gx = Math.abs(v - lum[idx - 1]);
            const gy = Math.abs(v - lum[idx - w]);
            edgeEnergy += gx + gy;
          }
        }
      }

      if (cellPixels === 0) continue;
      const darkRatio = cellDark / cellPixels;
      const cellMean = cellLumSum / cellPixels;
      const avgEdge = edgeEnergy / cellPixels;
      const contrastDrop = mean > 1 ? Math.max(0, (mean - cellMean) / mean) : 0;

      // Require both significant dark depression AND clear drop vs surrounding surface
      if (darkRatio >= 0.35 && contrastDrop >= 0.32 && (cellMean < 75 || avgEdge > 10)) {
        const depthScore = Math.min(
          100,
          Math.round(darkRatio * 55 + contrastDrop * 45 + Math.min(20, avgEdge * 0.5)),
        );
        if (depthScore > maxCellScore) maxCellScore = depthScore;
        totalPitPixels += cellDark;
        weightedX += (c + 0.5) / cols * cellDark;
        boxes.push({
          x: cx0 / w,
          y: cy0 / h,
          w: (cx1 - cx0) / w,
          h: (cy1 - cy0) / h,
          depthScore,
        });
      }
    }
  }

  const areaPercent = count > 0 ? (totalPitPixels / count) * 100 : 0;
  let sector: PotholeDetectionResult['sector'] = 'NONE';
  if (totalPitPixels > 0) {
    const avgNormX = weightedX / totalPitPixels;
    sector = avgNormX < 0.36 ? 'LEFT' : avgNormX > 0.64 ? 'RIGHT' : 'CENTER';
  }

  // Combine peak cell depth + total area into a single 0..100 pothole risk score
  const score =
    boxes.length === 0
      ? 0
      : Math.min(100, Math.round(maxCellScore * 0.72 + Math.min(100, areaPercent * 3.5) * 0.28));

  return {
    score,
    areaPercent,
    sector,
    boxes,
  };
}

export function RoverMonitorPanel({
  autoStart = true,
  onCriticalAlert,
}: RoverMonitorPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const autoStartedRef = useRef(false);
  const lastBeepAtRef = useRef<number>(0);
  const lastAlertLogAtRef = useRef<number>(0);

  const [monitoring, setMonitoring] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gyroError, setGyroError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Thresholds
  const [tiltLimitDeg, setTiltLimitDeg] = useState(30);
  const [potholeAlertThreshold, setPotholeAlertThreshold] = useState(62);
  const [depthSensitivity, setDepthSensitivity] = useState(60);

  // Live sensor values
  const [rawTelemetry, setRawTelemetry] = useState<TelemetryState>({
    pitchDeg: 0,
    rollDeg: 0,
    yawDeg: 0,
    hasRealGyro: false,
  });
  const [zeroOffset, setZeroOffset] = useState<{ pitch: number; roll: number }>({
    pitch: 0,
    roll: 0,
  });
  const [simMode, setSimMode] = useState(false);
  const [simPitch, setSimPitch] = useState(0);
  const [simRoll, setSimRoll] = useState(0);

  const [potholeResult, setPotholeResult] = useState<PotholeDetectionResult>({
    score: 0,
    areaPercent: 0,
    sector: 'NONE',
    boxes: [],
  });

  const [alertHistory, setAlertHistory] = useState<RoverAlertEvent[]>([]);

  const effectivePitch = useMemo(() => {
    const base = simMode ? simPitch : rawTelemetry.pitchDeg - zeroOffset.pitch;
    return normalizeAngle180(base);
  }, [simMode, simPitch, rawTelemetry.pitchDeg, zeroOffset.pitch]);

  const effectiveRoll = useMemo(() => {
    const base = simMode ? simRoll : rawTelemetry.rollDeg - zeroOffset.roll;
    return normalizeAngle180(base);
  }, [simMode, simRoll, rawTelemetry.rollDeg, zeroOffset.roll]);

  const totalTiltDeg = useMemo(
    () => Math.hypot(effectivePitch, effectiveRoll),
    [effectivePitch, effectiveRoll],
  );

  const isUpsideDown = Math.abs(effectivePitch) > 95 || Math.abs(effectiveRoll) > 95;
  const tiltCritical = isUpsideDown || totalTiltDeg >= tiltLimitDeg;
  const tiltCaution = !tiltCritical && totalTiltDeg >= tiltLimitDeg * 0.72;

  const potholeCritical = monitoring && potholeResult.score >= potholeAlertThreshold;
  const potholeCaution =
    monitoring && !potholeCritical && potholeResult.score >= potholeAlertThreshold * 0.68;

  const overallStatus: 'SAFE' | 'CAUTION' | 'CRITICAL' =
    tiltCritical || potholeCritical
      ? 'CRITICAL'
      : tiltCaution || potholeCaution
        ? 'CAUTION'
        : 'SAFE';

  const activeAlertMessage = useMemo(() => {
    if (isUpsideDown) {
      return `ROLLOVER / INVERTED: Rover inverted (${effectivePitch.toFixed(0)}° pitch / ${effectiveRoll.toFixed(0)}° roll)!`;
    }
    if (tiltCritical && potholeCritical) {
      return `DUAL HAZARD: Steep tilt ${totalTiltDeg.toFixed(1)}° (limit ${tiltLimitDeg}°) + deep pothole ${potholeResult.sector}!`;
    }
    if (tiltCritical) {
      return `TILT LIMIT EXCEEDED: ${totalTiltDeg.toFixed(1)}° exceeds ${tiltLimitDeg}° safety threshold — abort climb!`;
    }
    if (potholeCritical) {
      return `DEEP POTHOLE / PIT AHEAD (${potholeResult.sector}): Depth score ${potholeResult.score}% — stop or steer around!`;
    }
    if (tiltCaution) {
      return `STEEP INCLINE CAUTION: ${totalTiltDeg.toFixed(1)}° approaching ${tiltLimitDeg}° limit.`;
    }
    if (potholeCaution) {
      return `SURFACE DEPRESSION CAUTION (${potholeResult.sector}): Score ${potholeResult.score}%.`;
    }
    return null;
  }, [
    isUpsideDown,
    effectivePitch,
    effectiveRoll,
    tiltCritical,
    potholeCritical,
    totalTiltDeg,
    tiltLimitDeg,
    potholeResult.sector,
    potholeResult.score,
    tiltCaution,
    potholeCaution,
  ]);

  const playHazardAlarm = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return;
    const now = Date.now();
    if (now - lastBeepAtRef.current < 1400) return;
    lastBeepAtRef.current = now;

    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtor();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const playTone = (startOffset: number, freq: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
        gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + startOffset);
        osc.stop(ctx.currentTime + startOffset + duration);
      };

      playTone(0, 880, 0.14);
      playTone(0.18, 660, 0.18);
    } catch {
      // Ignore audio errors if blocked by browser autoplay policy.
    }

    if ('vibrate' in navigator) {
      try {
        navigator.vibrate([180, 90, 180]);
      } catch {
        // Ignore on unsupported devices.
      }
    }
  }, [soundEnabled]);

  // Trigger audio, vibration, incident log, and parent banner when critical hazard hits
  useEffect(() => {
    if (overallStatus !== 'CRITICAL' || !activeAlertMessage) {
      onCriticalAlert?.(null);
      return;
    }

    if (monitoring) {
      playHazardAlarm();
    }

    const now = Date.now();
    const source: RoverAlertEvent['source'] = tiltCritical ? 'tilt' : 'pothole';
    const event: RoverAlertEvent = {
      id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleTimeString(),
      severity: 'critical',
      source,
      message: activeAlertMessage,
    };
    onCriticalAlert?.(event);

    if (now - lastAlertLogAtRef.current >= 2200) {
      lastAlertLogAtRef.current = now;
      setAlertHistory((prev) => [event, ...prev].slice(0, 25));
    }
  }, [overallStatus, activeAlertMessage, monitoring, tiltCritical, playHazardAlarm, onCriticalAlert]);

  const stopSensors = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setMonitoring(false);
  }, []);

  const startSensors = useCallback(async () => {
    setCameraError(null);
    setGyroError(null);

    // Unlock WebAudio on user gesture so alarms work immediately when hazard hits
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor && !audioCtxRef.current) {
        audioCtxRef.current = new AudioCtor();
      }
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
    } catch {
      // Non-fatal
    }

    // Request iOS 13+ DeviceOrientation permission inside user click gesture
    const OrientationCtor = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (OrientationCtor && typeof OrientationCtor.requestPermission === 'function') {
      try {
        const perm = await OrientationCtor.requestPermission();
        if (perm !== 'granted') {
          setGyroError('Gyroscope permission denied. Enable Motion & Orientation access or use Sim Mode.');
        }
      } catch {
        setGyroError('Could not request iOS gyroscope permission. Use Sim Mode on desktop.');
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera requires HTTPS or localhost. Gyroscope / Sim monitoring remains active.');
      setMonitoring(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setMonitoring(true);
    } catch (err) {
      setCameraError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access to enable live pothole detection.'
          : 'No camera stream available. Gyroscope / Sim monitoring remains active.',
      );
      setMonitoring(true);
    }
  }, [facingMode]);

  // Attach DeviceOrientation + DeviceMotion listeners while monitoring (or always listen passively when active)
  useEffect(() => {
    if (!monitoring) return;

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null && event.gamma === null) return;
      setRawTelemetry({
        pitchDeg: event.beta ?? 0,
        rollDeg: event.gamma ?? 0,
        yawDeg: event.alpha ?? 0,
        hasRealGyro: true,
      });
    };

    // Accelerometer fallback if DeviceOrientation returns nulls on some devices
    const handleMotion = (event: DeviceMotionEvent) => {
      const g = event.accelerationIncludingGravity;
      if (!g || g.x === null || g.y === null || g.z === null) return;
      setRawTelemetry((prev) => {
        if (prev.hasRealGyro) return prev;
        const pitch = (Math.atan2(g.y ?? 0, Math.hypot(g.x ?? 0, g.z ?? 9.8)) * 180) / Math.PI;
        const roll = (Math.atan2(g.x ?? 0, g.z ?? 9.8) * 180) / Math.PI;
        return {
          pitchDeg: pitch,
          rollDeg: roll,
          yawDeg: prev.yawDeg,
          hasRealGyro: true,
        };
      });
    };

    window.addEventListener('deviceorientation', handleOrientation);
    window.addEventListener('devicemotion', handleMotion);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [monitoring]);

  // Continuous camera CV loop (~6.5 fps)
  useEffect(() => {
    if (!monitoring) return;

    if (!analysisCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = ANALYSIS_W;
      c.height = ANALYSIS_H;
      analysisCanvasRef.current = c;
    }

    const interval = window.setInterval(() => {
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;
      const analysisCanvas = analysisCanvasRef.current;
      if (!video || !analysisCanvas || video.readyState < 2 || video.videoWidth === 0) return;

      const actx = analysisCanvas.getContext('2d', { willReadFrequently: true });
      if (!actx) return;
      actx.drawImage(video, 0, 0, ANALYSIS_W, ANALYSIS_H);
      const res = analyzePotholeFrame(actx, ANALYSIS_W, ANALYSIS_H, depthSensitivity);
      setPotholeResult(res);

      if (overlay) {
        if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
        }
        const octx = overlay.getContext('2d');
        if (octx) {
          octx.clearRect(0, 0, overlay.width, overlay.height);

          // Draw ground ROI guide line (bottom 60%)
          const roiY = overlay.height * 0.4;
          octx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
          octx.lineWidth = 1.5;
          octx.setLineDash([6, 6]);
          octx.beginPath();
          octx.moveTo(0, roiY);
          octx.lineTo(overlay.width, roiY);
          octx.stroke();
          octx.setLineDash([]);

          for (const box of res.boxes) {
            const isCrit = box.depthScore >= potholeAlertThreshold;
            octx.strokeStyle = isCrit ? '#ef4444' : '#f59e0b';
            octx.fillStyle = isCrit ? 'rgba(239, 68, 68, 0.28)' : 'rgba(245, 158, 11, 0.22)';
            octx.lineWidth = isCrit ? 3 : 2;
            const rx = box.x * overlay.width;
            const ry = box.y * overlay.height;
            const rw = box.w * overlay.width;
            const rh = box.h * overlay.height;
            octx.fillRect(rx, ry, rw, rh);
            octx.strokeRect(rx, ry, rw, rh);
          }
        }
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [monitoring, depthSensitivity, potholeAlertThreshold]);

  // Auto-start camera and gyroscope immediately on mount when autoStart is enabled
  useEffect(() => {
    if (!autoStart || autoStartedRef.current) return;
    autoStartedRef.current = true;
    void startSensors();
  }, [autoStart, startSensors]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSensors();
      onCriticalAlert?.(null);
    };
  }, [stopSensors, onCriticalAlert]);

  // Restart camera stream if facingMode is toggled while monitoring
  async function handleFlipCamera() {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (!monitoring) return;
    stopSensors();
    window.setTimeout(() => {
      void startSensors();
    }, 120);
  }

  function handleZeroGyro() {
    setZeroOffset({
      pitch: rawTelemetry.pitchDeg,
      roll: rawTelemetry.rollDeg,
    });
    setSimPitch(0);
    setSimRoll(0);
  }

  const statusColors =
    overallStatus === 'CRITICAL'
      ? 'border-rose-500 bg-rose-950/90 text-rose-100'
      : overallStatus === 'CAUTION'
        ? 'border-amber-400 bg-amber-950/85 text-amber-100'
        : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200';

  return (
    <div
      className={`h-full w-full overflow-y-auto bg-[#03060c] p-3 sm:p-5 transition-colors ${
        overallStatus === 'CRITICAL' ? 'ring-4 ring-inset ring-rose-500/80' : ''
      }`}
    >
      <div className="max-w-6xl mx-auto flex flex-col gap-4 pb-20 lg:pb-6">
        {/* Live Hazard Alert Banner */}
        <div
          role={overallStatus === 'CRITICAL' ? 'alert' : 'status'}
          className={`rounded-lg border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${statusColors} ${
            overallStatus === 'CRITICAL' ? 'animate-pulse shadow-lg shadow-rose-950/60' : ''
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {overallStatus === 'CRITICAL' ? (
              <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0" />
            ) : overallStatus === 'CAUTION' ? (
              <AlertTriangle className="w-6 h-6 text-amber-300 shrink-0" />
            ) : (
              <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="font-mono text-xs font-bold tracking-wider uppercase">
                ROVER GUARD · {overallStatus}
              </div>
              <div className="text-xs sm:text-sm font-medium mt-0.5">
                {activeAlertMessage ??
                  (monitoring
                    ? 'Forward terrain clear and tilt within safe operating envelope.'
                    : 'Press "Start Rover Sensors" to activate live camera pothole scan & gyroscope tilt guard.')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="ms-btn-secondary text-xs py-1.5 px-2.5"
              title="Toggle audible hazard alarm"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-sky-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{soundEnabled ? 'Alarm On' : 'Muted'}</span>
            </button>

            {monitoring ? (
              <button
                type="button"
                onClick={stopSensors}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Monitor</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startSensors()}
                className="ms-btn-primary text-xs py-1.5 px-4"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Rover Sensors</span>
              </button>
            )}
          </div>
        </div>

        {/* Main 2-column Rover Telemetry Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Live Forward Camera + Pothole CV Overlay */}
          <div className="lg:col-span-7 ms-panel p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Forward Terrain Camera (Deep Pit / Pothole Scan)
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleFlipCamera()}
                  className="ms-btn-secondary text-[11px] py-1 px-2.5"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{facingMode === 'environment' ? 'Rear Cam' : 'Front Cam'}</span>
                </button>
                <span
                  className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                    potholeCritical
                      ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                      : potholeCaution
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  PIT RISK: {potholeResult.score}%
                </span>
              </div>
            </div>

            <div className="relative aspect-[4/3] w-full rounded border border-slate-800 bg-black overflow-hidden flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="h-full w-full object-cover"
              />
              <canvas
                ref={overlayCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />

              {!monitoring && (
                <div className="absolute inset-0 bg-[#050b16]/90 flex flex-col items-center justify-center gap-2 text-center p-5">
                  <Crosshair className="w-8 h-8 text-sky-400/70" />
                  <p className="text-xs text-slate-300 max-w-sm">
                    Camera feed is idle. Point your phone toward the ground ahead and start Rover
                    Sensors to continuously scan for deep potholes, pits, and drop-offs.
                  </p>
                </div>
              )}

              {cameraError && (
                <div className="absolute bottom-3 left-3 right-3 rounded border border-amber-400/40 bg-amber-950/90 px-3 py-2 text-[11px] text-amber-200">
                  {cameraError}
                </div>
              )}

              {monitoring && !cameraError && (
                <div className="pointer-events-none absolute top-2.5 left-2.5 rounded bg-black/75 border border-slate-700 px-2 py-1 font-mono text-[10px] text-sky-300">
                  SCANNING FORWARD ROI · {potholeResult.boxes.length} ZONES · SECTOR{' '}
                  {potholeResult.sector}
                </div>
              )}
            </div>

            {/* Camera Threshold Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] font-mono text-slate-300">
              <label className="ms-well p-2.5 flex flex-col gap-1.5">
                <div className="flex justify-between">
                  <span>POTHOLE ALERT LIMIT</span>
                  <span className="text-sky-300">{potholeAlertThreshold}%</span>
                </div>
                <input
                  type="range"
                  min={35}
                  max={90}
                  step={1}
                  value={potholeAlertThreshold}
                  onChange={(e) => setPotholeAlertThreshold(Number(e.target.value))}
                  className="accent-sky-400 cursor-pointer"
                />
              </label>

              <label className="ms-well p-2.5 flex flex-col gap-1.5">
                <div className="flex justify-between">
                  <span>DARK PIT SENSITIVITY</span>
                  <span className="text-sky-300">{depthSensitivity}%</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={95}
                  step={1}
                  value={depthSensitivity}
                  onChange={(e) => setDepthSensitivity(Number(e.target.value))}
                  className="accent-sky-400 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Right: Gyroscope Attitude & Rollover Guard */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="ms-panel p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Compass className="w-4 h-4 text-sky-400" />
                  <h2 className="text-sm font-semibold text-slate-100">
                    Gyroscope &amp; Inclination Guard
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleZeroGyro}
                    className="ms-btn-secondary text-[11px] py-1 px-2"
                    title="Set current phone angle as 0° flat reference"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Zero Flat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimMode((prev) => !prev)}
                    className={`text-[11px] font-mono px-2 py-1 rounded border cursor-pointer ${
                      simMode
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'border-slate-700 text-slate-400 hover:text-white'
                    }`}
                    title="Simulate tilt angles for desktop testing"
                  >
                    {simMode ? 'Sim: ON' : 'Sim'}
                  </button>
                </div>
              </div>

              {gyroError && (
                <div className="rounded border border-amber-400/40 bg-amber-950/80 px-3 py-2 text-[11px] text-amber-200">
                  {gyroError}
                </div>
              )}

              {/* Artificial Horizon Gauge */}
              <div className="flex items-center justify-center py-2">
                <div className="relative w-44 h-44 rounded-full border-2 border-slate-700 bg-[#050b16] overflow-hidden shadow-inner">
                  {/* Rotating horizon plane */}
                  <div
                    className="absolute inset-[-40%] transition-transform duration-100"
                    style={{
                      transform: `rotate(${-effectiveRoll}deg) translateY(${Math.max(-45, Math.min(45, effectivePitch * 0.9))}px)`,
                    }}
                  >
                    <div className="h-1/2 w-full bg-sky-950/60 border-b-2 border-sky-400/80" />
                    <div className="h-1/2 w-full bg-[#1a1510]/85" />
                  </div>
                  {/* Fixed rover reticle */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div
                      className={`w-24 h-0.5 ${
                        tiltCritical
                          ? 'bg-rose-400'
                          : tiltCaution
                            ? 'bg-amber-300'
                            : 'bg-emerald-400'
                      }`}
                    />
                  </div>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-3 h-3 rounded-full border-2 border-white/90 bg-transparent" />
                  </div>
                  <div className="pointer-events-none absolute bottom-2 inset-x-0 text-center font-mono text-[11px] font-bold text-white drop-shadow">
                    TILT {totalTiltDeg.toFixed(1)}°
                  </div>
                </div>
              </div>

              {/* Numeric Pitch / Roll / Yaw Readouts */}
              <div className="grid grid-cols-3 gap-2 font-mono text-center">
                <div className="ms-well p-2">
                  <div className="text-[10px] text-slate-400">PITCH</div>
                  <div className="text-sm font-bold text-slate-100 tabular-nums mt-0.5">
                    {effectivePitch.toFixed(1)}°
                  </div>
                </div>
                <div className="ms-well p-2">
                  <div className="text-[10px] text-slate-400">ROLL</div>
                  <div className="text-sm font-bold text-slate-100 tabular-nums mt-0.5">
                    {effectiveRoll.toFixed(1)}°
                  </div>
                </div>
                <div className="ms-well p-2">
                  <div className="text-[10px] text-slate-400">LIMIT</div>
                  <div
                    className={`text-sm font-bold tabular-nums mt-0.5 ${
                      tiltCritical ? 'text-rose-400' : 'text-emerald-300'
                    }`}
                  >
                    {tiltLimitDeg}°
                  </div>
                </div>
              </div>

              {/* Tilt Threshold Slider */}
              <label className="ms-well p-2.5 flex flex-col gap-1.5 text-[11px] font-mono text-slate-300">
                <div className="flex justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <Gauge className="w-3.5 h-3.5 text-sky-400" />
                    <span>MAX SAFE INCLINE THRESHOLD</span>
                  </span>
                  <span className="text-sky-300">{tiltLimitDeg}°</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  step={1}
                  value={tiltLimitDeg}
                  onChange={(e) => setTiltLimitDeg(Number(e.target.value))}
                  className="accent-sky-400 cursor-pointer"
                />
              </label>

              {/* Desktop / Sim Tilt Sliders */}
              {simMode && (
                <div className="ms-well p-2.5 flex flex-col gap-2 text-[11px] font-mono text-sky-200 border border-sky-500/30">
                  <div className="text-[10px] text-sky-400">DESKTOP TILT SIMULATOR</div>
                  <label className="flex items-center justify-between gap-2">
                    <span>Pitch ({simPitch}°)</span>
                    <input
                      type="range"
                      min={-110}
                      max={110}
                      value={simPitch}
                      onChange={(e) => setSimPitch(Number(e.target.value))}
                      className="w-36 accent-sky-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span>Roll ({simRoll}°)</span>
                    <input
                      type="range"
                      min={-110}
                      max={110}
                      value={simRoll}
                      onChange={(e) => setSimRoll(Number(e.target.value))}
                      className="w-36 accent-sky-400"
                    />
                  </label>
                </div>
              )}

              <div className="text-[10.5px] font-mono text-slate-500 flex items-center justify-between">
                <span>
                  Sensor source:{' '}
                  {simMode
                    ? 'Desktop Simulator'
                    : rawTelemetry.hasRealGyro
                      ? 'Live Device Gyroscope'
                      : 'Waiting for motion events'}
                </span>
                <span>Heading {rawTelemetry.yawDeg.toFixed(0)}°</span>
              </div>
            </div>

            {/* Incident Alert Log */}
            <div className="ms-panel p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold text-slate-200">
                  HAZARD ALERT LOG ({alertHistory.length})
                </span>
                {alertHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAlertHistory([])}
                    className="text-[10px] font-mono text-slate-400 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              {alertHistory.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No critical alerts recorded yet. Alerts appear here automatically whenever tilt
                  or pothole limits are crossed.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto pr-1">
                  {alertHistory.map((item) => (
                    <div
                      key={item.id}
                      className="rounded border border-rose-500/35 bg-rose-950/35 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] text-rose-300">
                        <span>{item.source.toUpperCase()} ALERT</span>
                        <span>{item.timestamp}</span>
                      </div>
                      <div className="text-rose-100 mt-0.5">{item.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
