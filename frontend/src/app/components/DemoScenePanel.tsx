import { useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Map as MapIcon,
  Plug,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, uploadImage } from '../api/client';
import type { ImageMetadata, ImageUploadResponse } from '../types/contracts';

export const DEMO_NAC_ASSET = {
  imageId: 'pia13648_m139802338l_demo',
  sourceImageId: 'M139802338L',
  photojournalId: 'PIA13648',
  title: 'Boulder Trails in Menelaus Crater',
  credit: 'NASA/GSFC/Arizona State University',
  sourceUrl: 'https://science.nasa.gov/photojournal/boulder-trails-in-menelaus-crater/',
  publicPath: '/demo/PIA13648_M139802338L.jpg',
  widthPx: 1000,
  heightPx: 1000,
  captionWidthNote: '~500 m scene width reported in NASA browse caption (uncalibrated JPEG)',
} as const;

interface DemoScenePanelProps {
  open: boolean;
  apiConnected: boolean | null;
  onClose: () => void;
  onDemoUploaded: (response: ImageUploadResponse) => void;
  onDemoPreviewFallback: (metadata: ImageMetadata, previewUrl: string) => void;
  onOpenUserUpload: () => void;
  onOpenApiConfig: () => void;
}

export function DemoScenePanel({
  open,
  apiConnected,
  onClose,
  onDemoUploaded,
  onDemoPreviewFallback,
  onOpenUserUpload,
  onOpenApiConfig,
}: DemoScenePanelProps) {
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  async function handleTrySampleScene() {
    setIsLoadingDemo(true);
    setStatusNotice(null);
    setErrorNotice(null);

    try {
      const fetchResp = await fetch(DEMO_NAC_ASSET.publicPath);
      if (!fetchResp.ok) {
        throw new Error(`Could not load demo asset (${fetchResp.status})`);
      }
      const blob = await fetchResp.blob();
      const file = new File([blob], 'PIA13648_M139802338L.jpg', {
        type: blob.type || 'image/jpeg',
      });

      try {
        // Attempt real ingestion through the shared backend upload API without inventing GSD or coverage.
        const uploaded = await uploadImage({
          file,
          sourceImageId: DEMO_NAC_ASSET.sourceImageId,
          coverage: 'missing',
        });
        setStatusNotice(
          'Uploaded official NASA browse sample via backend API. Because scale (m/px) and coverage are unverified, it opens in preview-only image_px mode.',
        );
        onDemoUploaded(uploaded);
        onClose();
      } catch (err) {
        const isUnreachable =
          err instanceof ApiError &&
          (err.status === 404 || err.status === 0 || err.status >= 500);

        if (!isUnreachable) {
          throw err;
        }

        // Backend API not configured on this static host: open verified preview-only asset locally in 2D map.
        const previewUrl = URL.createObjectURL(blob);
        const previewMeta: ImageMetadata = {
          image_id: DEMO_NAC_ASSET.imageId,
          source_image_id: DEMO_NAC_ASSET.sourceImageId,
          width_px: DEMO_NAC_ASSET.widthPx,
          height_px: DEMO_NAC_ASSET.heightPx,
          gsd_x_m_per_px: null,
          gsd_y_m_per_px: null,
          coverage: 'missing',
          coordinate_frame: 'image_px',
          image_to_lunar: null,
        };
        setStatusNotice(
          'Backend API is not configured on this host — opened official NASA browse asset in preview-only 2D map (no detections or risk classifications fabricated).',
        );
        onDemoPreviewFallback(previewMeta, previewUrl);
      }
    } catch (err) {
      setErrorNotice(
        err instanceof Error
          ? err.message
          : 'Unable to load the demo NAC browse image. Use the guided upload flow instead.',
      );
    } finally {
      setIsLoadingDemo(false);
    }
  }

  return (
    <section
      aria-label="Try a sample NAC scene"
      className="ms-panel hud-reticle w-[360px] max-w-[calc(100vw-2rem)] p-3.5 flex flex-col gap-2.5 text-xs shadow-2xl hud-animate-in"
    >
      <div className="hud-reticle-tr-bl absolute inset-0 pointer-events-none" />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/40 flex items-center justify-center text-sky-300 shrink-0">
            <ImageIcon className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Fast Judge Demo</h2>
            <p className="font-mono text-[10px] text-sky-300">
              Official LRO LROC NAC Browse Asset ({DEMO_NAC_ASSET.photojournalId})
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close demo panel"
          className="text-slate-400 hover:text-slate-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Preview thumbnail + provenance */}
      <div className="ms-panel-elevated p-2.5 flex items-start gap-3">
        <img
          src={DEMO_NAC_ASSET.publicPath}
          alt={`${DEMO_NAC_ASSET.title} (${DEMO_NAC_ASSET.sourceImageId})`}
          className="w-16 h-16 rounded border border-slate-700 object-cover bg-black shrink-0"
        />
        <div className="min-w-0 flex flex-col gap-1">
          <div className="text-xs font-semibold text-slate-100 truncate">
            {DEMO_NAC_ASSET.title}
          </div>
          <div className="font-mono text-[10px] text-slate-300">
            Frame: {DEMO_NAC_ASSET.sourceImageId} · {DEMO_NAC_ASSET.widthPx}×
            {DEMO_NAC_ASSET.heightPx} px
          </div>
          <div className="text-[11px] text-slate-400">
            Credit: {DEMO_NAC_ASSET.credit} ·{' '}
            <a
              href={DEMO_NAC_ASSET.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-sky-300 hover:text-sky-200 underline"
            >
              <span>NASA Source</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>
      </div>

      {/* Honest preview-only / uncalibrated scale notice */}
      <div className="bg-purple-950/35 border border-purple-500/35 rounded-lg p-2.5 flex items-start gap-2 text-[11px] text-purple-100">
        <AlertTriangle className="w-4 h-4 text-purple-300 shrink-0 mt-0.5" />
        <div>
          <strong>Preview-Only / Scale &amp; Coverage Uncertain:</strong>{' '}
          {DEMO_NAC_ASSET.captionWidthNote}. Calibrated GSD (<code>m/px</code>), coverage masks,
          and <code>image_to_lunar</code> transform are absent, so this browse sample cannot produce
          physical Safe/Caution/Unsafe terrain classifications.
        </div>
      </div>

      {/* API configuration note when backend is offline */}
      {apiConnected === false && (
        <div className="bg-amber-950/35 border border-amber-500/30 rounded-lg p-2.5 flex items-start justify-between gap-2 text-[11px] text-amber-100">
          <div className="flex items-start gap-2">
            <Plug className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
            <span>
              <strong>Backend API not configured:</strong> Set <code>VITE_API_BASE_URL</code> or
              connect a FastAPI endpoint to run server upload &amp; YOLO screening.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenApiConfig}
            className="text-[10px] font-mono text-sky-300 hover:text-sky-200 underline shrink-0 cursor-pointer"
          >
            Configure
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="text-[11px] text-sky-200 bg-sky-950/45 border border-sky-400/30 rounded-lg p-2.5">
          {statusNotice}
        </div>
      )}

      {errorNotice && (
        <div
          role="alert"
          className="text-[11px] text-red-200 bg-red-950/50 border border-red-500/40 rounded-lg p-2.5"
        >
          {errorNotice}
        </div>
      )}

      {/* Primary Actions */}
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={() => void handleTrySampleScene()}
          disabled={isLoadingDemo}
          className="ms-btn-primary text-xs flex-1"
        >
          {isLoadingDemo ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Loading NASA NAC Sample…</span>
            </>
          ) : (
            <>
              <MapIcon className="w-3.5 h-3.5" />
              <span>Try a sample scene</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenUserUpload}
          className="ms-btn-secondary text-xs shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload Your Image</span>
        </button>
      </div>

      {/* Guided upload fallback instructions + screening-only disclaimer */}
      <div className="border-t border-sky-400/15 pt-2 flex flex-col gap-1 text-[10px] text-slate-400">
        <div>
          <strong className="text-slate-300">Have your own LRO NAC raster?</strong> Upload a PNG,
          JPEG, or TIFF with a sidecar <code>.json</code> manifest (<code>gsd_x_m_per_px</code>,{' '}
          <code>coverage</code>, optional <code>image_to_lunar</code>) for scaled screening.
        </div>
        <div className="flex items-center gap-1.5 text-amber-200/90 font-mono">
          <ShieldAlert className="w-3 h-3 shrink-0" />
          <span>SCREENING ONLY · NOT MISSION-CERTIFIED GUIDANCE</span>
        </div>
      </div>
    </section>
  );
}
