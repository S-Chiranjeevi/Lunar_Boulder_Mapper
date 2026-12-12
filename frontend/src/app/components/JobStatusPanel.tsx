import { AlertCircle, ArrowRight, CheckCircle2, Clock, Loader2, ShieldAlert, Sparkles } from 'lucide-react';
import type { JobStatus, JobStatusResponse, LandingAdvice, LandingAdviceError } from '../types/contracts';

interface JobStatusPanelProps {
  job: JobStatusResponse | null;
  sceneJobs: JobStatusResponse[];
  landingAdvice?: LandingAdvice | null;
  landingAdviceError?: LandingAdviceError | null;
  detectionCount?: number;
  pollingError: string | null;
  isPolling: boolean;
  onSelectJob: (job: JobStatusResponse) => void;
  onOpenAnalysis: () => void;
  onRetryPoll: () => void;
}

const PIPELINE_STAGES = [
  { key: 'queued', label: 'queued' },
  { key: 'detect', label: 'yolo_cv' },
  { key: 'geospatial', label: 'geo' },
  { key: 'risk_grid', label: 'risk_grid' },
  { key: 'landing_consensus', label: 'ml+gemini' },
  { key: 'done', label: 'done' },
] as const;

const STATUS_BADGES: Record<JobStatus, { label: string; classes: string }> = {
  queued: {
    label: 'Queued',
    classes: 'bg-[var(--ms-bg-elevated)] text-[#a8a498] border-[var(--ms-border-strong)]',
  },
  running: {
    label: 'Running',
    classes: 'bg-[#dda84d]/10 text-[#e3b35c] border-[#dda84d]/35',
  },
  completed: {
    label: 'Completed',
    classes: 'bg-[#5bb58b]/10 text-[#65b995] border-[#5bb58b]/35',
  },
  failed: {
    label: 'Failed',
    classes: 'bg-[#dc685c]/10 text-[#eb9d94] border-[#dc685c]/35',
  },
};

export function JobStatusPanel({
  job,
  sceneJobs,
  landingAdvice,
  landingAdviceError,
  detectionCount,
  pollingError,
  onSelectJob,
  onOpenAnalysis,
  onRetryPoll,
}: JobStatusPanelProps) {
  const currentStage = job?.stage ?? (job?.status === 'completed' ? 'done' : job?.status);
  const currentStageIndex = PIPELINE_STAGES.findIndex((item) => item.key === currentStage);

  return (
    <section className="ms-panel p-4 flex flex-col gap-3" aria-labelledby="job-status-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h2 id="job-status-heading" className="text-sm font-semibold text-[#efece3]">
            Screening Run
          </h2>
          {job && (
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded border inline-flex items-center gap-1.5 ${
                STATUS_BADGES[job.status].classes
              }`}
            >
              {(job.status === 'queued' || job.status === 'running') && (
                <Loader2 className="w-3 h-3 animate-spin" />
              )}
              {job.status === 'completed' && <CheckCircle2 className="w-3 h-3" />}
              {job.status === 'failed' && <AlertCircle className="w-3 h-3" />}
              {job.status === 'queued' && <Clock className="w-3 h-3" />}
              <span>{STATUS_BADGES[job.status].label}</span>
            </span>
          )}
        </div>

        {sceneJobs.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-[#a8a498]">
            <span>History:</span>
            <select
              value={job?.job_id ?? ''}
              onChange={(e) => {
                const match = sceneJobs.find((item) => item.job_id === e.target.value);
                if (match) onSelectJob(match);
              }}
              className="ms-input py-1 px-2 text-xs font-mono w-auto"
            >
              {sceneJobs.map((item) => (
                <option key={item.job_id} value={item.job_id}>
                  {item.job_id} ({item.status} · {item.threshold_profile ?? 'custom'})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {!job && !pollingError && (
        <div className="ms-well px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#a8a498]">
            No screening run active for the selected scene. Click{' '}
            <strong className="text-[#efece3] font-medium">Run Screening</strong> to detect boulder
            candidates, or open the 2D viewer to inspect the raster preview.
          </p>
          <button type="button" onClick={onOpenAnalysis} className="ms-btn-secondary text-xs shrink-0">
            <span>Preview in Map</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {pollingError && (
        <div
          role="alert"
          className="bg-[#2a1513] border border-[#dc685c]/40 rounded p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          <div className="text-xs text-[#f2b5ae]">
            <span className="font-medium">Status poll failed:</span> {pollingError}
          </div>
          <button type="button" onClick={onRetryPoll} className="ms-btn-secondary text-xs shrink-0">
            Retry
          </button>
        </div>
      )}

      {job && (
        <div className="ms-well p-3.5 flex flex-col gap-3">
          {/* Stage Pipeline */}
          {job.status !== 'failed' && (
            <div className="grid grid-cols-6 gap-1.5" aria-label="Pipeline stage">
              {PIPELINE_STAGES.map(({ key, label }, idx) => {
                const isDone =
                  job.status === 'completed' || (currentStageIndex > idx && currentStageIndex !== -1);
                const isCurrent = job.status !== 'completed' && currentStageIndex === idx;
                return (
                  <div key={key} className="flex flex-col gap-1">
                    <div
                      className={`h-1 rounded-sm transition-colors ${
                        isDone
                          ? 'bg-[#5bb58b]'
                          : isCurrent
                            ? 'bg-[var(--ms-accent)]'
                            : 'bg-[var(--ms-border-subtle)]'
                      }`}
                    />
                    <span
                      className={`text-[10px] font-mono truncate ${
                        isDone || isCurrent ? 'text-[#efece3]' : 'text-[#737067]'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-[#737067]">Job ID</div>
              <div className="font-mono text-[#efece3] truncate mt-0.5">{job.job_id}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#737067]">Image ID</div>
              <div className="font-mono text-[#efece3] truncate mt-0.5">{job.image_id}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#737067]">Profile</div>
              <div className="font-mono text-[#efece3] capitalize mt-0.5">
                {job.threshold_profile ?? 'custom'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#737067]">Stage</div>
              <div className="font-mono text-[#efece3] truncate mt-0.5">
                {job.stage ?? job.status}
              </div>
            </div>
          </div>

          {job.error && (
            <div
              role="alert"
              className="text-xs text-[#f2b5ae] bg-[#2a1513] border border-[#dc685c]/40 rounded px-3 py-2"
            >
              <strong>Error:</strong> {job.error}
            </div>
          )}

          {job.status === 'completed' && landingAdvice && (
            <div className="rounded border border-[var(--ms-accent)]/35 bg-[var(--ms-bg-surface)] p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#efece3]">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                  <span>
                    Collective ML + Gemini:{' '}
                    {landingAdvice.consensus_status === 'joint_recommended'
                      ? `Safe Pick ${landingAdvice.joint_winner_id}`
                      : landingAdvice.consensus_status === 'conditional_consensus'
                        ? `Conditional Pick ${landingAdvice.joint_winner_id}`
                        : 'No Mutually Safe Zone'}
                  </span>
                </span>
                <span className="font-mono text-[11px] text-[#a8a498] tabular-nums">
                  {typeof detectionCount === 'number' ? `${detectionCount} boulders · ` : ''}
                  ML {Math.round(landingAdvice.ml_weight * 100)}% / Gemini{' '}
                  {Math.round(landingAdvice.gemini_weight * 100)}%
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                <div className="rounded bg-[var(--ms-bg-well)] px-2 py-1">
                  <div className="text-[10px] text-[#737067]">ML Solo</div>
                  <div className="text-[#4cc9f0] font-semibold">
                    {landingAdvice.ml_solo_winner_id ?? '—'}
                  </div>
                </div>
                <div className="rounded bg-[var(--ms-bg-well)] px-2 py-1">
                  <div className="text-[10px] text-[#737067]">Gemini Solo</div>
                  <div className="text-[#d9905b] font-semibold">
                    {landingAdvice.gemini_solo_winner_id ?? '—'}
                  </div>
                </div>
                <div className="rounded bg-[var(--ms-bg-well)] px-2 py-1">
                  <div className="text-[10px] text-[#737067]">Joint Winner</div>
                  <div className="text-[#65b995] font-semibold">
                    {landingAdvice.joint_winner_id ?? '—'}
                  </div>
                </div>
              </div>

              {landingAdvice.decision_changed_by_gemini && (
                <div className="text-[11px] text-[#ecd3a1]">
                  Gemini macro-terrain review overrode ML&apos;s solo winner (
                  {landingAdvice.ml_solo_winner_id} → {landingAdvice.joint_winner_id}).
                </div>
              )}

              {landingAdvice.scene_terrain_summary && (
                <p className="text-[11px] text-[#c8c4b8] leading-relaxed">
                  {landingAdvice.scene_terrain_summary}
                </p>
              )}
            </div>
          )}

          {job.status === 'completed' && !landingAdvice && landingAdviceError && (
            <div className="rounded border border-[#dda84d]/35 bg-[#251f14] px-3 py-2 text-xs text-[#ecd3a1] flex items-start gap-2">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#e3b35c]" />
              <div>
                <span className="font-semibold">ML completed; Gemini consensus skipped:</span>{' '}
                {landingAdviceError.message}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--ms-border-subtle)]">
            <span className="text-[11px] font-mono text-[#737067]">
              {job.model_version
                ? `Model: ${job.model_version}`
                : job.completed_at
                  ? `Finished ${new Date(job.completed_at).toLocaleTimeString()}`
                  : 'Running off-request in FastAPI worker'}
            </span>

            <button type="button" onClick={onOpenAnalysis} className="ms-btn-primary text-xs">
              <span>{landingAdvice ? 'Open Collective Map' : 'Open Screening Map'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
