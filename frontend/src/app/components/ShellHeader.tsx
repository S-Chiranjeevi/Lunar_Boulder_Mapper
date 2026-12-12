import { AlertTriangle, Layers, Settings2, UploadCloud } from 'lucide-react';
import type { ImageMetadata, JobStatusResponse } from '../types/contracts';

export type ShellRoute = 'workspace' | 'analysis';

interface ShellHeaderProps {
  activeRoute: ShellRoute;
  onNavigate: (route: ShellRoute) => void;
  selectedImage: ImageMetadata | null;
  activeJob: JobStatusResponse | null;
  apiConnected: boolean | null;
  onOpenApiModal: () => void;
}

export function ShellHeader({
  activeRoute,
  onNavigate,
  selectedImage,
  activeJob,
  apiConnected,
  onOpenApiModal,
}: ShellHeaderProps) {
  const apiLabel =
    apiConnected === true ? 'API online' : apiConnected === false ? 'API offline' : 'API check';

  const jobLabel =
    activeJob?.status === 'running'
      ? `Running · ${activeJob.stage ?? 'detect'}`
      : activeJob?.status === 'queued'
        ? 'Queued'
        : activeJob?.status === 'completed'
          ? 'Results ready'
          : activeJob?.status === 'failed'
            ? 'Run failed'
            : null;

  const jobTone =
    activeJob?.status === 'failed'
      ? 'failed'
      : activeJob?.status === 'running' || activeJob?.status === 'queued'
        ? 'running'
        : '';

  return (
    <header className="ms-header">
      <div className="ms-topline">
        <div className="ms-header-inner ms-topline-inner">
          <span>
            <AlertTriangle aria-hidden="true" />
            Screening-only prototype · unvalidated thresholds, not flight-certified
          </span>
          <span className="ms-source-note font-mono">LRO LROC NAC · L.CRS.Simple</span>
        </div>
      </div>

      <div className="ms-header-inner ms-navigation">
        <button
          className="ms-brand"
          type="button"
          onClick={() => onNavigate('workspace')}
          aria-label="MoonSafe workspace"
        >
          <span className="ms-brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none" className="w-7 h-7">
              <circle cx="16" cy="16" r="13.5" stroke="currentColor" strokeWidth="1.25" />
              <path d="M21.8 6.9a10.4 10.4 0 1 0 3.2 17.3A12 12 0 0 1 21.8 6.9Z" fill="currentColor" />
              <path d="M6.2 18.8c3.3-1.8 6.2-2 9.8-.5 3.6 1.6 6.4 1.4 9.9-.1" stroke="#0f100e" strokeWidth="1.15" />
            </svg>
          </span>
          <span className="ms-brand-copy">
            <span className="ms-brand-name">MoonSafe</span>
            <span className="ms-brand-subtitle">NAC Screening</span>
          </span>
        </button>

        <nav aria-label="Primary views" className="ms-main-nav">
          <button
            type="button"
            onClick={() => onNavigate('workspace')}
            className={activeRoute === 'workspace' ? 'active' : ''}
            aria-current={activeRoute === 'workspace' ? 'page' : undefined}
          >
            <UploadCloud aria-hidden="true" />
            <span>Workspace</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analysis')}
            className={activeRoute === 'analysis' ? 'active' : ''}
            aria-current={activeRoute === 'analysis' ? 'page' : undefined}
          >
            <Layers aria-hidden="true" />
            <span>Map &amp; Analysis</span>
            {selectedImage && <span className="ms-nav-dot" aria-label="Scene selected" />}
          </button>
        </nav>

        <div className="ms-header-status">
          {jobLabel && (
            <button
              type="button"
              onClick={() => onNavigate('analysis')}
              className={`ms-job-chip ${jobTone}`}
              title="Open Map & Analysis"
            >
              <span>{jobLabel}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenApiModal}
            className={`ms-api-button ${apiConnected === false ? 'offline' : apiConnected === true ? 'online' : ''}`}
            aria-label={`${apiLabel}. Configure API URL`}
          >
            <span className="ms-api-dot" aria-hidden="true" />
            <span>{apiLabel}</span>
            <Settings2 className="w-3.5 h-3.5 text-[#737067]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
