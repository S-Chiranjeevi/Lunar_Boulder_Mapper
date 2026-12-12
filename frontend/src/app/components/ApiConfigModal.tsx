import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, Loader2, PlugZap, RotateCcw, X, XCircle } from 'lucide-react';
import {
  getConfiguredApiOrigin,
  getEnvApiOrigin,
  hasCustomApiOriginOverride,
  setConfiguredApiOrigin,
  testApiConnection,
  type ApiHealthStatus,
} from '../api/client';

interface ApiConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: () => void;
}

const API_ROUTES = [
  'POST  /api/v1/images',
  'GET   /api/v1/images',
  'GET   /api/v1/images/{image_id}/preview',
  'POST  /api/v1/jobs',
  'GET   /api/v1/jobs',
  'GET   /api/v1/jobs/{job_id}',
  'GET   /api/v1/jobs/{job_id}/results',
  'PATCH /api/v1/jobs/{job_id}/thresholds',
];

export function ApiConfigModal({ isOpen, onClose, onConnected }: ApiConfigModalProps) {
  const [originInput, setOriginInput] = useState<string>(() => getConfiguredApiOrigin());
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<ApiHealthStatus | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lunar-zeta-seven.vercel.app';
  const corsValue = `${currentOrigin},http://localhost:5173`;

  async function handleTestAndSave(e: React.FormEvent) {
    e.preventDefault();
    setConfiguredApiOrigin(originInput);
    setTesting(true);
    setStatus(null);
    const result = await testApiConnection();
    setStatus(result);
    setTesting(false);
    if (result.ok) {
      onConnected();
    }
  }

  function handleReset() {
    const fallback = setConfiguredApiOrigin('');
    setOriginInput(fallback);
    setStatus(null);
    onConnected();
  }

  function copyText(key: string, value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ms-panel w-full max-w-xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto border-[var(--ms-border-strong)]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--ms-border-subtle)] pb-3">
          <div>
            <h2 id="api-modal-title" className="text-sm font-semibold text-[#efece3]">
              FastAPI Backend Connection
            </h2>
            <p className="text-xs text-[#a8a498] mt-0.5">
              Point the frontend to a running MoonSafe FastAPI instance (no trailing slash).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ms-btn-ghost p-1"
            aria-label="Close API setup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleTestAndSave} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#efece3] font-medium">Backend Origin URL</span>
            <input
              type="url"
              value={originInput}
              onChange={(e) => setOriginInput(e.target.value)}
              placeholder="http://127.0.0.1:8000 or https://your-moonsafe-api.example.com"
              className="ms-input font-mono text-xs"
            />
            <span className="text-[11px] text-[#737067]">
              Build-time <code className="text-[#a8a498]">VITE_API_BASE_URL</code>:{' '}
              <code className="text-[#a8a498]">{getEnvApiOrigin() || 'not set (same-origin)'}</code>
            </span>
          </label>

          {status && (
            <div
              className={`rounded p-2.5 text-xs flex items-start gap-2 border ${
                status.ok
                  ? 'bg-[#13241c] border-[#5bb58b]/40 text-[#b5dec9]'
                  : 'bg-[#2a1513] border-[#dc685c]/40 text-[#f2b5ae]'
              }`}
            >
              {status.ok ? (
                <CheckCircle2 className="w-4 h-4 text-[#65b995] shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-[#dc685c] shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-medium">{status.message}</div>
                <div className="font-mono text-[11px] opacity-80 mt-0.5">{status.origin}</div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={testing} className="ms-btn-primary text-xs">
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5" />
              )}
              <span>{testing ? 'Testing…' : 'Save & Test'}</span>
            </button>
            {hasCustomApiOriginOverride() && (
              <button type="button" onClick={handleReset} className="ms-btn-secondary text-xs">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </form>

        <div className="border-t border-[var(--ms-border-subtle)] pt-3.5 flex flex-col gap-3">
          <div className="text-xs font-medium text-[#efece3]">Deployment Environment Reference</div>

          <div className="ms-well p-3 flex flex-col gap-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#737067]">Frontend (Vercel / Vite)</div>
                <code className="text-[#d9905b] font-mono text-[11px] break-all">
                  VITE_API_BASE_URL={originInput.trim() || 'https://your-fastapi-backend-host'}
                </code>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText('vercel', originInput.trim() || 'https://your-fastapi-backend-host')
                }
                className="ms-btn-secondary px-2 py-1 text-[11px] shrink-0"
              >
                {copiedKey === 'vercel' ? (
                  <Check className="w-3 h-3 text-[#65b995]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'vercel' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--ms-border-subtle)] pt-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#737067]">Backend (FastAPI CORS)</div>
                <code className="text-[#65b995] font-mono text-[11px] break-all">
                  MOONSAFE_CORS_ORIGINS={corsValue}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText('cors', corsValue)}
                className="ms-btn-secondary px-2 py-1 text-[11px] shrink-0"
              >
                {copiedKey === 'cors' ? (
                  <Check className="w-3 h-3 text-[#65b995]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'cors' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#737067] mb-1.5">Expected REST Endpoints</div>
            <div className="ms-well p-2.5 font-mono text-[11px] text-[#a8a498] grid grid-cols-1 sm:grid-cols-2 gap-1">
              {API_ROUTES.map((route) => (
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
