import { useRef, useState } from 'react';
import {
  ChevronRight,
  Download,
  FileJson,
  ImagePlus,
  Layers,
  Loader2,
  Orbit,
  Play,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  InspectionPanel,
  SAMPLE_LUNAR_TILES,
  generateSampleLunarTile,
  type SampleTileSpec,
  type SelectedMapFeature,
} from '../../features/map';
import { ApiError, isAbortError, uploadImage } from '../api/client';
import {
  DEFAULT_LROC_GSD_M_PER_PX,
  DEFAULT_SCREENSHOT_COVERAGE,
} from '../utils/imageUploadPrep';
import type {
  CoverageState,
  ImageMetadata,
  ImageUploadResponse,
  JobStatusResponse,
  ThresholdConfig,
  ThresholdProfile,
} from '../types/contracts';
import type { ConsoleCanvasMode } from './FloatingTargetBar';

export type DrawerTab = 'overview' | 'input' | 'thresholds' | 'inspector';

interface TacticalDrawerProps {
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  canvasMode: ConsoleCanvasMode;
  onSelectCanvasMode: (mode: ConsoleCanvasMode) => void;

  images: ImageMetadata[];
  selectedImage: ImageMetadata | null;
  activeSampleSpec: SampleTileSpec | null;
  onSelectImage: (imageId: string) => void;
  onRefreshImages: () => void;
  imagesLoading: boolean;
  apiConnected: boolean | null;
  onUploaded: (response: ImageUploadResponse) => void;
  onLocalRasterLoaded: (metadata: ImageMetadata, previewUrl: string, file?: File) => void;

  selectedProfile: ThresholdProfile;
  thresholds: ThresholdConfig;
  onChangeThresholds: (next: ThresholdConfig) => void;
  confidenceCutoff: number;
  onChangeConfidenceCutoff: (conf: number) => void;

  totalBoulders: number;
  safeTerrainPct: number | null;
  activeJob: JobStatusResponse | null;
  isStartingJob: boolean;
  jobStartError: string | null;
  onStartJob: () => void;
  onCancelJob: () => void;

  hasCompletedResults: boolean;
  isRecalculating: boolean;
  recalcError: string | null;
  onRecalculateRiskGrid: () => void;

  selectedFeature: SelectedMapFeature;
  onClearFeature: () => void;
  onCollapse: () => void;
}

const ACCEPTED_IMAGE_TYPES = '.png,.jpg,.jpeg,.tif,.tiff,image/png,image/jpeg,image/tiff';

const SAMPLE_MANIFEST = {
  image_id: 'nac_sample_001',
  source_image_id: 'M1234567890L',
  gsd_x_m_per_px: 0.5,
  gsd_y_m_per_px: 0.5,
  coverage: 'valid',
  coordinate_frame: 'image_px',
  image_to_lunar: null,
};

export function TacticalDrawer({
  activeTab,
  onChangeTab,
  canvasMode,
  onSelectCanvasMode,
  images,
  selectedImage,
  activeSampleSpec,
  onSelectImage,
  onRefreshImages,
  imagesLoading,
  apiConnected,
  onUploaded,
  onLocalRasterLoaded,
  selectedProfile,
  thresholds,
  onChangeThresholds,
  confidenceCutoff,
  onChangeConfidenceCutoff,
  totalBoulders,
  safeTerrainPct,
  activeJob,
  isStartingJob,
  jobStartError,
  onStartJob,
  onCancelJob,
  hasCompletedResults,
  isRecalculating,
  recalcError,
  onRecalculateRiskGrid,
  selectedFeature,
  onClearFeature,
  onCollapse,
}: TacticalDrawerProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const manifestInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [manifestFile, setManifestFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [showMetadataOverrides, setShowMetadataOverrides] = useState(false);
  const [sourceImageId, setSourceImageId] = useState('');
  const [gsdX, setGsdX] = useState('');
  const [gsdY, setGsdY] = useState('');
  const [coverage, setCoverage] = useState<CoverageState | ''>('');

  const [isUploading, setIsUploading] = useState(false);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const isJobRunning =
    activeJob?.status === 'queued' || activeJob?.status === 'running' || isStartingJob;

  const cellAreaM2 = Math.max(1, thresholds.cell_size_m * thresholds.cell_size_m);
  const densityPer100m2 = Number(
    ((thresholds.caution_boulder_count / cellAreaM2) * 100).toFixed(2),
  );

  function handleDensitySliderChange(targetDensityPer100m2: number) {
    const cautionCount = Math.max(1, Math.round((targetDensityPer100m2 / 100) * cellAreaM2));
    const unsafeCount = Math.max(cautionCount + 1, cautionCount * 2);
    onChangeThresholds({
      ...thresholds,
      caution_boulder_count: cautionCount,
      unsafe_boulder_count: unsafeCount,
    });
  }

  async function handleFileSelected(file: File | null) {
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    if (!['png', 'jpg', 'jpeg', 'tif', 'tiff'].includes(ext)) {
      setUploadError(`Unsupported raster "${file.name}". Use PNG, JPEG, or TIFF.`);
      return;
    }
    setUploadError(null);
    setUploadNotice(null);
    setImageFile(file);

    if (['png', 'jpg', 'jpeg'].includes(ext)) {
      let manifestObj: Record<string, unknown> = {};
      if (manifestFile) {
        try {
          manifestObj = JSON.parse(await manifestFile.text()) as Record<string, unknown>;
        } catch {
          manifestObj = {};
        }
      }
      const objectUrl = URL.createObjectURL(file);
      const probe = new Image();
      probe.onload = () => {
        const stem = file.name.replace(/\.[^.]+$/, '') || 'local_nac';
        const parsedGsdX = gsdX.trim()
          ? Number(gsdX)
          : typeof manifestObj.gsd_x_m_per_px === 'number'
            ? manifestObj.gsd_x_m_per_px
            : DEFAULT_LROC_GSD_M_PER_PX;
        const parsedGsdY = gsdY.trim()
          ? Number(gsdY)
          : typeof manifestObj.gsd_y_m_per_px === 'number'
            ? manifestObj.gsd_y_m_per_px
            : parsedGsdX;
        const cov =
          coverage ||
          (manifestObj.coverage === 'valid' ||
          manifestObj.coverage === 'partial' ||
          manifestObj.coverage === 'missing'
            ? manifestObj.coverage
            : DEFAULT_SCREENSHOT_COVERAGE);
        const frame =
          manifestObj.coordinate_frame === 'lunar_local_m' && manifestObj.image_to_lunar
            ? 'lunar_local_m'
            : 'image_px';
        onLocalRasterLoaded(
          {
            image_id: `${stem}_local`,
            source_image_id: sourceImageId.trim() || stem,
            width_px: probe.naturalWidth,
            height_px: probe.naturalHeight,
            gsd_x_m_per_px: parsedGsdX,
            gsd_y_m_per_px: parsedGsdY,
            coverage: cov,
            coordinate_frame: frame,
            image_to_lunar:
              frame === 'lunar_local_m'
                ? (manifestObj.image_to_lunar as Record<string, unknown>)
                : null,
          },
          objectUrl,
          file,
        );
      };
      probe.src = objectUrl;
    }
  }

  async function handleQuickLoadSample(spec: SampleTileSpec) {
    setLoadingSampleId(spec.id);
    setUploadError(null);
    setUploadNotice(null);
    try {
      const sample = await generateSampleLunarTile(spec);
      setImageFile(sample.file);
      onLocalRasterLoaded(sample.metadata, sample.previewUrl, sample.file);

      if (apiConnected) {
        const uploaded = await uploadImage({
          file: sample.file,
          sourceImageId: sample.metadata.source_image_id,
          gsdXMPerPx: String(spec.gsdMPerPx),
          gsdYMPerPx: String(spec.gsdMPerPx),
          coverage: 'valid',
        });
        onUploaded(uploaded);
        setUploadNotice(`Loaded & synced "${spec.label}" to FastAPI backend.`);
      } else {
        setUploadNotice(
          `Loaded "${spec.label}" locally (0 detections — connect FastAPI for YOLO inference).`,
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not load sample lunar tile.');
    } finally {
      setLoadingSampleId(null);
    }
  }

  function handleCancelUpload() {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setIsUploading(false);
    setUploadError(null);
  }

  async function handleUploadToBackend(e: React.FormEvent) {
    e.preventDefault();
    if (!imageFile) {
      setUploadError('Select an image file or load a sample lunar tile first.');
      return;
    }

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setIsUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    try {
      const res = await uploadImage(
        {
          file: imageFile,
          manifest: manifestFile,
          sourceImageId,
          gsdXMPerPx: gsdX.trim() || "0.5",
          gsdYMPerPx: gsdY.trim() || gsdX.trim() || "0.5",
          coverage: coverage || "valid",
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setUploadNotice(
        `Ingested "${res.metadata.source_image_id}" (${res.metadata.width_px}×${res.metadata.height_px} px).`,
      );
      onUploaded(res);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        return;
      }
      setUploadError(
        err instanceof ApiError
          ? err.status === 404 || err.status === 0 || err.status >= 500
            ? 'Backend API unavailable here — local raster preview remains active in the HUD.'
            : err.message
          : 'Upload failed.',
      );
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
        setIsUploading(false);
      }
    }
  }

  function handleDownloadManifest() {
    const blob = new Blob([JSON.stringify(SAMPLE_MANIFEST, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'example_manifest.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  const tabs: Array<{ key: DrawerTab; label: string }> = [
    { key: 'overview', label: 'OVERVIEW' },
    { key: 'input', label: 'INPUT' },
    { key: 'thresholds', label: 'THRESHOLDS' },
    { key: 'inspector', label: 'INSPECTOR' },
  ];

  return (
    <aside className="ms-panel hud-reticle h-full flex flex-col overflow-hidden">
      <div className="hud-reticle-tr-bl absolute inset-0 pointer-events-none" />

      {/* TransitLens-style Header + Close Button */}
      <div className="px-4 py-3 border-b border-sky-400/20 flex items-center justify-between gap-2 shrink-0 bg-slate-950/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-slate-200 via-slate-400 to-slate-700 border border-sky-400/50 shadow-[0_0_12px_rgba(56,189,248,0.45)] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100 truncate">
              {activeSampleSpec?.label ?? selectedImage?.source_image_id ?? 'LRO NAC Console'}
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="px-1.5 py-0.2 rounded bg-sky-500/15 border border-sky-400/30 font-mono text-[9px] text-sky-300">
                LRO NAC
              </span>
              <span className="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 font-mono text-[9px] text-slate-300 uppercase">
                {selectedProfile}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onCollapse}
          className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-sky-300 cursor-pointer shrink-0"
          title="Collapse HUD Drawer"
        >
          <span>HIDE</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Tab Bar */}
      <div className="grid grid-cols-4 border-b border-sky-400/15 bg-slate-950/40 shrink-0 font-mono text-[10px]">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChangeTab(tab.key)}
            className={`py-2 text-center border-b-2 transition cursor-pointer ${
              activeTab === tab.key
                ? 'border-sky-400 text-sky-200 bg-sky-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto hud-scroll p-3.5 flex flex-col gap-3.5">
        {activeTab === 'overview' && (
          <div className="flex flex-col gap-3 hud-animate-in">
            {/* TransitLens-style Monospace Telemetry Key-Value Table */}
            <dl className="grid grid-cols-[auto_1fr] gap-y-2 gap-x-3 text-[11px] font-mono border-b border-sky-400/15 pb-3">
              <dt className="text-slate-400">SCENE ID</dt>
              <dd className="text-right text-slate-200 truncate">
                {selectedImage?.image_id ?? 'unselected'}
              </dd>

              <dt className="text-slate-400">PRODUCT</dt>
              <dd className="text-right text-slate-200 truncate">
                {selectedImage?.source_image_id ?? 'LROC NAC'}
              </dd>

              <dt className="text-slate-400">DIMENSIONS</dt>
              <dd className="text-right text-sky-300">
                {selectedImage
                  ? `${selectedImage.width_px} × ${selectedImage.height_px} px`
                  : '-- × -- px'}
              </dd>

              <dt className="text-slate-400">RESOLUTION</dt>
              <dd className="text-right text-sky-300">
                {selectedImage?.gsd_x_m_per_px
                  ? `${selectedImage.gsd_x_m_per_px.toFixed(2)} m/px`
                  : 'unscaled (null)'}
              </dd>

              <dt className="text-slate-400">COVERAGE</dt>
              <dd className="text-right text-slate-200 uppercase">
                {selectedImage?.coverage ?? 'missing'}
              </dd>

              <dt className="text-slate-400">COORD FRAME</dt>
              <dd className="text-right text-slate-200">
                {selectedImage?.coordinate_frame ?? 'image_px'}
              </dd>

              <dt className="text-slate-400">BOULDERS</dt>
              <dd className="text-right text-sky-300 font-semibold">{totalBoulders}</dd>

              <dt className="text-slate-400">SAFE TERRAIN</dt>
              <dd className="text-right text-emerald-300 font-semibold">
                {safeTerrainPct !== null ? `${safeTerrainPct.toFixed(1)}%` : '--%'}
              </dd>
            </dl>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              {activeSampleSpec?.description ??
                'Orbiter raster screening prototype. Thresholds are illustrative unvalidated defaults; 2D Leaflet mode remains authoritative for hazard verification.'}
            </p>

            {/* Quick Sample Region Switcher */}
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[10px] text-slate-400 uppercase">
                Lunar Sample Regions
              </span>
              <div className="flex flex-col gap-1.5">
                {SAMPLE_LUNAR_TILES.map((spec) => (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => void handleQuickLoadSample(spec)}
                    disabled={loadingSampleId !== null}
                    className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-left text-[11px] transition cursor-pointer ${
                      selectedImage?.image_id === spec.id
                        ? 'bg-sky-500/15 border-sky-400/55 text-sky-100'
                        : 'bg-slate-900/75 border-slate-700/70 text-slate-300 hover:border-sky-400/40'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {loadingSampleId === spec.id ? (
                        <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      )}
                      <span className="truncate">{spec.label}</span>
                    </span>
                    <span className="font-mono text-[9px] text-slate-400 shrink-0">
                      {spec.shortTag}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* TransitLens-style Action Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {isJobRunning ? (
                <button
                  type="button"
                  onClick={onCancelJob}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/70 bg-red-600/90 hover:bg-red-500 text-white text-[11px] font-mono font-semibold py-2 transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>CANCEL SCAN</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartJob}
                  disabled={!selectedImage}
                  className="ms-btn-primary text-[11px] font-mono py-2"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>RUN SCREEN</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onSelectCanvasMode(canvasMode === 'map2d' ? 'scene3d' : 'map2d')
                }
                disabled={!selectedImage}
                className="ms-btn-secondary text-[11px] font-mono py-2"
              >
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                <span>{canvasMode === 'map2d' ? '3D CONTEXT' : '2D ANALYZE'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onSelectCanvasMode('orbit3d')}
              className="ms-btn-secondary text-[11px] font-mono py-2 w-full"
            >
              <Orbit className="w-3.5 h-3.5 text-sky-400" />
              <span>RETURN TO LUNAR ORBIT</span>
            </button>
          </div>
        )}

        {activeTab === 'input' && (
          <form onSubmit={handleUploadToBackend} className="flex flex-col gap-3 hud-animate-in">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase text-sky-300">
                Orbiter Raster Upload
              </span>
              <button
                type="button"
                onClick={onRefreshImages}
                disabled={imagesLoading}
                className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-sky-300 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${imagesLoading ? 'animate-spin' : ''}`} />
                <span>SYNC</span>
              </button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleFileSelected(e.dataTransfer.files?.[0] ?? null);
              }}
              className={`border border-dashed rounded-xl p-4 text-center transition cursor-pointer ${
                isDragging
                  ? 'border-sky-400 bg-sky-950/30'
                  : 'border-sky-400/25 bg-[#04070e]/80 hover:border-sky-400/50'
              } ${isUploading || isJobRunning ? 'hud-scanline-overlay' : ''}`}
              onClick={() => imageInputRef.current?.click()}
            >
              <input
                ref={imageInputRef}
                type="file"
                accept={ACCEPTED_IMAGE_TYPES}
                className="sr-only"
                onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
              />
              <ImagePlus className="w-7 h-7 mx-auto text-sky-400 mb-1.5" />
              <p className="text-xs font-medium text-slate-200 truncate">
                {imageFile ? imageFile.name : 'Drop LRO NAC PNG / JPEG / TIFF'}
              </p>
              <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                {imageFile
                  ? `${(imageFile.size / 1024).toFixed(0)} KB · Click to replace`
                  : 'Click to browse orbiter raster'}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <input
                ref={manifestInputRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => setManifestFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => manifestInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-sky-400" />
                <span>{manifestFile ? manifestFile.name : 'Attach JSON'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadManifest}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>Sample JSON</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMetadataOverrides((prev) => !prev)}
                className="text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                {showMetadataOverrides ? 'Hide GSD' : '+ GSD'}
              </button>
            </div>

            {showMetadataOverrides && (
              <div className="ms-panel-elevated p-2.5 grid grid-cols-2 gap-2 text-[11px]">
                <input
                  type="text"
                  value={sourceImageId}
                  onChange={(e) => setSourceImageId(e.target.value)}
                  placeholder="NAC ID (M123456L)"
                  className="ms-input py-1 px-2 text-[11px] font-mono"
                />
                <select
                  value={coverage}
                  onChange={(e) => setCoverage(e.target.value as CoverageState | '')}
                  className="ms-input py-1 px-2 text-[11px]"
                >
                  <option value="">Coverage: Auto (VALID)</option>
                  <option value="valid">valid</option>
                  <option value="partial">partial</option>
                  <option value="missing">missing</option>
                </select>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  value={gsdX}
                  onChange={(e) => setGsdX(e.target.value)}
                  placeholder="GSD X (default 0.5 m/px)"
                  className="ms-input py-1 px-2 text-[11px] font-mono"
                />
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  value={gsdY}
                  onChange={(e) => setGsdY(e.target.value)}
                  placeholder="GSD Y (default 0.5 m/px)"
                  className="ms-input py-1 px-2 text-[11px] font-mono"
                />
              </div>
            )}

            {images.length > 0 && (
              <label className="flex flex-col gap-1 text-[11px]">
                <span className="text-slate-400 font-mono">LOADED SCENES ({images.length})</span>
                <select
                  value={selectedImage?.image_id ?? ''}
                  onChange={(e) => onSelectImage(e.target.value)}
                  className="ms-input py-1.5 px-2 text-xs font-mono"
                >
                  {images.map((img) => (
                    <option key={img.image_id} value={img.image_id}>
                      {img.source_image_id} ({img.width_px}×{img.height_px} px)
                    </option>
                  ))}
                </select>
              </label>
            )}

            {uploadNotice && (
              <div className="text-[11px] text-sky-200 bg-sky-950/40 border border-sky-400/30 rounded-lg px-2.5 py-2">
                {uploadNotice}
              </div>
            )}
            {uploadError && (
              <div role="alert" className="text-[11px] text-amber-200 bg-amber-950/45 border border-amber-500/35 rounded-lg px-2.5 py-2">
                {uploadError}
              </div>
            )}
            {jobStartError && (
              <div role="alert" className="text-[11px] text-red-200 bg-red-950/50 border border-red-500/40 rounded-lg px-2.5 py-2">
                {jobStartError}
              </div>
            )}

            {isJobRunning && (
              <div className="ms-panel-elevated p-2.5 hud-scanline-overlay border border-sky-400/40 text-[11px] font-mono text-sky-200 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                <span>
                  INFERENCE ACTIVE // {activeJob?.status?.toUpperCase() ?? 'SUBMITTING'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {isUploading ? (
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/70 bg-red-600/90 hover:bg-red-500 text-white text-[11px] font-mono font-semibold py-2 transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>CANCEL SCAN</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!imageFile}
                  className="ms-btn-secondary text-[11px] py-2"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Raster</span>
                </button>
              )}

              {isJobRunning ? (
                <button
                  type="button"
                  onClick={onCancelJob}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/70 bg-red-600/90 hover:bg-red-500 text-white text-[11px] font-mono font-semibold py-2 transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>CANCEL SCAN</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartJob}
                  disabled={!selectedImage}
                  className="ms-btn-primary text-[11px] py-2"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Screening</span>
                </button>
              )}
            </div>
          </form>
        )}

        {activeTab === 'thresholds' && (
          <div className="flex flex-col gap-3 hud-animate-in text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase text-sky-300">
                Live Threshold Sliders
              </span>
              <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/30 text-amber-200 uppercase">
                {selectedProfile} · unvalidated
              </span>
            </div>

            <div className="ms-panel-elevated p-3 flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-300">Max Safe Boulder Size</span>
                  <span className="font-mono text-emerald-300 font-semibold">
                    {thresholds.caution_boulder_size_m.toFixed(2)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={3.0}
                  step={0.05}
                  value={thresholds.caution_boulder_size_m}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeThresholds({
                      ...thresholds,
                      caution_boulder_size_m: val,
                      unsafe_boulder_size_m: Math.max(thresholds.unsafe_boulder_size_m, val + 0.1),
                    });
                  }}
                  className="hud-slider"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-300">Unsafe Boulder Size</span>
                  <span className="font-mono text-red-300 font-semibold">
                    {thresholds.unsafe_boulder_size_m.toFixed(2)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={5.0}
                  step={0.05}
                  value={thresholds.unsafe_boulder_size_m}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeThresholds({
                      ...thresholds,
                      unsafe_boulder_size_m: Math.max(val, thresholds.caution_boulder_size_m),
                    });
                  }}
                  className="hud-slider"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-300">Max Density (per 100 m²)</span>
                  <span className="font-mono text-amber-300 font-semibold">
                    {densityPer100m2.toFixed(1)} / 100 m²
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={20.0}
                  step={0.2}
                  value={Math.min(20, densityPer100m2)}
                  onChange={(e) => handleDensitySliderChange(Number(e.target.value))}
                  className="hud-slider"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-300">Confidence Cutoff</span>
                  <span className="font-mono text-sky-300 font-semibold">
                    {Math.round(confidenceCutoff * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.95}
                  step={0.05}
                  value={confidenceCutoff}
                  onChange={(e) => onChangeConfidenceCutoff(Number(e.target.value))}
                  className="hud-slider"
                />
              </label>

              {recalcError && (
                <p role="alert" className="text-[11px] text-red-200 bg-red-950/50 border border-red-500/40 rounded p-2">
                  {recalcError}
                </p>
              )}

              <button
                type="button"
                onClick={onRecalculateRiskGrid}
                disabled={!hasCompletedResults || isRecalculating}
                className="ms-btn-secondary text-[11px] py-2 w-full"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRecalculating ? 'animate-spin' : ''}`} />
                <span>
                  {hasCompletedResults
                    ? isRecalculating
                      ? 'Recalculating RiskGrid…'
                      : 'Apply & Recalculate RiskGrid'
                    : 'Run Screening to Enable Grid Recalc'}
                </span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'inspector' && (
          <div className="hud-animate-in">
            <InspectionPanel
              selected={selectedFeature}
              onClear={onClearFeature}
              activeThresholds={thresholds}
              activeProfile={selectedProfile}
              imageMetadata={selectedImage}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
