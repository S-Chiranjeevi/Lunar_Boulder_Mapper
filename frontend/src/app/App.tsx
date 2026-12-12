import { PwaInstallPrompt } from './components/PwaInstallPrompt';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  Crosshair,
  Download,
  Eye,
  Globe,
  Grid3x3,
  Map as MapIcon,
  MapPin,
  Mountain,
  Route,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ApiError,
  cancelJob,
  getApiBaseUrl,
  getImagePreviewUrl,
  getJobResults,
  getJobStatus,
  listImages,
  listJobs,
  startProcessingJob,
  uploadImage,
} from './api/client';
import { ApiConfigModal } from './components/ApiConfigModal';
import { CameraCaptureModal } from './components/CameraCaptureModal';
import { CoverHeroPage } from './components/CoverHeroPage';
import { TacticalDrawer, type HudTab, type InspectorSubTab } from './components/TacticalDrawer';
import {
  fetchGeminiStatus,
  LeafletMapCanvas,
  OrbitalMoonCanvas,
  recommendLandingZones,
  requestLandingAdvice,
  resolveViewerFrame,
  updateJobThresholds,
  type OrbitalPin,
  type RecommendedLandingZone,
} from '../features/map';
import type {
  DetectionWithGeo,
  FootprintProbe,
  ImageAdjustments,
  LandingAdvisoryPayload,
  MapLayerState,
  SelectedMapFeature,
  ThresholdRecalcPayload,
} from '../features/map/types';
import type {
  GeminiStatus,
  ImageMetadata,
  JobResultsResponse,
  JobStatusResponse,
  LandingAdvice,
  LandingCandidate,
  RiskClass,
  RiskGrid,
  ThresholdProfile,
} from './types/contracts';

const TerrainContext3D = lazy(() =>
  import('../features/map/TerrainContext3D').then((m) => ({ default: m.TerrainContext3D })),
);
const RoverMonitorPanel = lazy(() =>
  import('../features/rover/RoverMonitorPanel').then((m) => ({ default: m.RoverMonitorPanel })),
);

type ViewMode = '3d_orbit' | '3d_surface' | '2d_map' | 'rover_monitor';

interface StoredManifestTemplate {
  gsd_x_m_per_px: number | null;
  gsd_y_m_per_px: number | null;
  coverage: 'valid' | 'partial' | 'missing';
  coordinate_frame: 'image_px' | 'lunar_local_m';
  image_to_lunar: ImageMetadata['image_to_lunar'];
  sourceName: string;
}

const MANIFEST_STORAGE_KEY = 'moonsafe.stored_manifest_v1';

const DEFAULT_STORED_MANIFEST: StoredManifestTemplate = {
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
  sourceName: 'Auto-manifest (0.50 m/px · valid)',
};

function loadStoredManifest(): StoredManifestTemplate {
  try {
    const raw = window.localStorage.getItem(MANIFEST_STORAGE_KEY);
    if (!raw) return DEFAULT_STORED_MANIFEST;
    const parsed = JSON.parse(raw) as Partial<StoredManifestTemplate>;
    return {
      gsd_x_m_per_px:
        typeof parsed.gsd_x_m_per_px === 'number' && parsed.gsd_x_m_per_px > 0
          ? parsed.gsd_x_m_per_px
          : 0.5,
      gsd_y_m_per_px:
        typeof parsed.gsd_y_m_per_px === 'number' && parsed.gsd_y_m_per_px > 0
          ? parsed.gsd_y_m_per_px
          : 0.5,
      coverage:
        parsed.coverage === 'valid' || parsed.coverage === 'partial' || parsed.coverage === 'missing'
          ? parsed.coverage
          : 'valid',
      coordinate_frame:
        parsed.coordinate_frame === 'lunar_local_m' ? 'lunar_local_m' : 'image_px',
      image_to_lunar: parsed.image_to_lunar ?? null,
      sourceName: parsed.sourceName || 'Saved manifest template',
    };
  } catch {
    return DEFAULT_STORED_MANIFEST;
  }
}

interface PresetRegion {
  id: string;
  name: string;
  product: string;
  coordsLabel: string;
  tag: string;
  latDeg: number;
  lonDeg: number;
  description: string;
}

const ORBITAL_SAMPLE_REGIONS: PresetRegion[] = [
  {
    id: 'mare_tranquillitatis',
    name: 'Mare Tranquillitatis',
    product: 'M183717830LC',
    coordsLabel: '1.5°N / 23.5°E · 0.50 m/px NAC',
    tag: 'BASALT MARE',
    latDeg: 1.5,
    lonDeg: 23.5,
    description:
      'Basaltic mare plain sample raster with small impact craters and scattered ejecta blocks. Ready for YOLO boulder + Gemini terrain screening.',
  },
  {
    id: 'south_pole_rim',
    name: 'South Pole Crater Rim',
    product: 'M139481022RC',
    coordsLabel: '88.7°S / 124.2°E · 0.50 m/px NAC',
    tag: 'HIGHLAND RIM',
    latDeg: -68.0,
    lonDeg: 35.0,
    description:
      'Low sun-angle polar highland ridge with long crater shadows and steep slope hazards requiring Gemini macro-relief vetting.',
  },
  {
    id: 'tycho_ejecta',
    name: 'Tycho Ejecta Blanket',
    product: 'M104672891LE',
    coordsLabel: '43.3°S / 11.2°W · 0.50 m/px NAC',
    tag: 'EJECTA FIELD',
    latDeg: -43.3,
    lonDeg: -11.2,
    description:
      'Dense secondary crater and angular boulder field from recent impact ejecta. Tests both YOLO rock density and pad clearance.',
  },
];

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  contrast: 100,
  brightness: 100,
  invert: false,
};

function downloadJson(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function shouldStartInRoverMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'rover' || window.location.hash === '#rover';
}

function requestGyroFromUserGesture(): void {
  if (typeof window === 'undefined') return;
  const OrientationCtor = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (OrientationCtor && typeof OrientationCtor.requestPermission === 'function') {
    void OrientationCtor.requestPermission().catch(() => undefined);
  }
}

export function App() {
  const [showCover, setShowCover] = useState(() => !shouldStartInRoverMode());
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    shouldStartInRoverMode() ? 'rover_monitor' : '3d_orbit',
  );
  const [hudTab, setHudTab] = useState<HudTab>('overview');
  const [inspectorSubTab, setInspectorSubTab] = useState<InspectorSubTab>('landing');
  const [railVisible, setRailVisible] = useState(true);
  const [navGuideOpen, setNavGuideOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [apiConnected, setApiConnected] = useState<boolean | null>(null);
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus | null>(null);
  const [images, setImages] = useState<ImageMetadata[]>([]);
  const [jobs, setJobs] = useState<JobStatusResponse[]>([]);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [activeRegionId, setActiveRegionId] = useState<string>(ORBITAL_SAMPLE_REGIONS[0].id);
  const [selectedProfile, setSelectedProfile] = useState<ThresholdProfile>('lander');

  const [activeJob, setActiveJob] = useState<JobStatusResponse | null>(null);
  const [results, setResults] = useState<JobResultsResponse | null>(null);
  const [overrideGrid, setOverrideGrid] = useState<RiskGrid | null>(null);
  const [landingAdviceOverride, setLandingAdviceOverride] = useState<LandingAdvice | null>(null);
  const [isStartingJob, setIsStartingJob] = useState(false);
  const [scanElapsedSec, setScanElapsedSec] = useState(0);
  const [jobError, setJobError] = useState<string | null>(null);

  // Input / Upload form state
  const [storedManifest, setStoredManifest] = useState<StoredManifestTemplate>(() =>
    loadStoredManifest(),
  );
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingManifest, setPendingManifest] = useState<File | null>(null);
  const [showGsdOverride, setShowGsdOverride] = useState(false);
  const [gsdInput, setGsdInput] = useState(() =>
    storedManifest.gsd_x_m_per_px ? String(storedManifest.gsd_x_m_per_px) : '0.50',
  );
  const [coverageInput, setCoverageInput] = useState<'valid' | 'partial' | 'missing'>(
    () => storedManifest.coverage,
  );
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [localPreviewUrls, setLocalPreviewUrls] = useState<Record<string, string>>({});

  // Map / Inspector state
  const [selectedFeature, setSelectedFeature] = useState<SelectedMapFeature>(null);
  const [hoveredDetectionId, setHoveredDetectionId] = useState<string | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [footprintProbe, setFootprintProbe] = useState<FootprintProbe | null>(null);
  const [isUpdatingThresholds, setIsUpdatingThresholds] = useState(false);
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [thresholdSuccess, setThresholdSuccess] = useState(false);
  const [isRunningLandingAi, setIsRunningLandingAi] = useState(false);
  const [landingAiError, setLandingAiError] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [splitCompare, setSplitCompare] = useState(false);
  const [traverseMode, setTraverseMode] = useState(false);
  const [verdictDismissed, setVerdictDismissed] = useState(true);
  const [verdictNonce, setVerdictNonce] = useState(0);
  const [focusedLandingZone, setFocusedLandingZone] = useState<{
    id: string;
    nonce: number;
  } | null>(null);

  const [layers, setLayers] = useState<MapLayerState>({
    showImage: true,
    imageOpacity: 1,
    showDetections: true,
    minDetectionConfidence: 0.25,
    showRiskGrid: true,
    riskOpacity: 0.35,
    showGraticule: false,
    showLandingZones: true,
    visibleRiskClasses: {
      safe: true,
      caution: true,
      unsafe: true,
      uncertain: true,
    },
  });

  const pollTimerRef = useRef<number | null>(null);
  const pollFailureCountRef = useRef(0);

  const fetchResults = useCallback(async (jobId: string, showVerdict = false) => {
    try {
      const payload = await getJobResults(jobId);
      setResults(payload);
      setOverrideGrid(null);
      setLandingAdviceOverride(null);
      if (payload.landing_advice?.joint_winner_id) {
        setSelectedCandidateId(payload.landing_advice.joint_winner_id);
      }
      if (showVerdict) {
        setVerdictDismissed(false);
        setVerdictNonce((n) => n + 1);
      }
    } catch (err) {
      setJobError(err instanceof ApiError ? err.message : 'Failed to load job results.');
    }
  }, []);

  const syncJobForImage = useCallback(
    (imageId: string | null, allJobs: JobStatusResponse[]) => {
      if (!imageId) {
        setActiveJob(null);
        setResults(null);
        return;
      }
      const matching = allJobs
        .filter((j) => j.image_id === imageId)
        .sort((a, b) => Date.parse(b.created_at ?? '0') - Date.parse(a.created_at ?? '0'));
      const latest = matching[0] ?? null;
      setActiveJob(latest);
      setResults(null);
      setOverrideGrid(null);
      setLandingAdviceOverride(null);
      setSelectedFeature(null);
      if (latest?.status === 'completed') {
        void fetchResults(latest.job_id);
      }
    },
    [fetchResults],
  );

  const refreshWorkspace = useCallback(async () => {
    try {
      const [loadedImages, loadedJobs, loadedGemini] = await Promise.all([
        listImages(),
        listJobs().catch(() => [] as JobStatusResponse[]),
        fetchGeminiStatus(getApiBaseUrl()).catch(() => null),
      ]);
      setApiConnected(true);
      setImages(loadedImages);
      setJobs(loadedJobs);
      setGeminiStatus(loadedGemini);
      setSelectedImageId((prev) => {
        const validPrev = prev && loadedImages.some((i) => i.image_id === prev) ? prev : null;
        const chosen = validPrev ?? loadedImages[0]?.image_id ?? null;
        syncJobForImage(chosen, loadedJobs);
        return chosen;
      });
    } catch {
      setApiConnected(false);
    }
  }, [syncJobForImage]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const pollJobOnce = useCallback(
    async (jobId: string) => {
      try {
        const status = await getJobStatus(jobId);
        pollFailureCountRef.current = 0;
        setActiveJob(status);
        setJobs((prev) => [status, ...prev.filter((j) => j.job_id !== status.job_id)]);
        if (status.status === 'completed') {
          void fetchResults(jobId, true);
          return false;
        }
        if (status.status === 'failed') {
          setJobError(status.error ?? 'Screening job failed.');
          return false;
        }
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setActiveJob(null);
          setJobError('Scan job disappeared (backend may have restarted on Render). Click RUN SCREEN to retry.');
          return false;
        }
        pollFailureCountRef.current += 1;
        if (pollFailureCountRef.current >= 3) {
          setActiveJob(null);
          setJobError(
            err instanceof ApiError
              ? `${err.message} (polling stopped)`
              : 'Lost connection while polling scan status. Click RUN SCREEN to retry.',
          );
          return false;
        }
        return true;
      }
    },
    [fetchResults],
  );

  useEffect(() => {
    if (!activeJob || activeJob.status === 'completed' || activeJob.status === 'failed') return;
    let cancelled = false;
    pollFailureCountRef.current = 0;
    const schedule = () => {
      pollTimerRef.current = window.setTimeout(async () => {
        if (cancelled) return;
        const more = await pollJobOnce(activeJob.job_id);
        if (!cancelled && more) schedule();
      }, 1200);
    };
    schedule();
    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    };
  }, [activeJob?.job_id, activeJob?.status, pollJobOnce]);

  const selectedImage = images.find((i) => i.image_id === selectedImageId) ?? null;
  const activeRegion =
    ORBITAL_SAMPLE_REGIONS.find((r) => r.id === activeRegionId) ?? ORBITAL_SAMPLE_REGIONS[0];
  const activeGrid = overrideGrid ?? results?.risk_grid ?? null;
  const activeAdvice = landingAdviceOverride ?? results?.landing_advice ?? null;
  const detections = (results?.detections ?? []) as DetectionWithGeo[];

  const filteredDetections = useMemo(
    () => detections.filter((d) => d.confidence >= layers.minDetectionConfidence),
    [detections, layers.minDetectionConfidence],
  );

  const safeTerrainPct = useMemo(() => {
    if (!activeGrid || activeGrid.cells.length === 0) return null;
    const safe = activeGrid.cells.filter((c) => c.class === 'safe').length;
    return (safe / activeGrid.cells.length) * 100;
  }, [activeGrid]);

  const landingVerdict = useMemo(() => {
    const cells = activeGrid?.cells ?? [];
    if (!activeGrid || cells.length === 0 || safeTerrainPct === null) {
      return null;
    }

    const totalCells = cells.length;
    const safeCells = cells.filter((c) => c.class === 'safe').length;
    const uncertainCells = cells.filter((c) => c.class === 'uncertain').length;
    const pctText = safeTerrainPct.toFixed(1);
    const profileLabel = (activeGrid.threshold_profile ?? selectedProfile).toUpperCase();

    if (uncertainCells === totalCells) {
      return {
        tone: 'purple' as const,
        title: 'UNVERIFIED TERRAIN — CANNOT CONFIRM LANDING SAFETY',
        subtitle: `${uncertainCells}/${totalCells} uncertain cells · ${filteredDetections.length} boulders · ${profileLabel} profile`,
      };
    }

    if (safeTerrainPct >= 50) {
      return {
        tone: 'emerald' as const,
        title: `SAFE TO LAND — ${pctText}% CLEAR TERRAIN`,
        subtitle: `${safeCells}/${totalCells} safe cells · ${filteredDetections.length} boulders · ${profileLabel} profile`,
      };
    }

    if (safeTerrainPct >= 20) {
      return {
        tone: 'amber' as const,
        title: `CAUTION — LIMITED SAFE ZONES (${pctText}% CLEAR)`,
        subtitle: `${safeCells}/${totalCells} safe cells · ${filteredDetections.length} boulders · ${profileLabel} profile`,
      };
    }

    return {
      tone: 'red' as const,
      title: `NOT SAFE TO LAND — HIGH BOULDER HAZARD (${pctText}% SAFE)`,
      subtitle: `${safeCells}/${totalCells} safe cells · ${filteredDetections.length} boulders · ${profileLabel} profile`,
    };
  }, [activeGrid, safeTerrainPct, filteredDetections.length, selectedProfile]);

  const recommendedZones = useMemo(() => {
    if (!activeGrid || !selectedImage || safeTerrainPct === null || safeTerrainPct >= 50) {
      return [];
    }
    const resultFrame = activeGrid.coordinate_frame ?? selectedImage.coordinate_frame;
    const { canvasFrame, affine } = resolveViewerFrame(selectedImage, resultFrame);
    return recommendLandingZones(
      activeGrid,
      selectedImage,
      canvasFrame,
      affine,
      filteredDetections,
    );
  }, [activeGrid, selectedImage, safeTerrainPct, filteredDetections]);

  useEffect(() => {
    if (!landingVerdict || verdictDismissed) return;
    const timer = window.setTimeout(() => {
      setVerdictDismissed(true);
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [landingVerdict, verdictDismissed, verdictNonce]);

  const handleLocateLandingZone = useCallback((zone: RecommendedLandingZone) => {
    setShowCover(false);
    setViewMode('2d_map');
    setFocusedLandingZone({ id: zone.id, nonce: Date.now() });
  }, []);

  const classCounts = useMemo(() => {
    if (!activeGrid) return null;
    return activeGrid.cells.reduce(
      (acc, cell) => {
        acc[cell.class] = (acc[cell.class] ?? 0) + 1;
        return acc;
      },
      { safe: 0, caution: 0, unsafe: 0, uncertain: 0 } as Record<RiskClass, number>,
    );
  }, [activeGrid]);

  const orbitalPins: OrbitalPin[] = useMemo(() => {
    const presetPins: OrbitalPin[] = ORBITAL_SAMPLE_REGIONS.map((r) => ({
      id: r.id,
      label: r.product,
      subtitle: r.name,
      latDeg: r.latDeg,
      lonDeg: r.lonDeg,
      active: activeRegionId === r.id,
    }));
    if (images.length === 0) return presetPins;
    return images.map((img, idx) => {
      const preset = ORBITAL_SAMPLE_REGIONS[idx % ORBITAL_SAMPLE_REGIONS.length];
      return {
        id: img.image_id,
        label: img.source_image_id || img.image_id,
        subtitle: `${img.width_px}×${img.height_px} px`,
        latDeg: preset.latDeg + (idx > 2 ? (idx * 13) % 35 : 0),
        lonDeg: preset.lonDeg + (idx > 2 ? (idx * 27) % 60 : 0),
        active: selectedImageId === img.image_id,
      };
    });
  }, [images, selectedImageId, activeRegionId]);

  const handleSelectScene = useCallback(
    (id: string) => {
      const matchedImage = images.find((img) => img.image_id === id);
      if (matchedImage) {
        setSelectedImageId(matchedImage.image_id);
        syncJobForImage(matchedImage.image_id, jobs);
      } else {
        setActiveRegionId(id);
        if (images.length > 0) {
          const idx = ORBITAL_SAMPLE_REGIONS.findIndex((r) => r.id === id);
          const fallbackImg = images[Math.max(0, idx) % images.length];
          setSelectedImageId(fallbackImg.image_id);
          syncJobForImage(fallbackImg.image_id, jobs);
        }
      }
    },
    [images, jobs, syncJobForImage],
  );

  const cycleScene = useCallback(
    (delta: number) => {
      if (images.length > 1 && selectedImageId) {
        const cur = images.findIndex((i) => i.image_id === selectedImageId);
        const next = images[(cur + delta + images.length) % images.length];
        handleSelectScene(next.image_id);
        return;
      }
      const curR = ORBITAL_SAMPLE_REGIONS.findIndex((r) => r.id === activeRegionId);
      const nextR =
        ORBITAL_SAMPLE_REGIONS[
          (curR + delta + ORBITAL_SAMPLE_REGIONS.length) % ORBITAL_SAMPLE_REGIONS.length
        ];
      setActiveRegionId(nextR.id);
    },
    [images, selectedImageId, activeRegionId, handleSelectScene],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
      ) {
        if (e.key === 'Escape') setSearchOpen(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'm') {
        setViewMode((prev) => (prev === '2d_map' ? '3d_orbit' : '2d_map'));
      } else if (e.key === '[') {
        cycleScene(-1);
      } else if (e.key === ']') {
        cycleScene(1);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setSelectedFeature(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleScene]);

  async function handleRunCollectiveScan() {
    if (!selectedImage) {
      setHudTab('input');
      return;
    }
    setIsStartingJob(true);
    setJobError(null);
    setResults(null);
    try {
      const created = await startProcessingJob({
        image_id: selectedImage.image_id,
        threshold_profile: selectedProfile,
        size_method: 'max_bbox_extent',
        include_landing_advice: true,
        detection_options: {
          confidence_threshold: 0.25,
          merge_strategy: 'wbf',
          slicing_backend: 'builtin',
        },
      });
      const initial: JobStatusResponse = {
        job_id: created.job_id,
        image_id: created.image_id,
        status: created.status,
        stage: 'queued',
        threshold_profile: selectedProfile,
      };
      setActiveJob(initial);
      setJobs((prev) => [initial, ...prev.filter((j) => j.job_id !== initial.job_id)]);
    } catch (err) {
      setJobError(err instanceof ApiError ? err.message : 'Failed to submit screening job.');
    } finally {
      setIsStartingJob(false);
    }
  }

  function handleCancelScan() {
    const cancelledJobId = activeJob?.job_id;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setIsStartingJob(false);
    setActiveJob(null);
    setJobError('Scan cancelled by user.');
    if (cancelledJobId) {
      void cancelJob(cancelledJobId).catch(() => {});
    }
  }

  function persistManifestTemplate(next: StoredManifestTemplate) {
    setStoredManifest(next);
    try {
      window.localStorage.setItem(MANIFEST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues cleanly.
    }
  }

  async function handleSelectManifestFile(file: File | null) {
    setPendingManifest(file);
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const gx =
        typeof parsed.gsd_x_m_per_px === 'number' && parsed.gsd_x_m_per_px > 0
          ? parsed.gsd_x_m_per_px
          : storedManifest.gsd_x_m_per_px;
      const gy =
        typeof parsed.gsd_y_m_per_px === 'number' && parsed.gsd_y_m_per_px > 0
          ? parsed.gsd_y_m_per_px
          : gx;
      const cov =
        parsed.coverage === 'valid' || parsed.coverage === 'partial' || parsed.coverage === 'missing'
          ? parsed.coverage
          : storedManifest.coverage;
      const frame =
        parsed.coordinate_frame === 'lunar_local_m' ? 'lunar_local_m' : 'image_px';
      const next: StoredManifestTemplate = {
        gsd_x_m_per_px: gx,
        gsd_y_m_per_px: gy,
        coverage: cov,
        coordinate_frame: frame,
        image_to_lunar: (parsed.image_to_lunar as ImageMetadata['image_to_lunar']) ?? null,
        sourceName: file.name,
      };
      persistManifestTemplate(next);
      if (gx) setGsdInput(String(gx));
      setCoverageInput(cov);
      setUploadError(null);
    } catch {
      setUploadError(`Selected file ${file.name} is not valid JSON.`);
    }
  }

  async function handleUploadRaster() {
    if (!pendingFile) return;
    setIsUploading(true);
    setUploadError(null);
    try {
      const parsedGsd = Number(gsdInput);
      const effectiveGsd =
        Number.isFinite(parsedGsd) && parsedGsd > 0 ? parsedGsd : storedManifest.gsd_x_m_per_px;
      const sourceStem = pendingFile.name.replace(/\.[^.]+$/, '') || 'nac_scene';

      // Auto-attach a sidecar manifest from stored settings when none was manually picked.
      let manifestToSend = pendingManifest;
      if (!manifestToSend) {
        const autoManifest = {
          source_image_id: sourceStem,
          gsd_x_m_per_px: effectiveGsd,
          gsd_y_m_per_px: effectiveGsd,
          coverage: coverageInput,
          coordinate_frame: storedManifest.coordinate_frame,
          image_to_lunar: storedManifest.image_to_lunar,
        };
        manifestToSend = new File(
          [JSON.stringify(autoManifest, null, 2)],
          `${pendingFile.name}.json`,
          { type: 'application/json' },
        );
      }

      const resp = await uploadImage({
        file: pendingFile,
        manifest: manifestToSend,
        gsdXMPerPx: effectiveGsd ? String(effectiveGsd) : undefined,
        gsdYMPerPx: effectiveGsd ? String(effectiveGsd) : undefined,
        coverage: coverageInput,
        overwrite: true,
      });
      if (!/\.tiff?$/i.test(pendingFile.name)) {
        const blobUrl = URL.createObjectURL(pendingFile);
        setLocalPreviewUrls((prev) => ({ ...prev, [resp.image_id]: blobUrl }));
      }
      setImages((prev) => [
        resp.metadata,
        ...prev.filter((i) => i.image_id !== resp.metadata.image_id),
      ]);
      setSelectedImageId(resp.image_id);
      setActiveJob(null);
      setResults(null);
      setPendingFile(null);
      setPendingManifest(null);
    } catch (err) {
      setUploadError(err instanceof ApiError ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  }

  async function handleApplyThresholds(payload: ThresholdRecalcPayload) {
    const jobId = results?.job_id ?? activeJob?.job_id;
    if (!jobId) return;
    setIsUpdatingThresholds(true);
    setThresholdError(null);
    setThresholdSuccess(false);
    try {
      const updated = await updateJobThresholds(jobId, payload, getApiBaseUrl());
      setOverrideGrid(updated.risk_grid);
      setLandingAdviceOverride(null);
      setThresholdSuccess(true);
      setVerdictDismissed(false);
      setVerdictNonce((n) => n + 1);
    } catch (err) {
      setThresholdError(err instanceof Error ? err.message : 'Failed to recalculate thresholds.');
    } finally {
      setIsUpdatingThresholds(false);
    }
  }

  async function handleRunLandingConsensus(payload: LandingAdvisoryPayload) {
    const jobId = results?.job_id ?? activeJob?.job_id;
    if (!jobId) return;
    setIsRunningLandingAi(true);
    setLandingAiError(null);
    try {
      const advice = await requestLandingAdvice(jobId, payload, getApiBaseUrl());
      setLandingAdviceOverride(advice);
      setLayers((prev) => ({ ...prev, showLandingZones: true }));
      const winner = advice.candidates.find((c) => c.candidate_id === advice.joint_winner_id);
      if (winner) {
        setSelectedCandidateId(winner.candidate_id);
        setViewMode('2d_map');
        setFootprintProbe({
          centerPx: winner.center_px,
          diameter: advice.pad_diameter,
          unit: advice.unit,
        });
      }
    } catch (err) {
      setLandingAiError(err instanceof Error ? err.message : 'Gemini landing analysis failed.');
    } finally {
      setIsRunningLandingAi(false);
    }
  }

  function handleSelectCandidate(cand: LandingCandidate) {
    setSelectedCandidateId(cand.candidate_id);
    setViewMode('2d_map');
    if (activeAdvice) {
      setFootprintProbe({
        centerPx: cand.center_px,
        diameter: activeAdvice.pad_diameter,
        unit: activeAdvice.unit,
      });
    }
  }

  function handleExportGeoJson() {
    if (!results && !selectedImage) return;
    const slug = (selectedImage?.source_image_id ?? selectedImage?.image_id ?? 'scene').replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    downloadJson(`moonsafe_${slug}_screening.geojson`, {
      type: 'FeatureCollection',
      screening_only: true,
      image_metadata: selectedImage,
      risk_grid: activeGrid,
      landing_advice: activeAdvice,
      features: filteredDetections.map((d) => ({
        type: 'Feature',
        id: d.detection_id,
        properties: {
          confidence: d.confidence,
          estimated_size_m: d.estimated_size_m,
          frame: d.position.frame,
          bbox_px: d.bbox_px,
        },
        geometry: {
          type: 'Point',
          coordinates: [d.position.x, d.position.y],
        },
      })),
    });
  }

  const gsdDisplay =
    selectedImage?.gsd_x_m_per_px && selectedImage.gsd_x_m_per_px > 0
      ? selectedImage.gsd_x_m_per_px.toFixed(2)
      : '0.50';
  const sceneTitle = selectedImage?.source_image_id || activeRegion.name;
  const sceneProduct = selectedImage?.image_id || activeRegion.product;
  const previewUrl = selectedImage
    ? localPreviewUrls[selectedImage.image_id] ?? getImagePreviewUrl(selectedImage.image_id)
    : undefined;
  const jobIsRunning =
    isStartingJob || activeJob?.status === 'queued' || activeJob?.status === 'running';

  useEffect(() => {
    if (!jobIsRunning) {
      setScanElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setScanElapsedSec((sec) => sec + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [jobIsRunning]);

  if (showCover) {
    return (
      <>
        <CoverHeroPage
          apiConnected={apiConnected}
          geminiConfigured={geminiStatus?.configured ?? false}
          sceneCount={images.length}
          onOpenOrbit={() => {
            setShowCover(false);
            setViewMode('3d_orbit');
            setRailVisible(true);
            setHudTab('overview');
          }}
          onOpenSurface={() => {
            setShowCover(false);
            if (!selectedImageId && images.length > 0) setSelectedImageId(images[0].image_id);
            setViewMode('3d_surface');
            setRailVisible(true);
            setHudTab('overview');
          }}
          onOpenMap={() => {
            setShowCover(false);
            if (!selectedImageId && images.length > 0) setSelectedImageId(images[0].image_id);
            setViewMode('2d_map');
            setFitSignal((n) => n + 1);
            setRailVisible(true);
            setHudTab(images.length === 0 ? 'input' : 'overview');
          }}
          onOpenInput={() => {
            setShowCover(false);
            setViewMode('3d_orbit');
            setRailVisible(true);
            setHudTab('input');
          }}
          onOpenThresholds={() => {
            setShowCover(false);
            if (!selectedImageId && images.length > 0) setSelectedImageId(images[0].image_id);
            setViewMode('2d_map');
            setFitSignal((n) => n + 1);
            setRailVisible(true);
            setHudTab('thresholds');
          }}
          onOpenGemini={() => {
            setShowCover(false);
            if (!selectedImageId && images.length > 0) setSelectedImageId(images[0].image_id);
            setViewMode('2d_map');
            setFitSignal((n) => n + 1);
            setRailVisible(true);
            setHudTab('inspector');
            setInspectorSubTab('landing');
          }}
          onOpenRover={() => {
            requestGyroFromUserGesture();
            setShowCover(false);
            setViewMode('rover_monitor');
          }}
          onOpenApiModal={() => setApiModalOpen(true)}
        />
        <ApiConfigModal
          isOpen={apiModalOpen}
          onClose={() => setApiModalOpen(false)}
          onConnected={() => void refreshWorkspace()}
        />
      </>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#000000] text-[#f1f5f9] select-none">
      {/* Top Orbital HUD Bar (NASA matte-carbon & vermilion) */}
      <header className="h-12 shrink-0 px-3.5 border-b border-white/[0.14] bg-[#111317]/95 flex items-center justify-between gap-3 z-40">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setShowCover(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-200 hover:text-white px-2 py-1 rounded hover:bg-white/10 cursor-pointer"
          >
            <span>Cover</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => {
              setRailVisible(true);
              setHudTab('overview');
            }}
            className="text-xs font-medium text-slate-400 hover:text-white px-2 py-1 rounded hover:bg-white/10 cursor-pointer"
          >
            Overview
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewMode !== 'rover_monitor') {
                requestGyroFromUserGesture();
              }
              setViewMode((prev) => (prev === 'rover_monitor' ? '3d_orbit' : 'rover_monitor'));
            }}
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs font-mono border transition-colors cursor-pointer shrink-0 ${
              viewMode === 'rover_monitor'
                ? 'bg-rose-500/20 text-rose-200 border-rose-400/60'
                : 'bg-[#0a1220] border-slate-700/70 text-sky-300 hover:border-sky-400/50'
            }`}
            title="Live mobile camera pothole scan & gyroscope tilt guard"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Rover</span>
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-black/60 border border-white/15 text-xs text-slate-300 hover:border-[#d83933]/70 hover:text-white cursor-pointer"
          >
            <Search className="w-3 h-3 text-[#d83933]" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="font-mono text-[10px] px-1 py-0.5 rounded bg-white/10 text-slate-300">
              Ctrl+K
            </kbd>
          </button>

          <div className="hidden md:flex items-center gap-2 pl-2 font-mono text-[11px] text-slate-400 tabular-nums">
            <span>{gsdDisplay} M/PX</span>
            <span className="text-white/20">|</span>
            <span className="text-white font-semibold">{filteredDetections.length} ROCKS</span>
          </div>
        </div>

        {/* Center Brand */}
        <div className="flex items-center gap-2 font-mono text-xs tracking-[0.14em] text-slate-100 font-semibold">
          <span className="w-5 h-5 rounded-full border border-[#d83933]/75 bg-[#d83933]/15 flex items-center justify-center">
            <Globe className="w-3 h-3 text-[#d83933]" />
          </span>
          <span>
            MOONSAFE <span className="text-slate-600">//</span>{' '}
            <span className="text-slate-400">LRO NAC</span>
          </span>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <div className="hidden sm:inline-flex rounded-[4px] bg-black/60 border border-white/15 p-0.5 text-[11px]">
            {(['lander', 'rover', 'custom'] as ThresholdProfile[]).map((prof) => (
              <button
                key={prof}
                type="button"
                onClick={() => setSelectedProfile(prof)}
                className={`px-2.5 py-1 rounded-[3px] capitalize transition-colors cursor-pointer ${
                  selectedProfile === prof
                    ? 'bg-[#d83933] text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {prof}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setApiModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-black/60 border border-white/15 text-[11px] font-mono cursor-pointer hover:border-[#d83933]/70"
          >
            <span className="text-slate-400">API</span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                apiConnected
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  apiConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {apiConnected ? 'LIVE' : 'OFFLINE'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportGeoJson}
            disabled={!results && !selectedImage}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-black/60 border border-white/15 text-xs text-slate-200 hover:border-[#d83933]/70 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#d83933]" />
            <span className="hidden lg:inline">Export GeoJSON</span>
          </button>
        </div>
      </header>

      {/* Main Full-Viewport Orbital / Map Stage */}
      <main className="relative flex-1 min-h-0 w-full overflow-hidden">
        {/* Background Canvas Layer */}
        <div
          className={`absolute inset-0 z-0 transition-all duration-200 ${
            viewMode === '2d_map' && railVisible ? 'lg:pr-[364px]' : ''
          }`}
        >
          {viewMode === '3d_orbit' && (
            <OrbitalMoonCanvas
              pins={orbitalPins}
              activePinId={selectedImageId ?? activeRegionId}
              onSelectPin={handleSelectScene}
            />
          )}

          {viewMode === '3d_surface' && selectedImage && (
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center text-xs font-mono text-slate-400">
                  Loading 3D lunar surface mesh…
                </div>
              }
            >
              <TerrainContext3D
                imageMetadata={selectedImage}
                previewUrl={previewUrl}
                detections={filteredDetections}
                riskGrid={activeGrid}
              />
            </Suspense>
          )}

          {viewMode === '3d_surface' && !selectedImage && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
              <Mountain className="w-8 h-8 text-sky-400/60" />
              <p>Upload or select a scene in the INPUT tab to inspect its 3D surface terrain.</p>
              <button
                type="button"
                onClick={() => {
                  setRailVisible(true);
                  setHudTab('input');
                }}
                className="ms-btn-primary text-xs"
              >
                Open INPUT Tab
              </button>
            </div>
          )}

          {viewMode === '2d_map' && selectedImage && previewUrl && (
            <div className="w-full h-full p-2 select-text">
              <LeafletMapCanvas
                imageMetadata={selectedImage}
                previewUrl={previewUrl}
                detections={filteredDetections}
                riskGrid={activeGrid}
                layers={layers}
                selected={selectedFeature}
                hoveredDetectionId={hoveredDetectionId}
                toolMode="select"
                footprintProbe={footprintProbe}
                traverseWaypointsPx={[]}
                traverseCorridorHalfWidthPx={12}
                landingCandidates={activeAdvice?.candidates ?? []}
                selectedCandidateId={selectedCandidateId}
                imageAdjustments={DEFAULT_ADJUSTMENTS}
                fitSignal={fitSignal}
                splitCompare={splitCompare}
                traverseMode={traverseMode}
                onChangeTraverseMode={setTraverseMode}
                landingZones={recommendedZones}
                focusedLandingZone={focusedLandingZone}
                onSelect={(f) => {
                  setSelectedFeature(f);
                  if (f) {
                    setRailVisible(true);
                    setHudTab('inspector');
                    setInspectorSubTab('boulders');
                  }
                }}
                onPlaceProbe={() => {}}
                onAddTraverseWaypoint={() => {}}
                onSelectLandingCandidate={handleSelectCandidate}
              />
            </div>
          )}

          {viewMode === 'rover_monitor' && (
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center text-xs font-mono text-slate-400">
                  Loading Rover Guard telemetry…
                </div>
              }
            >
              <RoverMonitorPanel autoStart />
            </Suspense>
          )}

          {viewMode === '2d_map' && !selectedImage && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
              <MapIcon className="w-8 h-8 text-sky-400/60" />
              <p>No raster selected yet. Upload a lunar NAC image in the INPUT tab.</p>
              <button
                type="button"
                onClick={() => {
                  setRailVisible(true);
                  setHudTab('input');
                }}
                className="ms-btn-primary text-xs"
              >
                Open INPUT Tab
              </button>
            </div>
          )}
        </div>

        {/* Floating Top-Left Options: View Switcher (mobile/tablet), Back to Orbit, Sample Scene & 2D Overlay Controls */}
        {viewMode !== 'rover_monitor' && (
          <div className="absolute top-2.5 left-2.5 right-2.5 lg:right-auto lg:top-3 lg:left-3 z-20 flex flex-wrap items-center gap-1.5 sm:gap-2 lg:max-w-[calc(100%-420px)]">
            {/* Compact mobile/tablet view mode pill switcher (hidden on lg where center telemetry pill is shown) */}
            <div className="lg:hidden bg-[#111317]/95 backdrop-blur-md p-0.5 rounded-[4px] border border-white/15 inline-flex items-center gap-0.5 font-mono text-[10px]">
              {(
                [
                  { id: '3d_orbit', label: 'Orbit' },
                  { id: '3d_surface', label: '3D' },
                  { id: '2d_map', label: '2D Map' },
                  { id: 'rover_monitor', label: 'Rover' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === 'rover_monitor') {
                      requestGyroFromUserGesture();
                    }
                    setViewMode(tab.id);
                    if (tab.id === '2d_map') setFitSignal((n) => n + 1);
                  }}
                  className={`px-2 py-1 rounded-[3px] transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === tab.id
                      ? 'bg-[#d83933] text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          {viewMode !== '3d_orbit' && (
            <button
              type="button"
              onClick={() => setViewMode('3d_orbit')}
              className="bg-[#111317]/95 backdrop-blur-md px-3 py-1.5 rounded-[4px] font-mono text-[11px] text-slate-200 border border-white/15 hover:border-[#d83933]/70 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3 text-[#d83933]" />
              <span>3D ORBIT</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => cycleScene(1)}
            className="bg-[#111317]/95 backdrop-blur-md px-3 py-1.5 rounded-[4px] text-xs text-slate-200 border border-white/15 hover:border-[#d83933]/70 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#d83933]" />
            <span>Try a sample scene</span>
          </button>

          {viewMode === '2d_map' && (
            <div className="bg-[#111317]/95 backdrop-blur-md px-1.5 py-1 rounded-[6px] border border-white/15 inline-flex flex-wrap items-center gap-1 text-xs shadow-lg">
              <button
                type="button"
                onClick={() => setLayers((prev) => ({ ...prev, showImage: !prev.showImage }))}
                className={`px-2.5 py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  layers.showImage
                    ? 'bg-white text-black border-white font-semibold'
                    : 'bg-transparent text-slate-300 border-transparent hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Raw Orbiter</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setLayers((prev) => ({ ...prev, showDetections: !prev.showDetections }))
                }
                className={`px-2.5 py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer tabular-nums ${
                  layers.showDetections
                    ? 'bg-white text-black border-white font-semibold'
                    : 'bg-transparent text-slate-300 border-transparent hover:text-white'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>YOLO Detections ({filteredDetections.length})</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setLayers((prev) => ({ ...prev, showRiskGrid: !prev.showRiskGrid }))
                }
                className={`px-2.5 py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer tabular-nums ${
                  layers.showRiskGrid
                    ? 'bg-white text-black border-white font-semibold'
                    : 'bg-transparent text-slate-300 border-transparent hover:text-white'
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                <span>Hazard Grid ({activeGrid?.cells.length ?? 0})</span>
              </button>

              <span className="h-4 w-px bg-white/15 mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setSplitCompare((prev) => !prev)}
                className={`px-2.5 py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  splitCompare
                    ? 'bg-white text-black border-white font-semibold'
                    : 'bg-[#111317] text-slate-200 border-white/15 hover:border-white/35'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Split-Compare</span>
              </button>

              <button
                type="button"
                onClick={() => setTraverseMode((prev) => !prev)}
                aria-pressed={traverseMode}
                className={`px-2.5 py-1 rounded-[4px] inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  traverseMode
                    ? 'bg-[#d83933] text-white border-[#d83933] font-semibold'
                    : 'bg-[#111317] text-slate-200 border-white/15 hover:border-white/35'
                }`}
              >
                <Route className="w-3.5 h-3.5" />
                <span>Traverse Planner</span>
              </button>
            </div>
          )}
        </div>
        )}

        {/* Floating Top-Center Telemetry & View Mode Bar (hidden in 2D map and rover monitor) */}
        {viewMode !== '2d_map' && viewMode !== 'rover_monitor' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] hidden lg:flex items-center gap-3 bg-[#111317]/95 backdrop-blur-md rounded-[6px] px-3 py-1.5 border border-white/15 shadow-lg">
          <div className="flex items-center gap-2 pr-2 border-r border-white/15">
            <span className="w-6 h-6 rounded-full border border-[#d83933]/60 bg-[#d83933]/15 flex items-center justify-center">
              <Crosshair className="w-3.5 h-3.5 text-[#d83933]" />
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                <span className="truncate max-w-[160px]">{sceneTitle}</span>
                <span className="font-mono text-[9px] px-1 py-0.5 rounded bg-white/10 text-slate-300">
                  LRO NAC
                </span>
                <span className="font-mono text-[9px] px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                  LOCKED
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                {selectedImage
                  ? `${selectedImage.width_px}×${selectedImage.height_px} px · ${gsdDisplay} m/px NAC`
                  : activeRegion.coordsLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => cycleScene(-1)}
              className="p-1 rounded border border-white/15 hover:border-[#d83933]/70 text-slate-300 cursor-pointer"
              title="Previous scene ([)"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => cycleScene(1)}
              className="p-1 rounded border border-white/15 hover:border-[#d83933]/70 text-slate-300 cursor-pointer"
              title="Next scene (])"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="inline-flex rounded bg-black/60 border border-white/15 p-0.5 font-mono text-[10.5px]">
            {(
              [
                { id: '3d_orbit', label: '3D ORBIT' },
                { id: '3d_surface', label: '3D SURFACE' },
                { id: '2d_map', label: '2D HAZARD MAP' },
                { id: 'rover_monitor', label: 'ROVER GUARD' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'rover_monitor') {
                    requestGyroFromUserGesture();
                  }
                  setViewMode(tab.id);
                  if (tab.id === '2d_map') setFitSignal((n) => n + 1);
                }}
                className={`px-2.5 py-1 rounded-[3px] transition-colors cursor-pointer ${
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
        )}

        {/* Floating Bottom-Left Navigation Guide (hidden in 2D map and rover monitor) */}
        {viewMode !== '2d_map' && viewMode !== 'rover_monitor' && navGuideOpen && (
          <div className="hidden md:flex flex-col gap-2 absolute bottom-4 left-4 z-20 w-56 bg-[#111317]/95 backdrop-blur-md rounded-[6px] p-3 border border-white/15 text-[11px] shadow-lg">
            <div className="flex items-center justify-between text-[#ff938e] font-mono text-[10px] tracking-wider font-semibold">
              <span>NAVIGATION GUIDE</span>
              <button
                type="button"
                onClick={() => setNavGuideOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close navigation guide"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="text-[10px] font-mono text-slate-500 uppercase">Keyboard</div>
            <div className="flex justify-between text-slate-300">
              <span>Cycle scenes</span>
              <kbd className="font-mono text-[10px] px-1 rounded bg-white/10 text-slate-200">[ | ]</kbd>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Search scenes</span>
              <kbd className="font-mono text-[10px] px-1 rounded bg-white/10 text-slate-200">Ctrl+K</kbd>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Toggle 3D / 2D</span>
              <kbd className="font-mono text-[10px] px-1 rounded bg-white/10 text-slate-200">M</kbd>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Close modal</span>
              <kbd className="font-mono text-[10px] px-1 rounded bg-white/10 text-slate-200">Esc</kbd>
            </div>
            <div className="text-[10px] font-mono text-slate-500 uppercase pt-1 border-t border-white/10">
              3D Orbit Controls
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Rotate / Pan</span>
              <span className="font-mono text-[10px] text-slate-400">Left drag</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Zoom</span>
              <span className="font-mono text-[10px] text-slate-400">Scroll</span>
            </div>
          </div>
        )}

        {/* Floating Bottom-Center Status Pill (hidden when verdict banner is displayed or in rover monitor) */}
        {viewMode !== 'rover_monitor' && (!landingVerdict || verdictDismissed) && (
          <div className="pointer-events-none hidden xl:flex absolute bottom-4 left-1/2 -translate-x-1/2 z-20 bg-[#111317]/95 border border-white/15 rounded-[6px] px-4 py-1.5 font-mono text-[10.5px] tracking-wider text-slate-400 uppercase">
            {viewMode === '3d_orbit'
              ? '3D LRO ORBITAL CONTEXT · CLICK ANY PIN TO LOCK REGION OR PRESS [M] FOR 2D HAZARD MAP'
              : viewMode === '2d_map'
                ? `2D HAZARD MAP · ${filteredDetections.length} BOULDERS VISIBLE · FILTER CONFIDENCE IN INSPECTOR`
                : '3D SURFACE RELIEF · DRAG TO ORBIT · SCROLL TO ZOOM'}
          </div>
        )}

        {/* Toggle Show HUD Button when hidden */}
        {!railVisible && viewMode !== 'rover_monitor' && (
          <button
            type="button"
            onClick={() => setRailVisible(true)}
            className="absolute top-3 right-3 z-20 bg-[#111317]/95 border border-[#d83933]/60 rounded-[4px] px-3 py-1.5 font-mono text-xs text-white cursor-pointer"
          >
            &lt; HUD
          </button>
        )}

        {/* Floating Right Tactical Drawer */}
        {railVisible && viewMode !== 'rover_monitor' && (
          <TacticalDrawer
            hudTab={hudTab}
            onChangeHudTab={setHudTab}
            inspectorSubTab={inspectorSubTab}
            onChangeInspectorSubTab={setInspectorSubTab}
            onCollapse={() => setRailVisible(false)}
            onOpen2DMap={() => {
              setViewMode('2d_map');
              setFitSignal((n) => n + 1);
            }}
            onOpenOrbit={() => setViewMode('3d_orbit')}
            sceneTitle={sceneTitle}
            sceneProduct={sceneProduct}
            gsdDisplay={gsdDisplay}
            selectedProfile={selectedProfile}
            images={images}
            selectedImage={selectedImage}
            selectedImageId={selectedImageId}
            activeRegionId={activeRegionId}
            activeRegionDescription={activeRegion.description}
            sampleRegions={ORBITAL_SAMPLE_REGIONS}
            onSelectScene={handleSelectScene}
            onRefreshWorkspace={() => void refreshWorkspace()}
            jobIsRunning={jobIsRunning}
            activeJob={activeJob}
            scanElapsedSec={scanElapsedSec}
            jobError={jobError}
            results={results}
            onRunCollectiveScan={() => void handleRunCollectiveScan()}
            onCancelScan={handleCancelScan}
            activeGrid={activeGrid}
            activeAdvice={activeAdvice}
            detections={detections}
            filteredDetections={filteredDetections}
            safeTerrainPct={safeTerrainPct}
            classCounts={classCounts}
            recommendedZones={recommendedZones}
            onLocateLandingZone={handleLocateLandingZone}
            pendingFile={pendingFile}
            pendingManifest={pendingManifest}
            onChangePendingFile={setPendingFile}
            onOpenCamera={() => setCameraOpen(true)}
            onSelectManifestFile={(f) => void handleSelectManifestFile(f)}
            showGsdOverride={showGsdOverride}
            onToggleGsdOverride={() => setShowGsdOverride((v) => !v)}
            gsdInput={gsdInput}
            coverageInput={coverageInput}
            onChangeGsdInput={(val) => {
              setGsdInput(val);
              const num = Number(val);
              if (Number.isFinite(num) && num > 0) {
                persistManifestTemplate({
                  ...storedManifest,
                  gsd_x_m_per_px: num,
                  gsd_y_m_per_px: num,
                  sourceName: `Custom (${num.toFixed(2)} m/px · ${coverageInput})`,
                });
              }
            }}
            onChangeCoverageInput={(cov) => {
              setCoverageInput(cov);
              persistManifestTemplate({
                ...storedManifest,
                coverage: cov,
                sourceName: `Custom (${gsdInput} m/px · ${cov})`,
              });
            }}
            storedManifestSourceName={storedManifest.sourceName}
            onResetManifestTemplate={() => {
              persistManifestTemplate(DEFAULT_STORED_MANIFEST);
              setGsdInput('0.50');
              setCoverageInput('valid');
              setPendingManifest(null);
            }}
            isUploading={isUploading}
            uploadError={uploadError}
            onUploadRaster={() => void handleUploadRaster()}
            onDownloadSampleManifest={() =>
              downloadJson('sample_manifest.json', {
                gsd_x_m_per_px: 0.5,
                gsd_y_m_per_px: 0.5,
                coverage: 'valid',
                coordinate_frame: 'image_px',
              })
            }
            isUpdatingThresholds={isUpdatingThresholds}
            thresholdError={thresholdError}
            thresholdSuccess={thresholdSuccess}
            onApplyThresholds={(p) => void handleApplyThresholds(p)}
            geminiStatus={geminiStatus}
            selectedCandidateId={selectedCandidateId}
            isRunningLandingAi={isRunningLandingAi}
            landingAiError={landingAiError}
            onRunLandingConsensus={(p) => void handleRunLandingConsensus(p)}
            onSelectCandidate={handleSelectCandidate}
            layers={layers}
            onChangeLayers={setLayers}
            traverseMode={traverseMode}
            onToggleTraverse={() => {
              setTraverseMode((prev) => {
                const next = !prev;
                if (next) setViewMode('2d_map');
                return next;
              });
            }}
            selectedFeature={selectedFeature}
            onSelectFeature={setSelectedFeature}
            onHoverDetection={setHoveredDetectionId}
          />
        )}
      </main>

      {/* Landing Safety Verdict Notification Popup (12s or until dismissed) */}
      {landingVerdict && !verdictDismissed && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[650] max-w-[calc(100vw-2rem)] rounded-[6px] border px-4 py-2.5 shadow-2xl backdrop-blur-md flex items-center gap-3 bg-[#111317]/95 ${
            landingVerdict.tone === 'emerald'
              ? 'border-emerald-400/60 text-emerald-100'
              : landingVerdict.tone === 'amber'
                ? 'border-amber-400/60 text-amber-100'
                : landingVerdict.tone === 'red'
                  ? 'border-[#d83933] text-red-100'
                  : 'border-violet-400/60 text-purple-100'
          }`}
        >
          {landingVerdict.tone === 'emerald' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
          ) : landingVerdict.tone === 'red' ? (
            <ShieldAlert className="w-5 h-5 text-[#d83933] shrink-0" />
          ) : (
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${
                landingVerdict.tone === 'amber' ? 'text-amber-300' : 'text-violet-300'
              }`}
            />
          )}
          <div className="min-w-0">
            <div className="font-mono text-xs font-bold tracking-wide">
              {landingVerdict.title}
            </div>
            <div className="font-mono text-[11px] opacity-85 truncate">
              {landingVerdict.subtitle}
            </div>
          </div>
          {recommendedZones.length > 0 && (
            <button
              type="button"
              onClick={() => handleLocateLandingZone(recommendedZones[0])}
              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#d83933] hover:bg-[#b92b27] text-white px-2.5 py-1.5 font-mono text-[11px] font-semibold transition cursor-pointer shrink-0"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Locate LZ-1</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setVerdictDismissed(true)}
            aria-label="Dismiss landing verdict"
            className="p-1 rounded hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Ctrl+K Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-20 p-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="bg-[#111317] rounded-[6px] w-full max-w-md border border-white/20 p-3 flex flex-col gap-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-white/10 pb-2">
              <Search className="w-4 h-4 text-[#d83933]" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search lunar scenes or product IDs…"
                className="bg-transparent text-xs text-slate-100 outline-none flex-1"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto flex flex-col gap-1">
              {images
                .filter((i) =>
                  `${i.source_image_id} ${i.image_id}`
                    .toLowerCase()
                    .includes(searchQuery.toLowerCase()),
                )
                .map((img) => (
                  <button
                    key={img.image_id}
                    type="button"
                    onClick={() => {
                      handleSelectScene(img.image_id);
                      setSearchOpen(false);
                    }}
                    className="text-left px-2.5 py-2 rounded hover:bg-[#d83933]/15 text-xs flex justify-between cursor-pointer"
                  >
                    <span className="text-slate-100">{img.source_image_id}</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {img.width_px}×{img.height_px}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      <ApiConfigModal
        isOpen={apiModalOpen}
        onClose={() => setApiModalOpen(false)}
        onConnected={() => void refreshWorkspace()}
      />

      <CameraCaptureModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => {
          setPendingFile(file);
          setUploadError(null);
        }}
      />

      <PwaInstallPrompt />
    </div>
  );
}

export default App;
