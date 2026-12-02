import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Plug,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import {
  formatBackendError,
  type ApiConnectionDiagnostics,
  type ApiConnectionStatus,
  type BackendJobStatusFields,
} from '../api/client';
import type { JobStatus, JobStatusResponse } from '../types/contracts';

interface JobStatusPanelProps {
  job: (JobStatusResponse & BackendJobStatusFields) | null;
  pollingError: string | null;
  isPolling: boolean;
  onOpenAnalysis: () => void;
  onRetryPoll: () => void;
  apiStatus?: ApiConnectionStatus;
  apiDiagnostics?: ApiConnectionDiagnostics | null;
  pollingErrorDetail?: string | null;
  onOpenApiConfig?: () => void;
  onRetryConnection?: () => void;
}

const STATUS_BADGES: Record<JobStatus, { label: string; classes: string; description: string }> = {
  queued: {
    label: 'Queued',
    classes: 'bg-slate-800 text-slate-200 border-slate-600/60',
    description: 'Job submitted to FastAPI and waiting for a background worker.',
  },
  running: {
    label: 'Running',
    classes: 'bg-sky-950/70 text-sky-300 border-sky-500/40',
    description: 'Executing detection, 2D coordinate mapping, and RiskGrid calculation.',
  },
  completed: {
    label: 'Completed',
    classes: 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40',
    description: 'Screening job finished. Open the 2D Hazard Map to inspect detections and cells.',
  },
  failed: {
    label: 'Failed',
    classes: 'bg-red-950/70 text-red-300 border-red-500/40',
    description: 'Screening job stopped before producing results.',
  },
};

const PIPELINE_STAGES = [
  { key: 'queued', label: 'Queued' },
  { key: 'detect', label: 'Detect' },
  { key: 'geospatial', label: 'Geospatial' },
  { key: 'risk_grid', label: 'RiskGrid' },
  { key: 'done', label: 'Done' },
] as const;

function resolveActiveStageIndex(status: JobStatus, stage?: string): number {
  if (status === 'completed' || stage === 'done') return 4;
  if (stage === 'risk_grid') return 3;
  if (stage === 'geospatial') return 2;
  if (stage === 'detect' || status === 'running') return 1;
  return 0;
}

function getFailureGuidance(code?: string): string | null {
  switch (code) {
    case 'missing_model_weights':
      return 'Detector weights are not configured on the FastAPI backend. No detections were fabricated.';
    case 'unavailable_georeferencing':
      return 'Reliable lunar georeferencing was required but missing or unreliable for this image.';
    case 'risk_module_unavailable':
      return 'The backend RiskGrid scoring module is not configured in this deployment.';
    case 'unsupported_imagery':
      return 'The uploaded image or metadata manifest could not be decoded.';
    default:
      return null;
  }
}

export function JobStatusPanel({
  job,
  pollingError,
  isPolling,
  onOpenAnalysis,
  onRetryPoll,
  apiStatus,
  apiDiagnostics,
  pollingErrorDetail,
  onOpenApiConfig,
  onRetryConnection,
}: JobStatusPanelProps) {
  const [showJobTechnical, setShowJobTechnical] = useState(false);
  const [showPollTechnical, setShowPollTechnical] = useState(false);
  const [waitingSeconds, setWaitingSeconds] = useState(0);

  const isInFlight = Boolean(isPolling || job?.status === 'queued' || job?.status === 'running');

  useEffect(() => {
    if (!isInFlight) {
      setWaitingSeconds(0);
      return;
    }

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setWaitingSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [isInFlight, job?.job_id, job?.status, job?.stage]);

  const resolvedProfile =
    job?.threshold_profile ?? job?.threshold_config?.threshold_profile ?? 'custom';
  const resolvedStage = job?.stage ?? job?.model_status ?? (job ? job.status : undefined);
  const formattedJobError = job?.error ? formatBackendError(job.error) : null;
  const activeStageIdx = job ? resolveActiveStageIndex(job.status, job.stage) : 0;
  const failureGuidance = getFailureGuidance(formattedJobError?.code);

  return (
    <section className="ms-panel p-5 flex flex-col gap-4" aria-labelledby="job-status-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="job-status-heading" className="text-base font-semibold text-slate-100">
            3. Processing Status &amp; Hazard Map Handoff
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Tracks FastAPI connection health, job queue/run state, and 2D RiskGrid availability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {apiStatus && (
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded-md border inline-flex items-center gap-1.5 ${
                apiStatus === 'checking'
                  ? 'bg-sky-950/60 text-sky-200 border-sky-500/40'
                  : apiStatus === 'reachable'
                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                    : 'bg-amber-950/60 text-amber-200 border-amber-500/40'
              }`}
            >
              {apiStatus === 'checking' && <Loader2 className="w-3 h-3 animate-spin" />}
              {apiStatus === 'reachable' && <CheckCircle2 className="w-3 h-3" />}
              {apiStatus === 'unavailable' && <WifiOff className="w-3 h-3" />}
              <span>
                {apiStatus === 'checking'
                  ? 'API Checking'
                  : apiStatus === 'reachable'
                    ? 'API Reachable'
                    : 'API Unavailable'}
              </span>
            </span>
          )}

          {job && (
            <span
              className={`text-xs font-mono px-2.5 py-1 rounded-md border inline-flex items-center gap-1.5 ${
                STATUS_BADGES[job.status].classes
              }`}
            >
              {job.status === 'queued' && <Clock className="w-3.5 h-3.5" />}
              {job.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {job.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
              {job.status === 'failed' && <AlertCircle className="w-3.5 h-3.5" />}
              <span>{STATUS_BADGES[job.status].label}</span>
            </span>
          )}
        </div>
      </div>

      {/* API checking or unavailable banner */}
      {apiStatus === 'checking' && !job && (
        <div className="ms-panel-elevated p-3 text-xs text-sky-200 flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
          <span>Checking FastAPI backend reachability…</span>
        </div>
      )}

      {apiStatus === 'unavailable' && (
        <div
          role="status"
          className="bg-amber-950/35 border border-amber-500/35 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Plug className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-medium text-amber-100">
                {apiDiagnostics?.summary ?? 'Backend API is currently unavailable'}
              </p>
              <p className="text-amber-100/85 mt-0.5 leading-relaxed">
                {apiDiagnostics?.guidance ??
                  'Check your FastAPI backend URL or retry the health check before running server screening.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onRetryConnection && (
              <button
                type="button"
                onClick={onRetryConnection}
                className="ms-btn-secondary text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Check</span>
              </button>
            )}
            {onOpenApiConfig && (
              <button
                type="button"
                onClick={onOpenApiConfig}
                className="ms-btn-secondary text-xs"
              >
                <span>API Setup</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Empty pre-job state */}
      {!job && !pollingError && (
        <div className="ms-panel-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-slate-200">
                No screening job started in this session
              </p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Select an uploaded image and start a job. If detector weights are missing on the
                backend, MoonSafe reports the failure state explicitly without fabricating detections.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenAnalysis}
            className="ms-btn-secondary text-xs shrink-0"
          >
            <span>Open 2D Hazard Map</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Polling error state with progressive technical detail & retry */}
      {pollingError && (
        <div
          role="alert"
          className="bg-red-950/45 border border-red-500/40 rounded-xl p-4 flex flex-col gap-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-red-200">
                Could not refresh job status
              </p>
              <p className="text-xs text-red-200/90 mt-0.5 leading-relaxed">{pollingError}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" onClick={onRetryPoll} className="ms-btn-secondary text-xs">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Status Check</span>
              </button>
              {onOpenApiConfig && (
                <button
                  type="button"
                  onClick={onOpenApiConfig}
                  className="ms-btn-secondary text-xs"
                >
                  <span>API Setup</span>
                </button>
              )}
            </div>
          </div>

          {pollingErrorDetail && (
            <div className="border-t border-red-500/25 pt-2">
              <button
                type="button"
                onClick={() => setShowPollTechnical((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-red-200/80 hover:text-red-100 cursor-pointer"
              >
                {showPollTechnical ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Technical details</span>
              </button>
              {showPollTechnical && (
                <div className="mt-2 bg-black/40 border border-red-500/25 rounded-lg p-2.5 font-mono text-[10px] text-red-100/90 break-all">
                  {pollingErrorDetail}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Active / Completed / Failed job details */}
      {job && (
        <div className="ms-panel-elevated p-4 flex flex-col gap-3.5">
          {/* Plain-language status summary + slow-response notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-200">{STATUS_BADGES[job.status].description}</span>
            {isPolling && (
              <span className="font-mono text-[11px] text-sky-300 inline-flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Polling backend…</span>
              </span>
            )}
          </div>

          {/* Discrete backend stage milestones (no invented progress percentages) */}
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Job pipeline stages">
            {PIPELINE_STAGES.map((stageItem, idx) => {
              const isCompletedStage =
                job.status === 'completed' ||
                (job.status === 'failed'
                  ? idx === 0 && Boolean(job.started_at)
                  : idx < activeStageIdx);
              const isCurrentStage =
                job.status !== 'completed' && job.status !== 'failed' && idx === activeStageIdx;

              return (
                <span
                  key={stageItem.key}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                    isCompletedStage
                      ? 'bg-emerald-950/60 border-emerald-500/35 text-emerald-300'
                      : isCurrentStage
                        ? 'bg-sky-950/70 border-sky-400/50 text-sky-200'
                        : 'bg-slate-900/70 border-slate-700/60 text-slate-500'
                  }`}
                >
                  {stageItem.label}
                </span>
              );
            })}
            {job.status === 'failed' && (
              <span className="px-2 py-0.5 rounded font-mono text-[10px] border bg-red-950/70 border-red-500/45 text-red-200">
                Failed
              </span>
            )}
          </div>

          {!pollingError && isInFlight && waitingSeconds >= 8 && (
            <div className="text-xs text-amber-100 bg-amber-950/35 border border-amber-500/30 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>
                The API has not reported a new state change yet ({waitingSeconds}s waiting). Larger
                images or busy queues can take longer to respond.
              </span>
              <button
                type="button"
                onClick={onRetryPoll}
                className="ms-btn-secondary text-[11px] py-1 px-2.5 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Check Now</span>
              </button>
            </div>
          )}

          {/* Metadata grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-slate-400">Job ID</div>
              <div className="font-mono text-slate-100 truncate mt-0.5">{job.job_id}</div>
            </div>
            <div>
              <div className="text-slate-400">Image ID</div>
              <div className="font-mono text-slate-100 truncate mt-0.5">{job.image_id}</div>
            </div>
            <div>
              <div className="text-slate-400">Profile</div>
              <div className="font-mono text-slate-100 capitalize mt-0.5">{resolvedProfile}</div>
            </div>
            <div>
              <div className="text-slate-400">Backend Stage</div>
              <div className="font-mono text-slate-100 truncate mt-0.5">
                {resolvedStage ?? job.status}
              </div>
            </div>
          </div>

          {job.status_message && (
            <div className="text-xs text-slate-300 bg-[#0e131d] border border-slate-800 rounded-lg p-3">
              {job.status_message}
            </div>
          )}

          {formattedJobError && (
            <div
              role="alert"
              className="text-xs text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3 flex flex-col gap-2"
            >
              <div>
                <strong>Job Error:</strong> {formattedJobError.summary}
              </div>
              {failureGuidance && <div className="text-red-100/90">{failureGuidance}</div>}

              {formattedJobError.technicalDetail && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowJobTechnical((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-red-200/80 hover:text-red-100 cursor-pointer"
                  >
                    {showJobTechnical ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>Technical details</span>
                  </button>
                  {showJobTechnical && (
                    <div className="mt-1.5 bg-black/40 border border-red-500/25 rounded p-2 font-mono text-[10px] break-all">
                      {formattedJobError.technicalDetail}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] font-mono text-slate-400">
              {job.model_version
                ? `model_version: ${job.model_version}`
                : job.completed_at
                  ? `completed_at: ${job.completed_at}`
                  : job.started_at
                    ? `started_at: ${job.started_at}`
                    : 'Screening-only workflow (not flight-certified)'}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {(job.status === 'queued' || job.status === 'running') && (
                <button type="button" onClick={onRetryPoll} className="ms-btn-secondary text-xs">
                  <RefreshCw className={`w-3.5 h-3.5 ${isPolling ? 'animate-spin' : ''}`} />
                  <span>Refresh Status</span>
                </button>
              )}
              <button type="button" onClick={onOpenAnalysis} className="ms-btn-primary text-xs">
                <span>Open 2D Hazard Map</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
