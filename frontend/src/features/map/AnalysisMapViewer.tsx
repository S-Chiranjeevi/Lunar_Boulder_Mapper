import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Box,
  Crosshair,
  Info,
  Keyboard,
  Layers,
  Loader2,
  Map as MapIcon,
  MousePointer,
  RefreshCw,
  RotateCcw,
  Route,
  Sliders,
  Sparkles,
  SunMedium,
  Target,
  Trash2,
  Undo2,
} from 'lucide-react';
import { getImagePreviewUrl } from '../../app/api/client';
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
} from '../../app/types/contracts';
import { AnalyticsPanel } from './AnalyticsPanel';
import { fetchGeminiStatus, requestLandingAdvice, updateJobThresholds } from './api';
import { InspectionPanel } from './InspectionPanel';
import { LandingAdvisorPanel } from './LandingAdvisorPanel';
import { LayerControls } from './LayerControls';
import { LeafletMapCanvas } from './LeafletMapCanvas';
import { resolveViewerFrame } from './coordinates';
import { recommendLandingZones } from './landingZones';
import {
  evaluateLandingFootprint,
  evaluateTraversePath,
  findClearestCandidateCenter,
  hasReliableGsd,
} from './missionTools';
import { ThresholdControlsPanel } from './ThresholdControlsPanel';
import type {
  DetectionWithGeo,
  ElevationGridData,
  FootprintProbe,
  ImageAdjustments,
  LandingAdvisoryPayload,
  MapLayerState,
  MapToolMode,
  SelectedMapFeature,
  ThresholdRecalcPayload,
} from './types';

const TerrainContext3D = lazy(() =>
  import('./TerrainContext3D').then((module) => ({ default: module.TerrainContext3D })),
);

type RailTab = 'inspect' | 'landing' | 'stats' | 'layers' | 'thresholds' | 'info';
type DetectionSort = 'confidence' | 'size';

export interface AnalysisMapViewerProps {
  imageMetadata: ImageMetadata;
  job?: JobStatusResponse | null;
  results: JobResultsResponse | null;
  isLoadingResults?: boolean;
  resultsError?: string | null;
  onRetryResults?: () => void;
  previewUrl?: string;
  apiBaseUrl?: string;
  elevationData?: ElevationGridData | null;
  onRiskGridUpdated?: (riskGrid: RiskGrid) => void;
}

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  contrast: 100,
  brightness: 100,
  invert: false,
};

export function AnalysisMapViewer({
  imageMetadata,
  job,
  results,
  isLoadingResults = false,
  resultsError = null,
  onRetryResults,
  previewUrl,
  apiBaseUrl = '/api',
  elevationData = null,
  onRiskGridUpdated,
}: AnalysisMapViewerProps) {
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [railTab, setRailTab] = useState<RailTab>('inspect');
  const [detectionSort, setDetectionSort] = useState<DetectionSort>('confidence');
  const [selected, setSelected] = useState<SelectedMapFeature>(null);
  const [hoveredDetectionId, setHoveredDetectionId] = useState<string | null>(null);
  const [overrideGrid, setOverrideGrid] = useState<RiskGrid | null>(null);
  const [isUpdatingThresholds, setIsUpdatingThresholds] = useState(false);
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [thresholdSuccess, setThresholdSuccess] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus | null>(null);
  const [landingAdviceOverride, setLandingAdviceOverride] = useState<LandingAdvice | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [isRunningLandingAi, setIsRunningLandingAi] = useState(false);
  const [landingAiError, setLandingAiError] = useState<string | null>(null);

  // Interactive mission screening tools
  const [toolMode, setToolMode] = useState<MapToolMode>('select');
  const [probeDiameter, setProbeDiameter] = useState<number>(() =>
    hasReliableGsd(imageMetadata) ? 25 : 96,
  );
  const [footprintProbe, setFootprintProbe] = useState<FootprintProbe | null>(null);
  const [traverseWaypointsPx, setTraverseWaypointsPx] = useState<Array<[number, number]>>([]);
  const [corridorHalfWidth, setCorridorHalfWidth] = useState<number>(() =>
    hasReliableGsd(imageMetadata) ? 5 : 24,
  );

  // Raster stretch & shortcuts UI
  const [stretchOpen, setStretchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [imageAdjustments, setImageAdjustments] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [fitSignal, setFitSignal] = useState(0);

  const [layers, setLayers] = useState<MapLayerState>({
    showImage: true,
    imageOpacity: 1,
    showDetections: true,
    minDetectionConfidence: 0,
    showRiskGrid: true,
    riskOpacity: 0.4,
    showGraticule: false,
    showLandingZones: true,
    showSafeZones: false,
    showShadowSweep: false,
    sunElevationDeg: 15,
    sunAzimuthDeg: 135,
    showRockfallDensity: false,
    visibleRiskClasses: {
      safe: true,
      caution: true,
      unsafe: true,
      uncertain: true,
    },
  });

  const jobId = results?.job_id ?? job?.job_id ?? null;
  const gsdKnown = hasReliableGsd(imageMetadata);
  const toolUnit: 'm' | 'px' = gsdKnown ? 'm' : 'px';

  useEffect(() => {
    setOverrideGrid(null);
    setSelected(null);
    setHoveredDetectionId(null);
    setThresholdError(null);
    setThresholdSuccess(false);
    setLandingAdviceOverride(null);
    setSelectedCandidateId(null);
    setLandingAiError(null);
    setFootprintProbe(null);
    setTraverseWaypointsPx([]);
    setToolMode('select');
    const hasGsd =
      imageMetadata.gsd_x_m_per_px !== null &&
      imageMetadata.gsd_x_m_per_px > 0 &&
      imageMetadata.gsd_y_m_per_px !== null &&
      imageMetadata.gsd_y_m_per_px > 0;
    setProbeDiameter(hasGsd ? 25 : 96);
    setCorridorHalfWidth(hasGsd ? 5 : 24);
  }, [imageMetadata.image_id, imageMetadata.gsd_x_m_per_px, imageMetadata.gsd_y_m_per_px, jobId]);

  useEffect(() => {
    const advice = landingAdviceOverride ?? results?.landing_advice ?? null;
    if (!advice) {
      if (results?.landing_advice_error) {
        setRailTab('landing');
      }
      return;
    }
    setLayers((prev) => ({ ...prev, showLandingZones: true }));
    const winner = advice.candidates.find((c) => c.candidate_id === advice.joint_winner_id);
    if (winner) {
      setSelectedCandidateId(winner.candidate_id);
      setFootprintProbe({
        centerPx: winner.center_px,
        diameter: advice.pad_diameter,
        unit: advice.unit,
      });
    }
    setRailTab('landing');
  }, [jobId, results?.landing_advice, results?.landing_advice_error, landingAdviceOverride]);

  useEffect(() => {
    const controller = new AbortController();
    fetchGeminiStatus(apiBaseUrl, controller.signal)
      .then((status) => setGeminiStatus(status))
      .catch(() => setGeminiStatus(null));
    return () => controller.abort();
  }, [apiBaseUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'f') {
        setFitSignal((n) => n + 1);
      } else if (key === '1') {
        setLayers((prev) => ({ ...prev, showImage: !prev.showImage }));
      } else if (key === '2') {
        setLayers((prev) => ({ ...prev, showDetections: !prev.showDetections }));
      } else if (key === '3') {
        setLayers((prev) => ({ ...prev, showRiskGrid: !prev.showRiskGrid }));
      } else if (key === 'p') {
        setViewMode('2d');
        setToolMode((m) => (m === 'probe' ? 'select' : 'probe'));
        setRailTab('inspect');
      } else if (key === 'm') {
        setViewMode('2d');
        setToolMode((m) => (m === 'traverse' ? 'select' : 'traverse'));
        setRailTab('inspect');
      } else if (e.key === 'Escape') {
        setToolMode('select');
        setSelected(null);
        setStretchOpen(false);
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const detections = (results?.detections ?? []) as DetectionWithGeo[];
  const activeGrid = overrideGrid ?? results?.risk_grid ?? null;
  const activeLandingAdvice = landingAdviceOverride ?? results?.landing_advice ?? null;
  const activeProfile: ThresholdProfile =
    activeGrid?.threshold_profile ?? job?.threshold_profile ?? 'lander';
  const resolvedPreviewUrl = previewUrl ?? getImagePreviewUrl(imageMetadata.image_id);

  const safeTerrainPct = useMemo(() => {
    if (!activeGrid || activeGrid.cells.length === 0) return null;
    const safe = activeGrid.cells.filter((c) => c.class === 'safe').length;
    return (safe / activeGrid.cells.length) * 100;
  }, [activeGrid]);

  const recommendedZones = useMemo(() => {
    if (!activeGrid) return [];
    const resultFrame = activeGrid.coordinate_frame ?? imageMetadata.coordinate_frame;
    const { canvasFrame, affine } = resolveViewerFrame(imageMetadata, resultFrame);
    return recommendLandingZones(activeGrid, imageMetadata, canvasFrame, affine, detections);
  }, [activeGrid, imageMetadata, detections]);

  const autoSafeZonesActive = safeTerrainPct !== null && safeTerrainPct < 50;

  useEffect(() => {
    setLayers((prev) => ({ ...prev, showSafeZones: autoSafeZonesActive }));
  }, [autoSafeZonesActive, activeGrid]);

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

  const sortedDetections = useMemo(() => {
    const list = [...detections];
    if (detectionSort === 'size') {
      list.sort((a, b) => (b.estimated_size_m ?? -1) - (a.estimated_size_m ?? -1));
    } else {
      list.sort((a, b) => b.confidence - a.confidence);
    }
    return list;
  }, [detections, detectionSort]);

  const probeEval = useMemo(() => {
    if (!footprintProbe) return null;
    return evaluateLandingFootprint(
      footprintProbe.centerPx,
      footprintProbe.diameter,
      footprintProbe.unit,
      imageMetadata,
      detections,
      activeGrid,
    );
  }, [footprintProbe, imageMetadata, detections, activeGrid]);

  const avgGsd = gsdKnown
    ? (imageMetadata.gsd_x_m_per_px! + imageMetadata.gsd_y_m_per_px!) / 2
    : null;
  const corridorHalfWidthPx =
    toolUnit === 'm' && avgGsd ? corridorHalfWidth / avgGsd : corridorHalfWidth;

  const traverseEval = useMemo(() => {
    if (traverseWaypointsPx.length === 0) return null;
    return evaluateTraversePath(
      traverseWaypointsPx,
      corridorHalfWidth,
      toolUnit,
      imageMetadata,
      detections,
      activeGrid,
    );
  }, [traverseWaypointsPx, corridorHalfWidth, toolUnit, imageMetadata, detections, activeGrid]);

  function handleSelectFeature(feature: SelectedMapFeature) {
    setSelected(feature);
    if (feature) {
      setRailTab('inspect');
    }
  }

  function handlePlaceProbe(centerPx: [number, number]) {
    setFootprintProbe({
      centerPx,
      diameter: probeDiameter,
      unit: toolUnit,
    });
    setRailTab('inspect');
  }

  function handleScanClearestZone() {
    const centerPx = findClearestCandidateCenter(
      probeDiameter,
      toolUnit,
      imageMetadata,
      detections,
      activeGrid,
    );
    setViewMode('2d');
    setToolMode('probe');
    setFootprintProbe({
      centerPx,
      diameter: probeDiameter,
      unit: toolUnit,
    });
    setRailTab('inspect');
  }

  function handleAddTraverseWaypoint(ptPx: [number, number]) {
    setTraverseWaypointsPx((prev) => [...prev, ptPx]);
    setRailTab('inspect');
  }

  async function handleApplyThresholds(payload: ThresholdRecalcPayload) {
    if (!jobId) return;

    setIsUpdatingThresholds(true);
    setThresholdError(null);
    setThresholdSuccess(false);
    try {
      const updated = await updateJobThresholds(jobId, payload, apiBaseUrl);
      setOverrideGrid(updated.risk_grid);
      setLandingAdviceOverride(null);
      setSelectedCandidateId(null);
      setSelected(null);
      setThresholdSuccess(true);
      onRiskGridUpdated?.(updated.risk_grid);
    } catch (err) {
      setThresholdError(err instanceof Error ? err.message : 'Failed to recalculate thresholds.');
    } finally {
      setIsUpdatingThresholds(false);
    }
  }

  async function handleRunLandingConsensus(payload: LandingAdvisoryPayload) {
    if (!jobId) return;
    setIsRunningLandingAi(true);
    setLandingAiError(null);
    try {
      const advice = await requestLandingAdvice(jobId, payload, apiBaseUrl);
      setLandingAdviceOverride(advice);
      setLayers((prev) => ({ ...prev, showLandingZones: true }));
      const winner = advice.candidates.find((c) => c.candidate_id === advice.joint_winner_id);
      if (winner) {
        setSelectedCandidateId(winner.candidate_id);
        setViewMode('2d');
        setFootprintProbe({
          centerPx: winner.center_px,
          diameter: advice.pad_diameter,
          unit: advice.unit,
        });
      }
    } catch (err) {
      setLandingAiError(err instanceof Error ? err.message : 'Landing consensus analysis failed.');
    } finally {
      setIsRunningLandingAi(false);
    }
  }

  function handleSelectLandingCandidate(candidate: LandingCandidate) {
    setSelectedCandidateId(candidate.candidate_id);
    setRailTab('landing');
    setViewMode('2d');
    if (activeLandingAdvice) {
      setFootprintProbe({
        centerPx: candidate.center_px,
        diameter: activeLandingAdvice.pad_diameter,
        unit: activeLandingAdvice.unit,
      });
    }
  }

  const hasLunarTransform =
    imageMetadata.coordinate_frame === 'lunar_local_m' && imageMetadata.image_to_lunar !== null;

  const isAdjusted =
    imageAdjustments.contrast !== 100 ||
    imageAdjustments.brightness !== 100 ||
    imageAdjustments.invert;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_370px] gap-4 items-start">
      {/* Primary Map / 3D Canvas Column */}
      <div className="flex flex-col gap-2 min-w-0">
        {/* Map & Tool Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* 2D / 3D Switch */}
            <div
              className="inline-flex p-0.5 rounded bg-[var(--ms-bg-surface)] border border-[var(--ms-border-subtle)]"
              role="tablist"
              aria-label="Map view mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === '2d'}
                onClick={() => setViewMode('2d')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[3px] transition-colors cursor-pointer ${
                  viewMode === '2d'
                    ? 'bg-[var(--ms-bg-elevated)] text-[#efece3] border border-[var(--ms-border-strong)]'
                    : 'text-[#a8a498] hover:text-[#efece3] border border-transparent'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>2D Map</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === '3d'}
                onClick={() => setViewMode('3d')}
                title={
                  elevationData
                    ? 'View terrain using DEM elevation data'
                    : '3D surface relief from image luminance (no DEM attached)'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[3px] transition-colors cursor-pointer ${
                  viewMode === '3d'
                    ? 'bg-[var(--ms-bg-elevated)] text-[#efece3] border border-[var(--ms-border-strong)]'
                    : 'text-[#a8a498] hover:text-[#efece3] border border-transparent'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>{elevationData ? '3D Terrain' : '3D Surface'}</span>
              </button>
            </div>

            {/* Interactive 2D Tools */}
            {viewMode === '2d' && (
              <div
                className="inline-flex p-0.5 rounded bg-[var(--ms-bg-surface)] border border-[var(--ms-border-subtle)]"
                role="toolbar"
                aria-label="Map screening tools"
              >
                <button
                  type="button"
                  onClick={() => setToolMode('select')}
                  title="Inspect features (Esc)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-[3px] cursor-pointer ${
                    toolMode === 'select'
                      ? 'bg-[var(--ms-bg-elevated)] text-[#efece3] border border-[var(--ms-border-strong)]'
                      : 'text-[#a8a498] hover:text-[#efece3] border border-transparent'
                  }`}
                >
                  <MousePointer className="w-3 h-3" />
                  <span>Select</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('probe');
                    setRailTab('inspect');
                  }}
                  title="Landing footprint probe (P)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-[3px] cursor-pointer ${
                    toolMode === 'probe'
                      ? 'bg-[var(--ms-bg-elevated)] text-[var(--ms-accent)] border border-[var(--ms-accent)]/60'
                      : 'text-[#a8a498] hover:text-[#efece3] border border-transparent'
                  }`}
                >
                  <Target className="w-3 h-3" />
                  <span>Probe</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('traverse');
                    setRailTab('inspect');
                  }}
                  title="Rover traverse corridor (M)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-[3px] cursor-pointer ${
                    toolMode === 'traverse'
                      ? 'bg-[var(--ms-bg-elevated)] text-[var(--ms-accent)] border border-[var(--ms-accent)]/60'
                      : 'text-[#a8a498] hover:text-[#efece3] border border-transparent'
                  }`}
                >
                  <Route className="w-3 h-3" />
                  <span>Traverse</span>
                </button>
              </div>
            )}

            {viewMode === '2d' && results && (
              <button
                type="button"
                onClick={() => {
                  setToolMode('select');
                  setRailTab('landing');
                }}
                title="Open Joint ML + Gemini Landing Zone Advisor"
                className={`ms-btn-secondary text-xs py-1 px-2.5 ${
                  railTab === 'landing'
                    ? 'border-[var(--ms-accent)] text-[var(--ms-accent)]'
                    : ''
                }`}
              >
                <Sparkles className="w-3 h-3 text-[var(--ms-accent)]" />
                <span>Landing AI</span>
              </button>
            )}

            {viewMode === '2d' && toolMode === 'probe' && (
              <div className="inline-flex items-center gap-1.5 text-xs">
                <select
                  value={probeDiameter}
                  onChange={(e) => {
                    const nextD = Number(e.target.value);
                    setProbeDiameter(nextD);
                    setFootprintProbe((prev) => (prev ? { ...prev, diameter: nextD } : prev));
                  }}
                  aria-label="Footprint diameter"
                  className="ms-input py-1 px-2 text-xs font-mono w-auto"
                >
                  {gsdKnown ? (
                    <>
                      <option value={15}>Ø 15 m pad</option>
                      <option value={25}>Ø 25 m pad</option>
                      <option value={50}>Ø 50 m pad</option>
                      <option value={100}>Ø 100 m pad</option>
                    </>
                  ) : (
                    <>
                      <option value={48}>Ø 48 px</option>
                      <option value={96}>Ø 96 px</option>
                      <option value={160}>Ø 160 px</option>
                    </>
                  )}
                </select>
                <button
                  type="button"
                  onClick={handleScanClearestZone}
                  className="ms-btn-secondary text-xs py-1 px-2"
                  title="Find candidate center with lowest hazard score"
                >
                  Scan Clearest
                </button>
              </div>
            )}

            {viewMode === '2d' && toolMode === 'traverse' && (
              <div className="inline-flex items-center gap-1.5 text-xs">
                <select
                  value={corridorHalfWidth}
                  onChange={(e) => setCorridorHalfWidth(Number(e.target.value))}
                  aria-label="Traverse corridor half-width"
                  className="ms-input py-1 px-2 text-xs font-mono w-auto"
                >
                  {gsdKnown ? (
                    <>
                      <option value={2.5}>±2.5 m corridor</option>
                      <option value={5}>±5 m corridor</option>
                      <option value={10}>±10 m corridor</option>
                    </>
                  ) : (
                    <>
                      <option value={12}>±12 px corridor</option>
                      <option value={24}>±24 px corridor</option>
                      <option value={48}>±48 px corridor</option>
                    </>
                  )}
                </select>
                {traverseWaypointsPx.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setTraverseWaypointsPx((p) => p.slice(0, -1))}
                      className="ms-btn-secondary text-xs py-1 px-2"
                      title="Remove last waypoint"
                    >
                      <Undo2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTraverseWaypointsPx([])}
                      className="ms-btn-secondary text-xs py-1 px-2"
                      title="Clear traverse path"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Right Toolbar: Image Stretch + Shortcuts */}
          <div className="relative flex items-center gap-1.5">
            {viewMode === '2d' && (
              <button
                type="button"
                onClick={() => {
                  setStretchOpen((v) => !v);
                  setShortcutsOpen(false);
                }}
                className={`ms-btn-secondary text-xs py-1 px-2.5 ${
                  isAdjusted ? 'border-[var(--ms-accent)] text-[var(--ms-accent)]' : ''
                }`}
              >
                <SunMedium className="w-3.5 h-3.5" />
                <span>Stretch</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShortcutsOpen((v) => !v);
                setStretchOpen(false);
              }}
              className="ms-btn-secondary text-xs py-1 px-2"
              title="Keyboard shortcuts"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>

            {stretchOpen && (
              <div className="absolute right-0 top-9 z-[500] w-64 ms-panel p-3 shadow-xl border-[var(--ms-border-strong)] flex flex-col gap-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#efece3]">NAC Raster Stretch</span>
                  <button
                    type="button"
                    onClick={() => setImageAdjustments(DEFAULT_ADJUSTMENTS)}
                    className="ms-btn-ghost text-[11px]"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </button>
                </div>
                <label className="flex flex-col gap-1 text-[11px] text-[#a8a498]">
                  <div className="flex justify-between">
                    <span>Contrast</span>
                    <span className="font-mono tabular-nums">{imageAdjustments.contrast}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={240}
                    step={5}
                    value={imageAdjustments.contrast}
                    onChange={(e) =>
                      setImageAdjustments((prev) => ({
                        ...prev,
                        contrast: Number(e.target.value),
                      }))
                    }
                    className="accent-[#d9905b]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[#a8a498]">
                  <div className="flex justify-between">
                    <span>Brightness</span>
                    <span className="font-mono tabular-nums">{imageAdjustments.brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={160}
                    step={5}
                    value={imageAdjustments.brightness}
                    onChange={(e) =>
                      setImageAdjustments((prev) => ({
                        ...prev,
                        brightness: Number(e.target.value),
                      }))
                    }
                    className="accent-[#d9905b]"
                  />
                </label>
                <label className="flex items-center justify-between text-[11px] text-[#efece3] cursor-pointer pt-1">
                  <span>Invert grayscale</span>
                  <input
                    type="checkbox"
                    checked={imageAdjustments.invert}
                    onChange={(e) =>
                      setImageAdjustments((prev) => ({ ...prev, invert: e.target.checked }))
                    }
                    className="accent-[#d9905b]"
                  />
                </label>
              </div>
            )}

            {shortcutsOpen && (
              <div className="absolute right-0 top-9 z-[500] w-60 ms-panel p-3 shadow-xl border-[var(--ms-border-strong)] flex flex-col gap-1.5 text-[11px]">
                <div className="font-semibold text-[#efece3] pb-1 border-b border-[var(--ms-border-subtle)]">
                  Keyboard Shortcuts
                </div>
                <div className="flex justify-between text-[#a8a498]">
                  <span>Fit image</span>
                  <kbd className="font-mono text-[#efece3]">F</kbd>
                </div>
                <div className="flex justify-between text-[#a8a498]">
                  <span>Toggle NAC / Boxes / Grid</span>
                  <kbd className="font-mono text-[#efece3]">1 / 2 / 3</kbd>
                </div>
                <div className="flex justify-between text-[#a8a498]">
                  <span>Landing Footprint Probe</span>
                  <kbd className="font-mono text-[#efece3]">P</kbd>
                </div>
                <div className="flex justify-between text-[#a8a498]">
                  <span>Rover Traverse Path</span>
                  <kbd className="font-mono text-[#efece3]">M</kbd>
                </div>
                <div className="flex justify-between text-[#a8a498]">
                  <span>Clear selection / tool</span>
                  <kbd className="font-mono text-[#efece3]">Esc</kbd>
                </div>
              </div>
            )}
          </div>
        </div>

        {viewMode === '2d' ? (
          <LeafletMapCanvas
            imageMetadata={imageMetadata}
            previewUrl={resolvedPreviewUrl}
            detections={detections}
            riskGrid={activeGrid}
            layers={layers}
            selected={selected}
            hoveredDetectionId={hoveredDetectionId}
            toolMode={toolMode}
            footprintProbe={footprintProbe}
            traverseWaypointsPx={traverseWaypointsPx}
            traverseCorridorHalfWidthPx={corridorHalfWidthPx}
            landingCandidates={activeLandingAdvice?.candidates ?? []}
            selectedCandidateId={selectedCandidateId}
            landingZones={layers.showSafeZones ? recommendedZones : []}
            imageAdjustments={imageAdjustments}
            fitSignal={fitSignal}
            onSelect={handleSelectFeature}
            onPlaceProbe={handlePlaceProbe}
            onAddTraverseWaypoint={handleAddTraverseWaypoint}
            onSelectLandingCandidate={handleSelectLandingCandidate}
          />
        ) : (
          <Suspense
            fallback={
              <div className="ms-panel p-8 text-center text-xs text-[#a8a498]">
                Loading 3D context…
              </div>
            }
          >
            <TerrainContext3D
              imageMetadata={imageMetadata}
              previewUrl={resolvedPreviewUrl}
              detections={detections}
              riskGrid={activeGrid}
              elevationData={elevationData}
            />
          </Suspense>
        )}
      </div>

      {/* Unified Right Workbench Rail */}
      <aside className="ms-panel flex flex-col overflow-hidden" aria-label="Analysis controls and inspector">
        <div
          className="grid grid-cols-6 border-b border-[var(--ms-border-subtle)] bg-[var(--ms-bg-well)]"
          role="tablist"
          aria-label="Workbench panels"
        >
          {(
            [
              { id: 'inspect', label: 'Inspect', icon: Crosshair },
              { id: 'landing', label: 'Landing', icon: Sparkles },
              { id: 'stats', label: 'Stats', icon: BarChart3 },
              { id: 'layers', label: 'Layers', icon: Layers },
              { id: 'thresholds', label: 'Rules', icon: Sliders },
              { id: 'info', label: 'Info', icon: Info },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = railTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRailTab(id)}
                className={`flex items-center justify-center gap-1 py-2.5 px-1 text-[10.5px] font-medium border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--ms-accent)] text-[#efece3] bg-[var(--ms-bg-surface)]'
                    : 'border-transparent text-[#a8a498] hover:text-[#efece3]'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-3.5 flex flex-col gap-3.5 xl:max-h-[calc(100vh-205px)] xl:overflow-y-auto">
          {railTab === 'inspect' && (
            <>
              {/* Active Landing Probe Summary */}
              {probeEval && (
                <div className="ms-well p-3 border-[#d9905b]/45 flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--ms-border-subtle)]">
                    <div className="flex items-center gap-1.5 font-semibold text-[#efece3]">
                      <Target className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                      <span>Footprint Probe ({probeEval.diameterLabel})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFootprintProbe(null)}
                      className="ms-btn-ghost text-[11px]"
                    >
                      Clear
                    </button>
                  </div>

                  <dl className="grid grid-cols-2 gap-y-1 gap-x-2 text-[11px] tabular-nums">
                    <dt className="text-[#737067]">Center (px)</dt>
                    <dd className="font-mono text-right text-[#efece3]">
                      {probeEval.centerPx[0].toFixed(0)}, {probeEval.centerPx[1].toFixed(0)}
                    </dd>
                    {probeEval.centerLunar && (
                      <>
                        <dt className="text-[#737067]">Lunar (m)</dt>
                        <dd className="font-mono text-right text-[#efece3]">
                          {probeEval.centerLunar[0].toFixed(1)}, {probeEval.centerLunar[1].toFixed(1)}
                        </dd>
                      </>
                    )}
                    <dt className="text-[#737067]">Boulders Enclosed</dt>
                    <dd className="font-mono text-right text-[#efece3]">
                      {probeEval.bouldersInside.length}
                    </dd>
                    <dt className="text-[#737067]">Max Boulder</dt>
                    <dd className="font-mono text-right text-[#efece3]">
                      {probeEval.maxBoulderSizeM !== null
                        ? `${probeEval.maxBoulderSizeM.toFixed(2)} m`
                        : 'N/A'}
                    </dd>
                    <dt className="text-[#737067]">Worst Intersecting Cell</dt>
                    <dd className="font-mono text-right uppercase font-semibold text-[#efece3]">
                      {probeEval.worstClass ?? 'none'}
                    </dd>
                  </dl>

                  {probeEval.uncertaintyWarning && (
                    <p className="text-[10px] text-[#e3b35c] leading-relaxed">
                      {probeEval.uncertaintyWarning}
                    </p>
                  )}
                </div>
              )}

              {/* Active Traverse Corridor Summary */}
              {traverseEval && (
                <div className="ms-well p-3 border-[#d9905b]/45 flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--ms-border-subtle)]">
                    <div className="flex items-center gap-1.5 font-semibold text-[#efece3]">
                      <Route className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                      <span>Traverse Corridor ({traverseEval.corridorLabel})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTraverseWaypointsPx([])}
                      className="ms-btn-ghost text-[11px]"
                    >
                      Clear
                    </button>
                  </div>

                  {traverseEval.waypointsPx.length < 2 ? (
                    <p className="text-[11px] text-[#a8a498]">
                      WP-1 placed. Click another point on the map to measure path distance and
                      corridor hazards.
                    </p>
                  ) : (
                    <dl className="grid grid-cols-2 gap-y-1 gap-x-2 text-[11px] tabular-nums">
                      <dt className="text-[#737067]">Waypoints / Legs</dt>
                      <dd className="font-mono text-right text-[#efece3]">
                        {traverseEval.waypointsPx.length} / {traverseEval.segments.length}
                      </dd>
                      <dt className="text-[#737067]">Total Distance</dt>
                      <dd className="font-mono text-right text-[#efece3]">
                        {traverseEval.totalLengthM !== null
                          ? `${traverseEval.totalLengthM.toFixed(1)} m`
                          : `${traverseEval.totalLengthPx.toFixed(0)} px`}
                      </dd>
                      <dt className="text-[#737067]">Corridor Boulders</dt>
                      <dd className="font-mono text-right text-[#efece3]">
                        {traverseEval.bouldersInCorridor.length}
                      </dd>
                      <dt className="text-[#737067]">Unsafe / Caution Cells</dt>
                      <dd className="font-mono text-right text-[#efece3]">
                        {traverseEval.cellCounts.unsafe} / {traverseEval.cellCounts.caution}
                      </dd>
                    </dl>
                  )}
                </div>
              )}

              <InspectionPanel
                selected={selected}
                onClear={() => setSelected(null)}
                activeProfile={activeProfile}
                riskGrid={activeGrid}
                imageMetadata={imageMetadata}
              />

              <div className="border-t border-[var(--ms-border-subtle)] pt-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#efece3] tabular-nums">
                    Candidates ({detections.length})
                  </span>
                  {detections.length > 1 && (
                    <div className="inline-flex rounded border border-[var(--ms-border-subtle)] bg-[var(--ms-bg-well)] p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setDetectionSort('confidence')}
                        className={`px-1.5 py-0.5 rounded-[2px] cursor-pointer ${
                          detectionSort === 'confidence'
                            ? 'bg-[var(--ms-bg-elevated)] text-[#efece3]'
                            : 'text-[#737067]'
                        }`}
                      >
                        Conf
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetectionSort('size')}
                        className={`px-1.5 py-0.5 rounded-[2px] cursor-pointer ${
                          detectionSort === 'size'
                            ? 'bg-[var(--ms-bg-elevated)] text-[#efece3]'
                            : 'text-[#737067]'
                        }`}
                      >
                        Size
                      </button>
                    </div>
                  )}
                </div>

                {detections.length === 0 ? (
                  <p className="text-[11px] text-[#737067]">
                    {results
                      ? 'Zero boulder detections returned for this run.'
                      : 'Run screening to populate candidate boulders.'}
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-0.5">
                    {sortedDetections.map((det) => {
                      const isSelected =
                        selected?.kind === 'detection' &&
                        selected.detection.detection_id === det.detection_id;
                      return (
                        <button
                          key={det.detection_id}
                          type="button"
                          onMouseEnter={() => setHoveredDetectionId(det.detection_id)}
                          onMouseLeave={() => setHoveredDetectionId(null)}
                          onClick={() => setSelected({ kind: 'detection', detection: det })}
                          className={`text-left px-2.5 py-2 rounded border text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--ms-bg-elevated)] border-[var(--ms-accent)] text-[#efece3]'
                              : 'bg-[var(--ms-bg-well)] border-[var(--ms-border-subtle)] text-[#a8a498] hover:border-[var(--ms-border-strong)] hover:text-[#efece3]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                            <span className="text-[11px] text-[#4cc9f0] truncate">
                              {det.detection_id}
                            </span>
                            <span className="text-[11px] font-semibold text-[#efece3]">
                              {(det.confidence * 100).toFixed(0)}%
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-[#737067] font-mono tabular-nums">
                            <span>
                              {det.estimated_size_m !== null
                                ? `~${det.estimated_size_m.toFixed(2)} m`
                                : 'Size N/A'}
                            </span>
                            <span>
                              ({det.position.x.toFixed(0)}, {det.position.y.toFixed(0)}){' '}
                              {det.position.frame === 'lunar_local_m' ? 'm' : 'px'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {railTab === 'landing' && (
            <LandingAdvisorPanel
              disabled={!results || !jobId}
              gsdKnown={gsdKnown}
              defaultPadDiameter={probeDiameter}
              geminiStatus={geminiStatus}
              advice={activeLandingAdvice}
              selectedCandidateId={selectedCandidateId}
              isLoading={isRunningLandingAi}
              error={landingAiError ?? results?.landing_advice_error?.message ?? null}
              onRunConsensus={(payload) => void handleRunLandingConsensus(payload)}
              onSelectCandidate={handleSelectLandingCandidate}
            />
          )}

          {railTab === 'stats' && (
            <AnalyticsPanel
              detections={detections}
              riskGrid={activeGrid}
              thresholds={results?.thresholds ?? job?.thresholds}
              onSelectDetection={(det) => {
                setSelected({ kind: 'detection', detection: det });
                setRailTab('inspect');
              }}
            />
          )}

          {railTab === 'layers' && (
            <LayerControls
              layers={layers}
              onChange={setLayers}
              detectionCount={detections.length}
              cellCount={activeGrid?.cells.length ?? 0}
              landingCandidateCount={activeLandingAdvice?.candidates.length ?? 0}
              safeZoneCount={recommendedZones.length}
              autoSafeZonesActive={autoSafeZonesActive}
              classCounts={classCounts}
            />
          )}

          {railTab === 'thresholds' && (
            <ThresholdControlsPanel
              activeProfile={activeProfile}
              currentThresholds={results?.thresholds ?? job?.thresholds}
              disabled={!results || !jobId}
              isUpdating={isUpdatingThresholds}
              updateError={thresholdError}
              updateSuccess={thresholdSuccess}
              onApply={(payload) => void handleApplyThresholds(payload)}
            />
          )}

          {railTab === 'info' && (
            <div className="flex flex-col gap-3.5 text-xs">
              <div className="ms-well p-3 flex flex-col gap-2">
                <div className="font-semibold text-[#efece3]">Scene Metadata</div>
                <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 tabular-nums">
                  <dt className="text-[#737067]">Source ID</dt>
                  <dd className="font-mono text-right text-[#efece3] truncate">
                    {imageMetadata.source_image_id}
                  </dd>
                  <dt className="text-[#737067]">Dimensions</dt>
                  <dd className="font-mono text-right text-[#efece3]">
                    {imageMetadata.width_px} × {imageMetadata.height_px} px
                  </dd>
                  <dt className="text-[#737067]">GSD X / Y</dt>
                  <dd className="font-mono text-right text-[#efece3]">
                    {imageMetadata.gsd_x_m_per_px !== null && imageMetadata.gsd_y_m_per_px !== null
                      ? `${imageMetadata.gsd_x_m_per_px} / ${imageMetadata.gsd_y_m_per_px} m/px`
                      : 'Not provided'}
                  </dd>
                  <dt className="text-[#737067]">Coverage</dt>
                  <dd className="font-mono text-right text-[#efece3] capitalize">
                    {imageMetadata.coverage}
                  </dd>
                  <dt className="text-[#737067]">Frame</dt>
                  <dd className="font-mono text-right text-[#efece3]">
                    {hasLunarTransform ? 'lunar_local_m' : 'image_px'}
                  </dd>
                </dl>
              </div>

              <div className="ms-well p-3 flex flex-col gap-2">
                <div className="font-semibold text-[#efece3]">Screening Run</div>

                {!job && (
                  <p className="text-[11px] text-[#737067]">
                    No screening job has run for this scene. Return to Workspace to launch a run.
                  </p>
                )}

                {job && (job.status === 'queued' || job.status === 'running') && (
                  <div className="flex items-center gap-2 text-[#e3b35c]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>
                      Job {job.status} ({job.stage ?? 'pending'})…
                    </span>
                  </div>
                )}

                {job && job.status === 'failed' && (
                  <div
                    role="alert"
                    className="text-[11px] text-[#f2b5ae] bg-[#2a1513] border border-[#dc685c]/40 rounded p-2"
                  >
                    {job.error ?? 'Job failed.'}
                  </div>
                )}

                {job && job.status === 'completed' && isLoadingResults && (
                  <div className="flex items-center gap-2 text-[#a8a498]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ms-accent)]" />
                    <span>Loading results…</span>
                  </div>
                )}

                {resultsError && (
                  <div role="alert" className="flex flex-col gap-2 text-[#f2b5ae]">
                    <span>{resultsError}</span>
                    {onRetryResults && (
                      <button
                        type="button"
                        onClick={onRetryResults}
                        className="ms-btn-secondary text-xs self-start py-1 px-2.5"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                )}

                {results && (
                  <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 tabular-nums">
                    <dt className="text-[#737067]">Job ID</dt>
                    <dd className="font-mono text-right text-[#efece3] truncate">
                      {job?.job_id ?? results.job_id}
                    </dd>
                    <dt className="text-[#737067]">Detections</dt>
                    <dd className="font-mono text-right text-[#efece3]">
                      {results.detections.length}
                    </dd>
                    <dt className="text-[#737067]">RiskGrid Cells</dt>
                    <dd className="font-mono text-right text-[#efece3]">
                      {results.risk_grid.cells.length}
                    </dd>
                    <dt className="text-[#737067]">Cell Size</dt>
                    <dd className="font-mono text-right text-[#efece3]">
                      {results.risk_grid.cell_size_m} m
                    </dd>
                    <dt className="text-[#737067]">Model</dt>
                    <dd className="font-mono text-right text-[#a8a498] truncate">
                      {results.model_version ?? results.model_status ?? 'configured'}
                    </dd>
                  </dl>
                )}

                {results?.georeferencing_summary?.notice && (
                  <p className="text-[11px] text-[#a8a498] border-t border-[var(--ms-border-subtle)] pt-2">
                    {results.georeferencing_summary.notice}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
