import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  Map as MapIcon,
  Play,
  PlugZap,
  RefreshCw,
  Search,
} from 'lucide-react';
import { getImagePreviewUrl } from '../api/client';
import {
  ILLUSTRATIVE_PROFILES,
  type DetectionOptions,
  type ImageMetadata,
  type JobStatusResponse,
  type MergeStrategy,
  type SizeMethod,
  type ThresholdProfile,
} from '../types/contracts';

export interface RunScreeningOptions {
  sizeMethod: SizeMethod;
  detectionOptions: DetectionOptions;
}

interface ImageLibraryPanelProps {
  images: ImageMetadata[];
  jobs: JobStatusResponse[];
  localPreviewUrls: Record<string, string>;
  isLoading: boolean;
  error: string | null;
  selectedImageId: string | null;
  selectedProfile: ThresholdProfile;
  isStartingJob: boolean;
  jobStartError: string | null;
  onRefresh: () => void;
  onOpenApiModal: () => void;
  onSelectImage: (imageId: string) => void;
  onSelectProfile: (profile: ThresholdProfile) => void;
  onStartJob: (options: RunScreeningOptions) => void;
  onOpenMap: () => void;
}

const COVERAGE_STYLE: Record<ImageMetadata['coverage'], string> = {
  valid: 'text-[#65b995] border-[#5bb58b]/35 bg-[#5bb58b]/10',
  partial: 'text-[#e3b35c] border-[#dda84d]/35 bg-[#dda84d]/10',
  missing: 'text-[#a8a498] border-[var(--ms-border-strong)] bg-[var(--ms-bg-elevated)]',
};

function ImageThumb({
  imageId,
  alt,
  localUrl,
}: {
  imageId: string;
  alt: string;
  localUrl?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-11 h-11 rounded bg-[var(--ms-bg-well)] border border-[var(--ms-border-subtle)] flex items-center justify-center text-[#737067] shrink-0">
        <ImageIcon className="w-4 h-4" />
      </div>
    );
  }

  return (
    <img
      src={localUrl ?? getImagePreviewUrl(imageId)}
      alt={alt}
      onError={() => setFailed(true)}
      className="w-11 h-11 rounded object-cover border border-[var(--ms-border-strong)] bg-black shrink-0"
    />
  );
}

export function ImageLibraryPanel({
  images,
  jobs,
  localPreviewUrls,
  isLoading,
  error,
  selectedImageId,
  selectedProfile,
  isStartingJob,
  jobStartError,
  onRefresh,
  onOpenApiModal,
  onSelectImage,
  onSelectProfile,
  onStartJob,
  onOpenMap,
}: ImageLibraryPanelProps) {
  const [query, setQuery] = useState('');
  const [showDetectorOpts, setShowDetectorOpts] = useState(false);
  const [confThreshold, setConfThreshold] = useState(0.25);
  const [tileSize, setTileSize] = useState(640);
  const [mergeStrategy, setMergeStrategy] = useState<MergeStrategy>('wbf');
  const [sizeMethod, setSizeMethod] = useState<SizeMethod>('max_bbox_extent');

  const selectedImage = images.find((img) => img.image_id === selectedImageId) ?? null;
  const isLocalOnly = selectedImage ? Boolean(localPreviewUrls[selectedImage.image_id]) : false;

  const latestJobByImage = useMemo(() => {
    const map = new Map<string, JobStatusResponse>();
    for (const job of jobs) {
      const existing = map.get(job.image_id);
      if (!existing) {
        map.set(job.image_id, job);
      } else {
        const tNew = job.created_at ? Date.parse(job.created_at) : 0;
        const tOld = existing.created_at ? Date.parse(existing.created_at) : 0;
        if (tNew >= tOld) {
          map.set(job.image_id, job);
        }
      }
    }
    return map;
  }, [jobs]);

  const filteredImages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return images;
    return images.filter(
      (img) =>
        img.source_image_id.toLowerCase().includes(q) ||
        img.image_id.toLowerCase().includes(q),
    );
  }, [images, query]);

  const selectedProfileMeta = ILLUSTRATIVE_PROFILES[selectedProfile];

  const estimatedTiles = useMemo(() => {
    if (!selectedImage) return null;
    const stride = Math.max(64, Math.round(tileSize * 0.8));
    const nx = Math.max(1, Math.ceil((selectedImage.width_px - tileSize) / stride) + 1);
    const ny = Math.max(1, Math.ceil((selectedImage.height_px - tileSize) / stride) + 1);
    return nx * ny;
  }, [selectedImage, tileSize]);

  return (
    <section className="ms-panel flex flex-col" aria-labelledby="library-heading">
      <div className="px-4 py-3 border-b border-[var(--ms-border-subtle)] flex items-center justify-between gap-3">
        <div>
          <h2 id="library-heading" className="text-sm font-semibold text-[#efece3]">
            Scene Registry
            {images.length > 0 && (
              <span className="ml-2 font-mono text-xs font-normal text-[#737067] tabular-nums">
                ({images.length})
              </span>
            )}
          </h2>
          <p className="text-xs text-[#a8a498]">
            Select an ingested scene, configure detector/profile parameters, and run screening.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="ms-btn-secondary text-xs py-1 px-2.5 shrink-0"
          title="Refresh scenes and jobs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="p-4 flex flex-col gap-4">
        {/* Loading */}
        {isLoading && images.length === 0 && (
          <div className="ms-well p-6 flex items-center justify-center gap-2.5 text-xs text-[#a8a498]">
            <Loader2 className="w-4 h-4 text-[var(--ms-accent)] animate-spin" />
            <span>Querying scene registry…</span>
          </div>
        )}

        {/* API Error */}
        {!isLoading && error && (
          <div
            role="alert"
            className="bg-[#251814] border border-[#dc685c]/35 rounded p-3.5 flex flex-col gap-2"
          >
            <div className="flex items-center gap-2 text-[#f2b5ae] text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Backend unreachable</span>
            </div>
            <p className="text-xs text-[#d6ccc6] leading-relaxed">{error}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={onOpenApiModal} className="ms-btn-primary text-xs py-1 px-2.5">
                <PlugZap className="w-3.5 h-3.5" />
                <span>Configure API URL</span>
              </button>
              <button type="button" onClick={onRefresh} className="ms-btn-secondary text-xs py-1 px-2.5">
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Empty */}
        {!isLoading && !error && images.length === 0 && (
          <div className="ms-well p-6 text-center flex flex-col items-center gap-1.5">
            <ImageIcon className="w-5 h-5 text-[#737067]" />
            <p className="text-xs font-medium text-[#efece3]">No scenes ingested</p>
            <p className="text-[11px] text-[#a8a498] max-w-sm">
              Upload a local PNG, JPEG, or TIFF raster—or click <strong>Local Preview</strong> on
              the left to inspect a file right away.
            </p>
          </div>
        )}

        {/* Search & Scene List */}
        {images.length > 0 && (
          <div className="flex flex-col gap-2">
            {images.length > 2 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#737067] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by product ID or image ID…"
                  className="ms-input pl-8 py-1.5 text-xs"
                />
              </div>
            )}

            <div
              className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-0.5"
              role="listbox"
              aria-label="Ingested LRO NAC scenes"
            >
              {filteredImages.map((img) => {
                const isSelected = img.image_id === selectedImageId;
                const latestJob = latestJobByImage.get(img.image_id);
                const localUrl = localPreviewUrls[img.image_id];
                const gsdLabel =
                  img.gsd_x_m_per_px !== null && img.gsd_y_m_per_px !== null
                    ? `${img.gsd_x_m_per_px}×${img.gsd_y_m_per_px} m/px`
                    : 'GSD —';

                return (
                  <button
                    key={img.image_id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => onSelectImage(img.image_id)}
                    className={`w-full text-left p-2 rounded border transition-colors cursor-pointer flex items-center gap-3 ${
                      isSelected
                        ? 'bg-[var(--ms-bg-elevated)] border-[var(--ms-accent)]/80'
                        : 'bg-[var(--ms-bg-well)] border-[var(--ms-border-subtle)] hover:border-[var(--ms-border-strong)]'
                    }`}
                  >
                    <ImageThumb
                      imageId={img.image_id}
                      alt={img.source_image_id}
                      localUrl={localUrl}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[var(--ms-accent)] shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-[#efece3] truncate">
                            {img.source_image_id}
                          </span>
                          <span className="text-[11px] font-mono text-[#737067] truncate hidden sm:inline">
                            {img.image_id}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {localUrl && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border text-[#d9905b] border-[#d9905b]/35 bg-[#d9905b]/10">
                              local
                            </span>
                          )}
                          {latestJob && (
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                latestJob.status === 'completed'
                                  ? 'text-[#65b995] border-[#5bb58b]/30 bg-[#5bb58b]/10'
                                  : latestJob.status === 'failed'
                                    ? 'text-[#eb9d94] border-[#dc685c]/30 bg-[#dc685c]/10'
                                    : 'text-[#e3b35c] border-[#dda84d]/30 bg-[#dda84d]/10'
                              }`}
                            >
                              {latestJob.status}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                              COVERAGE_STYLE[img.coverage]
                            }`}
                          >
                            {img.coverage}
                          </span>
                        </div>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#a8a498] font-mono tabular-nums">
                        <span>
                          {img.width_px}×{img.height_px} px
                        </span>
                        <span>{gsdLabel}</span>
                        <span>{img.coordinate_frame}</span>
                      </div>
                    </div>
                  </button>
                );
              })}

              {filteredImages.length === 0 && (
                <p className="text-xs text-[#737067] py-4 text-center">
                  No scenes match "{query}".
                </p>
              )}
            </div>
          </div>
        )}

        {/* Selected Scene Telemetry Strip */}
        {selectedImage && (
          <div className="ms-well px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#a8a498] tabular-nums">
            <span>
              Extent:{' '}
              <strong className="text-[#efece3] font-medium">
                {selectedImage.gsd_x_m_per_px && selectedImage.gsd_y_m_per_px
                  ? `${(selectedImage.width_px * selectedImage.gsd_x_m_per_px).toFixed(0)} × ${(selectedImage.height_px * selectedImage.gsd_y_m_per_px).toFixed(0)} m`
                  : `${selectedImage.width_px} × ${selectedImage.height_px} px`}
              </strong>
            </span>
            <span>
              Tiled Pass:{' '}
              <strong className="text-[#efece3] font-medium">
                ~{estimatedTiles} tiles ({tileSize} px)
              </strong>
            </span>
          </div>
        )}

        {/* Screening Profile & Detector Options */}
        <div className="border-t border-[var(--ms-border-subtle)] pt-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#efece3]">Vehicle Profile</span>
            <span className="text-[10px] font-mono text-[#dda84d]">
              illustrative · unvalidated
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(['lander', 'rover', 'custom'] as ThresholdProfile[]).map((profileKey) => {
              const profile = ILLUSTRATIVE_PROFILES[profileKey];
              const active = selectedProfile === profileKey;
              return (
                <button
                  key={profileKey}
                  type="button"
                  onClick={() => onSelectProfile(profileKey)}
                  className={`px-2.5 py-2 rounded border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--ms-bg-elevated)] border-[var(--ms-accent)] text-[#efece3]'
                      : 'bg-[var(--ms-bg-well)] border-[var(--ms-border-subtle)] text-[#a8a498] hover:border-[var(--ms-border-strong)] hover:text-[#efece3]'
                  }`}
                >
                  <div className="text-xs font-semibold capitalize">{profileKey}</div>
                  <div className="text-[11px] text-[#737067] mt-0.5 font-mono tabular-nums">
                    {profile.defaults.cell_size_m} m · ≥{profile.defaults.unsafe_boulder_size_m} m
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-[#737067] tabular-nums">
            Cell {selectedProfileMeta.defaults.cell_size_m} m · Caution ≥
            {selectedProfileMeta.defaults.caution_boulder_size_m} m /{' '}
            {selectedProfileMeta.defaults.caution_boulder_count}+ · Unsafe ≥
            {selectedProfileMeta.defaults.unsafe_boulder_size_m} m /{' '}
            {selectedProfileMeta.defaults.unsafe_boulder_count}+.
          </p>

          {/* Collapsible Detector & Geo Parameters */}
          <div>
            <button
              type="button"
              onClick={() => setShowDetectorOpts((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs text-[#a8a498] hover:text-[#efece3] font-medium cursor-pointer"
            >
              {showDetectorOpts ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>Detector &amp; size estimation parameters</span>
            </button>

            {showDetectorOpts && (
              <div className="mt-2 ms-well p-3 grid grid-cols-2 gap-2.5 text-[11px] text-[#a8a498]">
                <label className="flex flex-col gap-1">
                  <span>Confidence cutoff ({confThreshold.toFixed(2)})</span>
                  <input
                    type="range"
                    min={0.1}
                    max={0.8}
                    step={0.05}
                    value={confThreshold}
                    onChange={(e) => setConfThreshold(Number(e.target.value))}
                    className="accent-[#d9905b]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span>Tile size (px)</span>
                  <select
                    value={tileSize}
                    onChange={(e) => setTileSize(Number(e.target.value))}
                    className="ms-input py-1 px-2 text-xs font-mono"
                  >
                    <option value={512}>512 × 512</option>
                    <option value={640}>640 × 640</option>
                    <option value={1024}>1024 × 1024</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span>Tile overlap merge</span>
                  <select
                    value={mergeStrategy}
                    onChange={(e) => setMergeStrategy(e.target.value as MergeStrategy)}
                    className="ms-input py-1 px-2 text-xs font-mono"
                  >
                    <option value="wbf">WBF (weighted box fusion)</option>
                    <option value="nms">NMS (non-max suppression)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span>Projected size metric</span>
                  <select
                    value={sizeMethod}
                    onChange={(e) => setSizeMethod(e.target.value as SizeMethod)}
                    className="ms-input py-1 px-2 text-xs font-mono"
                  >
                    <option value="max_bbox_extent">max_bbox_extent</option>
                    <option value="mean_bbox_extent">mean_bbox_extent</option>
                    <option value="geometric_mean_bbox_extent">geometric_mean</option>
                    <option value="bbox_diagonal">bbox_diagonal</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {jobStartError && (
            <div
              role="alert"
              className="text-xs text-[#f2b5ae] bg-[#2a1513] border border-[#dc685c]/40 rounded px-3 py-2"
            >
              {jobStartError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onStartJob({
                  sizeMethod,
                  detectionOptions: {
                    confidence_threshold: confThreshold,
                    tile_size: tileSize,
                    tile_overlap_ratio: 0.15,
                    merge_strategy: mergeStrategy,
                    slicing_backend: 'builtin',
                  },
                })
              }
              disabled={!selectedImage || isStartingJob || isLocalOnly}
              title={
                isLocalOnly
                  ? 'Upload this scene to the FastAPI backend to run YOLO detection'
                  : undefined
              }
              className="ms-btn-primary flex-1"
            >
              {isStartingJob ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Submitting…</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {isLocalOnly
                      ? 'Local Preview (Upload to Run YOLO)'
                      : selectedImage
                        ? `Run Screening · ${selectedImage.source_image_id}`
                        : 'Select a Scene'}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenMap}
              disabled={!selectedImage}
              className="ms-btn-secondary shrink-0"
              title="Open selected scene in 2D map viewer"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Open Map</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
