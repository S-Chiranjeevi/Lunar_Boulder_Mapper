import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Globe,
  Loader2,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  MOONSAFE_API_ROUTES,
  checkApiHealth,
  getApiBaseUrl,
  getEnvApiBaseUrl,
  hasCustomApiBaseUrl,
  setApiBaseUrl,
  validateApiBaseUrl,
  type ApiConnectionDiagnostics,
  type ApiConnectionStatus,
} from '../api/client';

export interface ApiConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected?: (baseUrl: string, diagnostics: ApiConnectionDiagnostics) => void;
  onBaseUrlSaved?: (baseUrl: string) => void;
  initialDiagnostics?: ApiConnectionDiagnostics | null;
}

const FALLBACK_ORIGIN = 'https://lunar-chiru9.vercel.app';

export function ApiConfigModal({
  isOpen,
  onClose,
  onConnected,
  onBaseUrlSaved,
  initialDiagnostics = null,
}: ApiConfigModalProps) {
  const [urlInput, setUrlInput] = useState<string>(() => getApiBaseUrl());
  const [connectionState, setConnectionState] = useState<ApiConnectionStatus>(
    initialDiagnostics ? initialDiagnostics.status : 'checking',
  );
  const [diagnostics, setDiagnostics] = useState<ApiConnectionDiagnostics | null>(
    initialDiagnostics,
  );
  const [elapsedWaitingSec, setElapsedWaitingSec] = useState(0);
  const [showTechnical, setShowTechnical] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const checkAbortRef = useRef<AbortController | null>(null);

  const runHealthCheck = useCallback(
    async (targetUrl: string, notifyIfConnected: boolean) => {
      checkAbortRef.current?.abort();
      const controller = new AbortController();
      checkAbortRef.current = controller;

      setConnectionState('checking');
      setElapsedWaitingSec(0);

      const startedAt = Date.now();
      const tickId = window.setInterval(() => {
        setElapsedWaitingSec(Math.floor((Date.now() - startedAt) / 1000));
      }, 500);

      try {
        const result = await checkApiHealth({
          baseUrl: targetUrl,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return result;

        setDiagnostics(result);
        setConnectionState(result.status);
        if (result.ok && notifyIfConnected) {
          onConnected?.(targetUrl, result);
        }
        return result;
      } finally {
        window.clearInterval(tickId);
      }
    },
    [onConnected],
  );

  useEffect(() => {
    if (!isOpen) {
      checkAbortRef.current?.abort();
      return;
    }

    const currentUrl = getApiBaseUrl();
    setUrlInput(currentUrl);
    setShowTechnical(false);

    if (initialDiagnostics) {
      setDiagnostics(initialDiagnostics);
      setConnectionState(initialDiagnostics.status);
      return;
    }

    void runHealthCheck(currentUrl, false);
    return () => {
      checkAbortRef.current?.abort();
    };
  }, [isOpen, initialDiagnostics, runHealthCheck]);

  if (!isOpen) {
    return null;
  }

  const validation = validateApiBaseUrl(urlInput);
  const envDefault = getEnvApiBaseUrl();
  const hasCustomOverride = hasCustomApiBaseUrl();
  const currentOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : FALLBACK_ORIGIN;
  const corsValue = `${currentOrigin},http://localhost:5173`;
  const effectivePreviewOrigin = validation.normalized || 'https://your-fastapi-backend-host';

  async function handleSaveAndCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!validation.valid) {
      setConnectionState('unavailable');
      setDiagnostics({
        status: 'unavailable',
        ok: false,
        baseUrl: urlInput.trim() || 'Same-origin (/api)',
        endpoint: '/health',
        checkedAt: new Date().toISOString(),
        latencyMs: null,
        httpStatus: null,
        screeningOnly: null,
        summary: validation.error ?? 'Backend API URL is invalid.',
        guidance: 'Fix the URL format or clear the field to use same-origin routes.',
        errorKind: 'invalid_url',
        technicalDetail: `Invalid input: "${urlInput}"`,
      });
      return;
    }

    const saved = setApiBaseUrl(validation.normalized);
    onBaseUrlSaved?.(saved);
    await runHealthCheck(saved, true);
  }

  function handleRetryCheck() {
    void runHealthCheck(validation.valid ? validation.normalized : getApiBaseUrl(), true);
  }

  function handleResetToDefault() {
    setApiBaseUrl('');
    const fallback = getApiBaseUrl();
    setUrlInput(fallback);
    onBaseUrlSaved?.(fallback);
    void runHealthCheck(fallback, true);
  }

  function copyText(key: string, value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  }

  const statusBadge =
    connectionState === 'checking'
      ? {
          label: 'Checking API…',
          classes: 'bg-sky-950/70 border-sky-500/40 text-sky-200',
        }
      : connectionState === 'reachable'
        ? {
            label: 'API Reachable',
            classes: 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200',
          }
        : {
            label: 'API Unavailable',
            classes: 'bg-amber-950/70 border-amber-500/40 text-amber-200',
          };

  return (
    <div
      className="fixed inset-0 z-[750] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-modal-title"
    >
      <div className="ms-panel hud-reticle w-full max-w-xl p-4 sm:p-6 flex flex-col gap-4 max-h-[92vh] overflow-y-auto hud-scroll">
        <div className="hud-reticle-tr-bl absolute inset-0 pointer-events-none" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
              <Server className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="api-modal-title" className="text-base font-semibold text-slate-100">
                  FastAPI Backend Connection
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-mono text-[10px] ${statusBadge.classes}`}
                >
                  {connectionState === 'checking' && <Loader2 className="w-3 h-3 animate-spin" />}
                  {connectionState === 'reachable' && <CheckCircle2 className="w-3 h-3" />}
                  {connectionState === 'unavailable' && <XCircle className="w-3 h-3" />}
                  <span>{statusBadge.label}</span>
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                This frontend is hosted statically. Connect it to your separately deployed FastAPI
                service for image ingestion, YOLO boulder screening, and RiskGrid scoring.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 cursor-pointer shrink-0"
            aria-label="Close API setup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* URL Form */}
        <form onSubmit={(e) => void handleSaveAndCheck(e)} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-slate-200 font-medium">Backend API Base URL</span>
            <input
              type="text"
              inputMode="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://your-moonsafe-api.example.com (blank = same-origin)"
              className="ms-input font-mono text-xs"
            />
            <span className="text-[11px] text-slate-400">
              Build-time default (<code>VITE_API_BASE_URL</code>):{' '}
              <code className="text-slate-300">{envDefault || 'not set (same-origin)'}</code>
            </span>
          </label>

          {/* Inline URL validation / HTTPS mixed-content guidance */}
          {!validation.valid && validation.error && (
            <div
              role="alert"
              className="rounded-lg p-2.5 text-xs bg-red-950/50 border border-red-500/40 text-red-200 flex items-start gap-2"
            >
              <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{validation.error}</span>
            </div>
          )}

          {validation.valid && validation.mixedContentWarning && (
            <div className="rounded-lg p-2.5 text-xs bg-amber-950/45 border border-amber-500/35 text-amber-100 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>
                <strong>HTTPS mismatch:</strong> This page is loaded over HTTPS, so browsers block
                requests to non-localhost <code>http://</code> backends. Use an{' '}
                <code>https://</code> endpoint.
              </span>
            </div>
          )}

          {validation.valid && validation.pathWarning && (
            <div className="rounded-lg p-2.5 text-xs bg-slate-900/80 border border-slate-700 text-slate-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <span>{validation.pathWarning}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={connectionState === 'checking'}
              className="ms-btn-primary text-xs"
            >
              {connectionState === 'checking' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5" />
              )}
              <span>
                {connectionState === 'checking' ? 'Checking /health…' : 'Save & Check Connection'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleRetryCheck}
              disabled={connectionState === 'checking'}
              className="ms-btn-secondary text-xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${connectionState === 'checking' ? 'animate-spin' : ''}`}
              />
              <span>Retry Check</span>
            </button>

            {hasCustomOverride && (
              <button
                type="button"
                onClick={handleResetToDefault}
                disabled={connectionState === 'checking'}
                className="ms-btn-secondary text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Default</span>
              </button>
            )}
          </div>
        </form>

        {/* Live Checking Banner & Slow Response Guidance */}
        {connectionState === 'checking' && (
          <div className="rounded-xl p-3 text-xs bg-sky-950/40 border border-sky-500/35 text-sky-100 flex items-start gap-2.5">
            <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0 mt-0.5" />
            <div className="flex flex-col gap-1">
              <div className="font-medium">
                Checking <code>GET /health</code> on{' '}
                <code>{validation.normalized || 'same-origin'}</code>…
              </div>
              {elapsedWaitingSec >= 3 && (
                <div className="text-[11px] text-sky-200/90">
                  The backend has not responded yet ({elapsedWaitingSec}s elapsed). Waiting for
                  server response or timeout…
                </div>
              )}
            </div>
          </div>
        )}

        {/* Diagnostics Card */}
        {connectionState !== 'checking' && diagnostics && (
          <div
            className={`rounded-xl p-3 text-xs flex flex-col gap-2 border ${
              diagnostics.ok
                ? 'bg-emerald-950/45 border-emerald-500/40 text-emerald-100'
                : 'bg-amber-950/40 border-amber-500/35 text-amber-100'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                {diagnostics.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-medium">{diagnostics.summary}</div>
                  {diagnostics.guidance && (
                    <div className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                      {diagnostics.guidance}
                    </div>
                  )}
                </div>
              </div>

              {!diagnostics.ok && (
                <button
                  type="button"
                  onClick={handleRetryCheck}
                  className="ms-btn-secondary text-[11px] py-1 px-2.5 shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>

            {diagnostics.technicalDetail && (
              <div className="border-t border-white/10 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTechnical((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono opacity-85 hover:opacity-100 cursor-pointer"
                >
                  {showTechnical ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  <span>Technical details</span>
                </button>

                {showTechnical && (
                  <div className="mt-2 bg-black/40 border border-white/10 rounded-lg p-2.5 font-mono text-[10px] space-y-1 break-all">
                    <div>endpoint: {diagnostics.endpoint}</div>
                    <div>
                      http_status: {diagnostics.httpStatus ?? 'none'} · error_kind:{' '}
                      {diagnostics.errorKind ?? 'none'} · latency_ms:{' '}
                      {diagnostics.latencyMs ?? 'null'}
                    </div>
                    <div>checked_at: {diagnostics.checkedAt}</div>
                    <div className="text-slate-300">{diagnostics.technicalDetail}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* HTTPS & CORS Configuration Guidance */}
        <div className="border-t border-slate-800 pt-3 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Globe className="w-4 h-4 text-sky-400 shrink-0" />
            <span>HTTPS &amp; CORS Setup for Separate Deployment</span>
          </div>

          <div className="ms-panel-elevated p-3 flex flex-col gap-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">
                  1. Frontend Environment Variable (HTTPS recommended)
                </div>
                <code className="text-sky-300 font-mono text-[11px] break-all">
                  VITE_API_BASE_URL={effectivePreviewOrigin}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText('vercel', effectivePreviewOrigin)}
                className="ms-btn-secondary px-2.5 py-1 text-[11px] shrink-0"
              >
                {copiedKey === 'vercel' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'vercel' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">
                  2. FastAPI CORS Allow-List Environment Variable
                </div>
                <code className="text-emerald-300 font-mono text-[11px] break-all">
                  MOONSAFE_CORS_ORIGINS={corsValue}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText('cors', corsValue)}
                className="ms-btn-secondary px-2.5 py-1 text-[11px] shrink-0"
              >
                {copiedKey === 'cors' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'cors' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Actual Backend API Routes */}
          <div>
            <div className="text-[11px] text-slate-400 mb-1.5">
              FastAPI Endpoints Used by MoonSafe
            </div>
            <div className="bg-[#06090f] border border-slate-800 rounded-lg p-2.5 font-mono text-[10px] text-slate-300 grid grid-cols-1 sm:grid-cols-2 gap-1">
              {MOONSAFE_API_ROUTES.map((route) => (
                <div key={route} className="truncate">
                  {route}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
