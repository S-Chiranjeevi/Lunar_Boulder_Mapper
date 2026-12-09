import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  LeafletMapCanvas,
  LunarObservatory3D,
  NavigationGuideCard,
  SAMPLE_LUNAR_TILES,
  downloadScreeningReport,
  generateSampleLunarTile,
  updateJobThresholds,
  type DetectionWithGeo,
  type MapLayerState,
  type SampleTileSpec,
  type SelectedMapFeature,
} from '../features/map';
import {
  ApiError,
  buildApiEndpoint,
  formatBackendError,
  getApiBaseUrl,
  getImagePreviewUrl,
  getJobResults,
  getJobStatus,
  isAbortError,
  listImages,
  setApiBaseUrl,
  startProcessingJob,
  uploadImage,
} from './api/client';
import { DEMO_NAC_ASSET, DemoScenePanel } from './components/DemoScenePanel';
import { FloatingTargetBar, type ConsoleCanvasMode } from './components/FloatingTargetBar';
import { LunarCoverHero } from './components/LunarCoverHero';
import { ShellHeader } from './components/ShellHeader';
import { TacticalDrawer, type DrawerTab } from './components/TacticalDrawer';
import {
  ILLUSTRATIVE_PROFILES,
  type ImageMetadata,
  type ImageUploadResponse,
  type JobResultsResponse,
  type JobStatusResponse,
  type ThresholdConfig,
  type ThresholdProfile,
} from './types/contracts';

export function App() {
  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(() => getApiBaseUrl());
  const [apiConnected, setApiConnected] = useState<boolean | null>(null);

  const [images, setImages] = useState<ImageMetadata[]>([]);
  const [imagesLoading, setImagesLoading] = useState(true);

  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});
  const [localFiles, setLocalFiles] = useState<Record<string, File>>({});
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_LUNAR_TILES[0].id);

  const [showCover, setShowCover] = useState(true);
  const [canvasMode, setCanvasMode] = useState<ConsoleCanvasMode>('orbit3d');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [navGuideOpen, setNavGuideOpen] = useState(true);
  const [demoPanelOpen, setDemoPanelOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedProfile, setSelectedProfile] = useState<ThresholdProfile>('lander');
  const [thresholds, setThresholds] = useState<ThresholdConfig>(
    () => ILLUSTRATIVE_PROFILES.lander.defaults,
  );

  const [selectedFeature, setSelectedFeature] = useState<SelectedMapFeature>(null);
  const [layers, setLayers] = useState<MapLayerState>({
    showImage: true,
    imageOpacity: 1,
    showDetections: true,
    minDetectionConfidence: 0.25,
    showRiskGrid: true,
    riskOpacity: 0.42,
    visibleRiskClasses: {
      safe: true,
      caution: true,
      unsafe: true,
      uncertain: true,
    },
  });

  const [isStartingJob, setIsStartingJob] = useState(false);
  const [jobStartError, setJobStartError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<JobStatusResponse | null>(null);

  const [results, setResults] = useState<JobResultsResponse | null>(null);
  const [verdictDismissed, setVerdictDismissed] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [recalcError, setRecalcError] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  const refreshImages = useCallback(async () => {
    setImagesLoading(true);
    try {
      const loaded = await listImages();
      setApiConnected(true);
      setImages((prev) => {
        const localOnly = prev.filter(
          (item) => item.image_id.endsWith('_local') || item.image_id.endsWith('_sample'),
        );
        const merged = [...loaded];
        for (const loc of localOnly) {
          if (!merged.some((m) => m.image_id === loc.image_id)) {
            merged.push(loc);
          }
        }
        return merged;
      });
      setSelectedImageId((prev) => prev ?? loaded[0]?.image_id ?? null);
    } catch {
      setApiConnected(false);
    } finally {
      setImagesLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshImages();
  }, [refreshImages]);

  const handleSelectSampleTarget = useCallback(
    async (spec: SampleTileSpec, open2D = false) => {
      setActiveSampleId(spec.id);
      const sample = await generateSampleLunarTile(spec);
      setLocalPreviews((prev) => ({ ...prev, [sample.metadata.image_id]: sample.previewUrl }));
      setLocalFiles((prev) => ({ ...prev, [sample.metadata.image_id]: sample.file }));
      setImages((prev) => {
        const filtered = prev.filter((item) => item.image_id !== sample.metadata.image_id);
        return [sample.metadata, ...filtered];
      });
      setSelectedImageId(sample.metadata.image_id);
      setActiveJob(null);
      setResults(null);
      setJobStartError(null);
      setSelectedFeature(null);
      if (open2D) {
        setCanvasMode('map2d');
      }
    },
    [],
  );

  // Preload first lunar sample raster in the background so 3D Surface / 2D Map are 1 click away
  useEffect(() => {
    if (!selectedImageId && SAMPLE_LUNAR_TILES[0]) {
      void handleSelectSampleTarget(SAMPLE_LUNAR_TILES[0], false);
    }
  }, [selectedImageId, handleSelectSampleTarget]);

  const cycleTarget = useCallback(
    (delta: number) => {
      const currentIdx = SAMPLE_LUNAR_TILES.findIndex((s) => s.id === activeSampleId);
      const baseIdx = currentIdx >= 0 ? currentIdx : 0;
      const nextIdx = (baseIdx + delta + SAMPLE_LUNAR_TILES.length) % SAMPLE_LUNAR_TILES.length;
      void handleSelectSampleTarget(SAMPLE_LUNAR_TILES[nextIdx], false);
    },
    [activeSampleId, handleSelectSampleTarget],
  );

  // Keyboard shortcuts (Ctrl+K Search, [ / ] Cycle Scenes, M Toggle 2D/3D, ? Nav Guide, Esc Close)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
        else if (demoPanelOpen) setDemoPanelOpen(false);
        else if (selectedFeature) setSelectedFeature(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === '[') cycleTarget(-1);
      else if (e.key === ']') cycleTarget(1);
      else if (e.key.toLowerCase() === 'm') {
        setCanvasMode((prev) => (prev === 'map2d' ? 'orbit3d' : 'map2d'));
      } else if (e.key === '?') {
        setNavGuideOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleTarget, demoPanelOpen, searchOpen, selectedFeature]);

  function handleSaveApiBaseUrl(url: string) {
    const updated = setApiBaseUrl(url);
    setApiBaseUrlState(updated);
    void refreshImages();
  }

  function handleSelectProfile(profile: ThresholdProfile) {
    setSelectedProfile(profile);
    if (profile !== 'custom') {
      setThresholds(ILLUSTRATIVE_PROFILES[profile].defaults);
    }
  }

  function handleChangeThresholds(next: ThresholdConfig) {
    setSelectedProfile('custom');
    setThresholds(next);
  }

  const fetchResults = useCallback(async (jobId: string, signal?: AbortSignal) => {
    try {
      const payload = await getJobResults(jobId, signal);
      setResults(payload);
      setVerdictDismissed(false);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setJobStartError(
        err instanceof ApiError ? err.message : 'Failed to fetch screening results.',
      );
    }
  }, []);

  const pollJobOnce = useCallback(
    async (jobId: string, signal?: AbortSignal) => {
      try {
        const status = await getJobStatus(jobId, signal);
        if (signal?.aborted) return false;
        setActiveJob(status);
        if (status.status === 'completed') {
          void fetchResults(jobId, signal);
          return false;
        }
        if (status.status === 'failed') {
          if (status.error) {
            setJobStartError(formatBackendError(status.error).summary);
          }
          return false;
        }
        return true;
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return false;
        return false;
      }
    },
    [fetchResults],
  );

  useEffect(() => {
    if (!activeJob) return;
    if (activeJob.status === 'completed' || activeJob.status === 'failed') return;

    let cancelled = false;
    const scheduleNext = () => {
      pollTimerRef.current = window.setTimeout(async () => {
        if (cancelled) return;
        const shouldContinue = await pollJobOnce(
          activeJob.job_id,
          scanAbortRef.current?.signal,
        );
        if (!cancelled && shouldContinue) scheduleNext();
      }, 1000);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    };
  }, [activeJob?.job_id, activeJob?.status, pollJobOnce]);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
    };
  }, []);

  const handleCancelScan = useCallback(() => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setIsStartingJob(false);
    setActiveJob(null);
    setJobStartError(null);
  }, []);

  function handleUploaded(response: ImageUploadResponse) {
    setApiConnected(true);
    setImages((prev) => {
      const filtered = prev.filter((item) => item.image_id !== response.metadata.image_id);
      return [response.metadata, ...filtered];
    });
    setSelectedImageId(response.metadata.image_id);
    setActiveJob(null);
    setResults(null);
    setJobStartError(null);
    setSelectedFeature(null);
  }

  function handleLocalRasterLoaded(metadata: ImageMetadata, previewUrl: string, file?: File) {
    setLocalPreviews((prev) => ({ ...prev, [metadata.image_id]: previewUrl }));
    if (file) {
      setLocalFiles((prev) => ({ ...prev, [metadata.image_id]: file }));
    }
    setImages((prev) => {
      const filtered = prev.filter((item) => item.image_id !== metadata.image_id);
      return [metadata, ...filtered];
    });
    setSelectedImageId(metadata.image_id);
    if (SAMPLE_LUNAR_TILES.some((s) => s.id === metadata.image_id)) {
      setActiveSampleId(metadata.image_id);
    }
    setActiveJob(null);
    setResults(null);
    setJobStartError(null);
    setSelectedFeature(null);
  }

  async function handleStartJob() {
    if (!selectedImageId) return;
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setIsStartingJob(true);
    setJobStartError(null);
    setResults(null);
    setSelectedFeature(null);

    try {
      let targetImageId = selectedImageId;
      const sampleSpec = SAMPLE_LUNAR_TILES.find((s) => s.id === selectedImageId);
      const localFile = localFiles[selectedImageId];

      // Auto-upload browser-only sample or local rasters to FastAPI before starting a job.
      if (sampleSpec || selectedImageId.endsWith('_sample') || selectedImageId.endsWith('_local')) {
        const currentMeta = images.find((img) => img.image_id === selectedImageId);
        let fileToUpload = localFile;
        let metaToUpload = currentMeta;
        if (!fileToUpload && sampleSpec) {
          const generated = await generateSampleLunarTile(sampleSpec);
          fileToUpload = generated.file;
          metaToUpload = generated.metadata;
        }
        if (fileToUpload) {
          const uploaded = await uploadImage(
            {
              file: fileToUpload,
              sourceImageId: metaToUpload?.source_image_id,
              gsdXMPerPx:
                metaToUpload?.gsd_x_m_per_px !== null && metaToUpload?.gsd_x_m_per_px !== undefined
                  ? String(metaToUpload.gsd_x_m_per_px)
                  : undefined,
              gsdYMPerPx:
                metaToUpload?.gsd_y_m_per_px !== null && metaToUpload?.gsd_y_m_per_px !== undefined
                  ? String(metaToUpload.gsd_y_m_per_px)
                  : undefined,
              coverage: metaToUpload?.coverage,
            },
            controller.signal,
          );
          if (controller.signal.aborted) return;
          handleUploaded(uploaded);
          targetImageId = uploaded.metadata.image_id;
        }
      }

      const created = await startProcessingJob(
        {
          image_id: targetImageId,
          threshold_profile: selectedProfile,
          thresholds: selectedProfile === 'custom' ? thresholds : undefined,
          confidence_threshold: layers.minDetectionConfidence,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setActiveJob({
        job_id: created.job_id,
        image_id: created.image_id,
        status: created.status,
        threshold_profile: created.threshold_profile ?? selectedProfile,
      });
      void pollJobOnce(created.job_id, controller.signal);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        return;
      }
      const isUnreachable =
        err instanceof ApiError &&
        (err.status === 0 ||
          err.kind === 'invalid_response' ||
          (err.status === 404 && !err.code) ||
          (err.status >= 500 && !err.code));
      setJobStartError(
        err instanceof ApiError
          ? isUnreachable
            ? 'Backend API not reachable — connect FastAPI to run YOLO detection.'
            : err.message
          : 'Failed to submit screening job.',
      );
      setDrawerTab('input');
    } finally {
      if (scanAbortRef.current === controller) {
        setIsStartingJob(false);
      }
    }
  }

  async function handleRecalculateRiskGrid() {
    const jobId = results?.job_id ?? activeJob?.job_id;
    if (!jobId) return;

    setIsRecalculating(true);
    setRecalcError(null);
    try {
      const updated = await updateJobThresholds(
        jobId,
        {
          threshold_profile: selectedProfile,
          thresholds: {
            cell_size_m: thresholds.cell_size_m,
            caution_boulder_size_m: thresholds.caution_boulder_size_m,
            unsafe_boulder_size_m: thresholds.unsafe_boulder_size_m,
            caution_boulder_count: thresholds.caution_boulder_count,
            unsafe_boulder_count: thresholds.unsafe_boulder_count,
            min_valid_coverage: thresholds.min_cell_coverage,
          },
        },
        buildApiEndpoint('/api'),
      );
      setResults((prev) => (prev ? { ...prev, risk_grid: updated.risk_grid } : prev));
      setVerdictDismissed(false);
      setSelectedFeature(null);
    } catch (err) {
      setRecalcError(err instanceof Error ? err.message : 'Threshold recalculation failed.');
    } finally {
      setIsRecalculating(false);
    }
  }

  const selectedImage = images.find((img) => img.image_id === selectedImageId) ?? null;
  const activeSampleSpec = useMemo(
    () => SAMPLE_LUNAR_TILES.find((s) => s.id === (selectedImage?.image_id ?? activeSampleId)) ?? null,
    [selectedImage?.image_id, activeSampleId],
  );

  const detections = (results?.detections ?? []) as DetectionWithGeo[];
  const visibleDetectionsCount = detections.filter(
    (d) => d.confidence >= layers.minDetectionConfidence,
  ).length;

  const safeTerrainPct =
    results && results.risk_grid.cells.length > 0
      ? (results.risk_grid.cells.filter((c) => c.class === 'safe').length /
          results.risk_grid.cells.length) *
        100
      : null;

  const landingVerdict = useMemo(() => {
    const cells = results?.risk_grid.cells ?? [];
    if (!results || cells.length === 0 || safeTerrainPct === null) {
      return null;
    }

    const totalCells = cells.length;
    const safeCells = cells.filter((c) => c.class === 'safe').length;
    const uncertainCells = cells.filter((c) => c.class === 'uncertain').length;
    const pctText = safeTerrainPct.toFixed(1);
    const profileLabel = selectedProfile.toUpperCase();

    if (uncertainCells === totalCells) {
      return {
        tone: 'purple' as const,
        title: 'UNVERIFIED TERRAIN — CANNOT CONFIRM LANDING SAFETY',
        subtitle: `${uncertainCells}/${totalCells} uncertain cells · ${visibleDetectionsCount} boulders · ${profileLabel} profile`,
      };
    }

    if (safeTerrainPct >= 50) {
      return {
        tone: 'emerald' as const,
        title: `SAFE TO LAND — ${pctText}% CLEAR TERRAIN`,
        subtitle: `${safeCells}/${totalCells} safe cells · ${visibleDetectionsCount} boulders · ${profileLabel} profile`,
      };
    }

    if (safeTerrainPct >= 20) {
      return {
        tone: 'amber' as const,
        title: `CAUTION — LIMITED SAFE ZONES (${pctText}% CLEAR)`,
        subtitle: `${safeCells}/${totalCells} safe cells · ${visibleDetectionsCount} boulders · ${profileLabel} profile`,
      };
    }

    return {
      tone: 'red' as const,
      title: `NOT SAFE TO LAND — HIGH BOULDER HAZARD (${pctText}% SAFE)`,
      subtitle: `${safeCells}/${totalCells} safe cells · ${visibleDetectionsCount} boulders · ${profileLabel} profile`,
    };
  }, [results, safeTerrainPct, visibleDetectionsCount, selectedProfile]);

  const previewUrl = selectedImage
    ? (localPreviews[selectedImage.image_id] ?? getImagePreviewUrl(selectedImage.image_id))
    : null;

  const isInferring =
    isStartingJob || activeJob?.status === 'queued' || activeJob?.status === 'running';

  const filteredSearchSamples = SAMPLE_LUNAR_TILES.filter(
    (s) =>
      s.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.sourceProductId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.shortTag.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#03060c] text-slate-100">
      <ShellHeader
        selectedImage={selectedImage}
        selectedProfile={selectedProfile}
        onSelectProfile={handleSelectProfile}
        totalBoulders={visibleDetectionsCount}
        safeTerrainPct={safeTerrainPct}
        onExportReport={() => downloadScreeningReport(selectedImage, results)}
        onOpenSearch={() => setSearchOpen(true)}
        apiConnected={apiConnected}
        apiBaseUrl={apiBaseUrl}
        onSaveApiBaseUrl={handleSaveApiBaseUrl}
        showCover={showCover}
        onOpenCover={() => setShowCover(true)}
        onOpenWorkbench={() => setShowCover(false)}
      />

      {showCover ? (
        <LunarCoverHero
          onLaunchMapper={() => {
            setShowCover(false);
            setDrawerOpen(true);
            setDrawerTab('input');
            setDemoPanelOpen(false);
          }}
          onTrySampleScene={() => {
            setShowCover(false);
            setCanvasMode('map2d');
            setDrawerOpen(true);
            setDrawerTab('overview');
            setDemoPanelOpen(true);
          }}
          onOpenDetectionMap={() => {
            setShowCover(false);
            setCanvasMode('map2d');
            setDrawerOpen(true);
            setDrawerTab('overview');
            setDemoPanelOpen(false);
          }}
          onOpenThresholds={() => {
            setShowCover(false);
            setDrawerOpen(true);
            setDrawerTab('thresholds');
            setDemoPanelOpen(false);
          }}
          onOpenMissionProfiles={() => {
            handleSelectProfile(selectedProfile === 'lander' ? 'rover' : 'lander');
            setShowCover(false);
            setDrawerOpen(true);
            setDrawerTab('overview');
            setDemoPanelOpen(false);
          }}
        />
      ) : (
      /* Full-Viewport Cosmic Stage with Floating HUD Overlays */
      <main className="relative flex-1 min-h-[560px] overflow-hidden">
        {/* Background Full-Bleed Canvas: 3D Lunar Observatory OR Authoritative 2D Leaflet HUD */}
        <div
          className={`absolute inset-0 transition-all duration-200 ${
            canvasMode === 'map2d' && drawerOpen ? 'lg:pr-[372px]' : ''
          }`}
        >
          {canvasMode === 'map2d' && selectedImage && previewUrl ? (
            <div className="h-full w-full p-2.5">
              <LeafletMapCanvas
                imageMetadata={selectedImage}
                previewUrl={previewUrl}
                detections={detections}
                riskGrid={results?.risk_grid ?? null}
                layers={layers}
                onChangeLayers={setLayers}
                activeThresholds={thresholds}
                selected={selectedFeature}
                onSelect={(feat) => {
                  setSelectedFeature(feat);
                  if (feat) {
                    setDrawerOpen(true);
                    setDrawerTab('inspector');
                  }
                }}
                isInferring={isInferring}
              />
            </div>
          ) : (
            <LunarObservatory3D
              mode={canvasMode === 'scene3d' ? 'scene' : 'orbit'}
              sampleTiles={SAMPLE_LUNAR_TILES}
              activeTargetId={activeSampleId}
              selectedImage={selectedImage}
              previewUrl={previewUrl}
              detections={detections}
              onSelectSampleTarget={(spec) => void handleSelectSampleTarget(spec, false)}
              onOpen2DMap={() => setCanvasMode('map2d')}
            />
          )}
        </div>

        {/* Floating Top-Center Target Pill (only when in 3D modes, keeping 2D toolbar unobstructed) */}
        {canvasMode !== 'map2d' && (
          <div
            className={`absolute top-3 left-1/2 -translate-x-1/2 z-30 transition-all ${
              drawerOpen ? 'lg:-ml-[180px]' : ''
            }`}
          >
            <FloatingTargetBar
              targetTitle={activeSampleSpec?.label ?? selectedImage?.source_image_id ?? 'LUNAR RECON'}
              targetSubtitle={
                activeSampleSpec?.regionSubtitle ??
                (selectedImage
                  ? `${selectedImage.width_px}×${selectedImage.height_px} px · ${selectedImage.coordinate_frame}`
                  : 'Select a target or drop NAC raster')
              }
              tagLabel="LRO NAC"
              isLocked={Boolean(selectedImage)}
              canvasMode={canvasMode}
              onPrev={() => cycleTarget(-1)}
              onNext={() => cycleTarget(1)}
              onSelectMode={(nextMode) => setCanvasMode(nextMode)}
            />
          </div>
        )}

        {/* Quick Mode Return Strip & Sample Scene Entry */}
        <div className="absolute top-4 left-4 z-[520] flex items-center gap-2">
          {canvasMode === 'map2d' && (
            <button
              type="button"
              onClick={() => setCanvasMode('orbit3d')}
              className="ms-panel px-2.5 py-1.5 font-mono text-[10px] text-sky-300 hover:border-sky-400/60 transition cursor-pointer"
            >
              ← 3D ORBIT
            </button>
          )}
          <button
            type="button"
            onClick={() => setDemoPanelOpen((prev) => !prev)}
            className="ms-panel px-2.5 py-1.5 font-mono text-[10px] text-cyan-200 border-cyan-400/45 hover:border-cyan-300 transition cursor-pointer inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3 h-3 text-cyan-300" />
            <span>{demoPanelOpen ? 'Hide Demo' : 'Try a sample scene'}</span>
          </button>
        </div>

        {canvasMode === 'map2d' && selectedImage?.image_id === DEMO_NAC_ASSET.imageId && (
          <div className="pointer-events-none absolute bottom-20 left-5 z-[520]">
            <div className="ms-panel px-2.5 py-1 font-mono text-[10px] text-purple-200 border-purple-400/40">
              DEMO BROWSE PREVIEW ONLY · SCALE &amp; COVERAGE UNCERTAIN
            </div>
          </div>
        )}

        {/* Fast Judge Demo Panel ("Try a sample scene") */}
        {demoPanelOpen && (
          <div className="absolute top-14 left-4 z-[520] max-w-[calc(100%-2rem)]">
            <DemoScenePanel
              open={demoPanelOpen}
              apiConnected={apiConnected}
              onClose={() => setDemoPanelOpen(false)}
              onDemoUploaded={(resp) => {
                handleUploaded(resp);
                setCanvasMode('map2d');
                setDrawerOpen(true);
                setDrawerTab('overview');
                setDemoPanelOpen(false);
              }}
              onDemoPreviewFallback={(meta, url) => {
                handleLocalRasterLoaded(meta, url);
                setCanvasMode('map2d');
                setDrawerOpen(true);
                setDrawerTab('overview');
                setDemoPanelOpen(false);
              }}
              onOpenUserUpload={() => {
                setDrawerOpen(true);
                setDrawerTab('input');
                setDemoPanelOpen(false);
              }}
              onOpenApiConfig={() => {
                const btn = document.querySelector(
                  '[title="Configure FastAPI Backend URL"]',
                ) as HTMLButtonElement | null;
                btn?.click();
              }}
            />
          </div>
        )}

        {/* Bottom-Left Floating Navigation Guide (TransitLens-inspired, shown in 3D modes when demo card closed) */}
        {canvasMode !== 'map2d' && !demoPanelOpen && (
          <div className="hidden md:block absolute bottom-4 left-4 z-30">
            <NavigationGuideCard
              open={navGuideOpen}
              onToggle={() => setNavGuideOpen((prev) => !prev)}
              viewModeLabel="3D Orbit Controls"
            />
          </div>
        )}

        {/* Floating Right Tactical Glass Card */}
        {drawerOpen ? (
          <div className="relative lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:w-[356px] z-30 m-2.5 lg:m-0 h-[520px] lg:h-auto">
            <TacticalDrawer
              activeTab={drawerTab}
              onChangeTab={setDrawerTab}
              canvasMode={canvasMode}
              onSelectCanvasMode={setCanvasMode}
              images={images}
              selectedImage={selectedImage}
              activeSampleSpec={activeSampleSpec}
              onSelectImage={(id) => {
                setSelectedImageId(id);
                setJobStartError(null);
                setSelectedFeature(null);
              }}
              onRefreshImages={() => void refreshImages()}
              imagesLoading={imagesLoading}
              apiConnected={apiConnected}
              onUploaded={handleUploaded}
              onLocalRasterLoaded={handleLocalRasterLoaded}
              selectedProfile={selectedProfile}
              thresholds={thresholds}
              onChangeThresholds={handleChangeThresholds}
              confidenceCutoff={layers.minDetectionConfidence}
              onChangeConfidenceCutoff={(conf) =>
                setLayers((prev) => ({ ...prev, minDetectionConfidence: conf }))
              }
              totalBoulders={visibleDetectionsCount}
              safeTerrainPct={safeTerrainPct}
              activeJob={activeJob}
              isStartingJob={isStartingJob}
              jobStartError={jobStartError}
              onStartJob={() => void handleStartJob()}
              onCancelJob={handleCancelScan}
              hasCompletedResults={Boolean(results)}
              isRecalculating={isRecalculating}
              recalcError={recalcError}
              onRecalculateRiskGrid={() => void handleRecalculateRiskGrid()}
              selectedFeature={selectedFeature}
              onClearFeature={() => setSelectedFeature(null)}
              onCollapse={() => setDrawerOpen(false)}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="absolute top-16 right-3 z-30 ms-panel px-3 py-1.5 font-mono text-[11px] text-sky-200 hover:border-sky-400/60 flex items-center gap-1.5 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5 text-sky-400" />
            <span>HUD PANEL</span>
          </button>
        )}
      </main>
      )}

      {/* Ctrl+K Quick Search Palette */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[700] bg-black/75 backdrop-blur-sm flex items-start justify-center pt-20 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="ms-panel hud-reticle w-full max-w-md p-4 flex flex-col gap-3 hud-animate-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-sky-400/20 pb-2">
              <Search className="w-4 h-4 text-sky-400" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search lunar region or NAC product ID…"
                className="bg-transparent text-sm text-slate-100 outline-none flex-1 font-mono"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto hud-scroll">
              {filteredSearchSamples.map((spec) => (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => {
                    void handleSelectSampleTarget(spec, false);
                    setShowCover(false);
                    setSearchOpen(false);
                  }}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-sky-400/50 text-left cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{spec.label}</div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {spec.regionSubtitle}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-sky-300">{spec.shortTag}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {!showCover && landingVerdict && !verdictDismissed && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[650] max-w-[calc(100vw-2rem)] rounded-xl border px-4 py-2.5 shadow-2xl backdrop-blur-md flex items-center gap-3 hud-animate-in ${
            landingVerdict.tone === 'emerald'
              ? 'bg-emerald-950/90 border-emerald-400/60 text-emerald-100'
              : landingVerdict.tone === 'amber'
                ? 'bg-amber-950/90 border-amber-400/60 text-amber-100'
                : landingVerdict.tone === 'red'
                  ? 'bg-red-950/90 border-red-400/60 text-red-100'
                  : 'bg-purple-950/90 border-purple-400/60 text-purple-100'
          }`}
        >
          {landingVerdict.tone === 'emerald' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
          ) : landingVerdict.tone === 'red' ? (
            <ShieldAlert className="w-5 h-5 text-red-300 shrink-0" />
          ) : (
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${
                landingVerdict.tone === 'amber' ? 'text-amber-300' : 'text-purple-300'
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
    </div>
  );
}

export default App;
