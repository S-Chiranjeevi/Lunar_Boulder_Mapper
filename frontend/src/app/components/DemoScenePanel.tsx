import { useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, FileImage, Loader2, PlugZap, Upload } from 'lucide-react';
import { ApiError, uploadImage } from '../api/client';
import type { ImageUploadResponse } from '../types/contracts';

interface DemoScenePanelProps {
  apiConnected: boolean | null;
  onOpenApiSetup: () => void;
  onUploaded: (response: ImageUploadResponse) => void;
}

const LROC_THUMBNAIL_BROWSER = 'https://data.lroc.im-ldi.com/lroc/thumbnails';

export function DemoScenePanel({ apiConnected, onOpenApiSetup, onUploaded }: DemoScenePanelProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [productId, setProductId] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  function handleFileSelection(file: File | null) {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!file) {
      setImageFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setImageFile(null);
      setErrorMessage('Choose the PNG browse image from the LROC product page.');
      return;
    }

    setImageFile(file);
  }

  async function handleUpload() {
    const normalizedProductId = productId.trim();
    if (!imageFile) {
      setErrorMessage('Choose an LROC browse PNG first.');
      return;
    }
    if (!normalizedProductId) {
      setErrorMessage('Enter the NAC product ID shown on the LROC product page.');
      return;
    }

    setIsUploading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await uploadImage({
        file: imageFile,
        sourceImageId: normalizedProductId,
        coverage: 'missing',
      });
      onUploaded(response);
      setSuccessMessage(
        `${normalizedProductId} added (${response.metadata.width_px} × ${response.metadata.height_px} px). Select it in the image library to try the screening flow; results remain uncertain without verified scale and coverage.`,
      );
      setImageFile(null);
      if (imageInputRef.current) imageInputRef.current.value = '';
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Unable to upload this browse image. Check the FastAPI backend connection and try again.',
      );
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <section className="ms-panel p-5 flex flex-col gap-4" aria-labelledby="demo-scene-heading">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="max-w-3xl">
          <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400">
            QUICK START / OFFICIAL BROWSE IMAGE
          </div>
          <h2 id="demo-scene-heading" className="text-base font-semibold text-slate-50 mt-0.5">
            Try a sample scene
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            This checkout has no verified demo raster bundled. Use a small NAC browse PNG from the
            official LROC browser instead of downloading a full-resolution strip.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[10px] font-mono uppercase tracking-wider px-2.5 py-1 rounded-full border ${
              apiConnected === true
                ? 'text-emerald-300 bg-emerald-950/50 border-emerald-500/30'
                : apiConnected === false
                  ? 'text-amber-200 bg-amber-950/45 border-amber-500/35'
                  : 'text-slate-300 bg-slate-900 border-slate-700'
            }`}
          >
            {apiConnected === true ? 'API connected' : apiConnected === false ? 'API setup needed' : 'Checking API'}
          </span>
          {apiConnected === false && (
            <button type="button" onClick={onOpenApiSetup} className="ms-btn-secondary text-xs">
              <PlugZap className="w-3.5 h-3.5" />
              <span>Configure API</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_auto] gap-3 items-stretch">
        <a
          href={LROC_THUMBNAIL_BROWSER}
          target="_blank"
          rel="noreferrer"
          className="ms-panel-elevated p-3.5 flex items-start gap-3 hover:border-sky-500/45 transition-colors"
        >
          <span className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-400/25 flex items-center justify-center text-sky-300 shrink-0">
            <ExternalLink className="w-4 h-4" />
          </span>
          <span>
            <span className="block text-xs font-medium text-slate-100">1. Open LROC Thumbnail Browser</span>
            <span className="block text-[11px] text-slate-400 mt-1">
              Open a NAC product and save its browse PNG. Keep the product ID for attribution.
            </span>
          </span>
        </a>

        <div className="ms-panel-elevated p-3.5 flex flex-col gap-2.5">
          <div className="flex items-start gap-3">
            <span className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shrink-0">
              <FileImage className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-100">2. Choose the browse PNG</p>
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                {imageFile ? imageFile.name : 'Small preview image; no full strip required.'}
              </p>
            </div>
            <input
              ref={imageInputRef}
              type="file"
              accept=".png,image/png"
              className="sr-only"
              onChange={(event) => handleFileSelection(event.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="ms-btn-secondary text-xs shrink-0"
            >
              {imageFile ? 'Change' : 'Choose PNG'}
            </button>
          </div>
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            <span>NAC product ID (from the source page)</span>
            <input
              type="text"
              value={productId}
              onChange={(event) => setProductId(event.target.value)}
              placeholder="e.g. M1234567890L"
              className="ms-input font-mono text-xs"
            />
          </label>
        </div>

        <div className="flex flex-col justify-center gap-2">
          <button
            type="button"
            onClick={() => void handleUpload()}
            disabled={isUploading || !imageFile || !productId.trim()}
            className="ms-btn-primary text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{isUploading ? 'Uploading…' : 'Upload sample'}</span>
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 text-[11px] text-amber-100/90">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
        <p>
          Browse PNGs are reduced previews. This flow deliberately sends no GSD or coverage metadata
          and marks coverage missing, so the API must keep physical risk cells uncertain. This is a
          screening-only prototype, not a landing or traverse safety decision.
        </p>
      </div>

      {apiConnected === false && (
        <p className="text-[11px] text-amber-200/85">
          Configure the FastAPI backend before uploading. A static frontend alone cannot ingest the
          image or run screening.
        </p>
      )}

      {errorMessage && (
        <p role="alert" className="text-xs text-red-200 bg-red-950/45 border border-red-500/35 rounded-xl p-3">
          {errorMessage}
        </p>
      )}
      {successMessage && (
        <p role="status" className="text-xs text-emerald-200 bg-emerald-950/40 border border-emerald-500/35 rounded-xl p-3">
          {successMessage}
        </p>
      )}
    </section>
  );
}
