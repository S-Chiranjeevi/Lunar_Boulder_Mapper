import { AlertTriangle, Check, Compass, Layers, PlugZap, UploadCloud, WifiOff } from 'lucide-react';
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
  const apiLabel = apiConnected === true ? 'Backend online' : apiConnected === false ? 'Backend offline' : 'Backend status';
  const ApiIcon = apiConnected === false ? WifiOff : apiConnected === true ? Check : PlugZap;
  const jobLabel = activeJob?.status === 'running'
    ? 'Screening in progress'
    : activeJob?.status === 'queued'
      ? 'Screening queued'
      : activeJob?.status === 'completed'
        ? 'Results ready'
        : activeJob?.status === 'failed'
          ? 'Screening failed'
          : null;

  return (
    <header className="ms-header">
      <div className="ms-topline">
        <div className="ms-header-inner ms-topline-inner">
          <span><AlertTriangle aria-hidden="true" /> Prototype screening only · not a mission safety certification</span>
          <span className="ms-source-note">Imagery source: LRO · LROC NAC</span>
        </div>
      </div>
      <div className="ms-header-main">
        <div className="ms-header-inner ms-navigation">
          <button className="ms-brand" type="button" onClick={() => onNavigate('workspace')} aria-label="MoonSafe home">
            <span className="ms-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 40 40" fill="none">
                <circle cx="20" cy="20" r="17" stroke="currentColor" strokeWidth="1.3" />
                <path d="M27.4 8.7a13 13 0 1 0 4 21.6A15 15 0 0 1 27.4 8.7Z" fill="currentColor" />
                <path d="M7.8 23.5c4.1-2.2 7.8-2.5 12.2-.6 4.5 2 8 1.8 12.4-.1" stroke="#171816" strokeWidth="1.2" />
              </svg>
            </span>
            <span className="ms-brand-copy">
              <span className="ms-brand-name">MoonSafe</span>
              <span className="ms-brand-subtitle">Lunar surface screening</span>
            </span>
          </button>

          <nav aria-label="Workspace views" className="ms-main-nav">
            <button type="button" onClick={() => onNavigate('workspace')} className={activeRoute === 'workspace' ? 'active' : ''} aria-current={activeRoute === 'workspace' ? 'page' : undefined}>
              <UploadCloud aria-hidden="true" /> Workspace
            </button>
            <button type="button" onClick={() => onNavigate('analysis')} className={activeRoute === 'analysis' ? 'active' : ''} aria-current={activeRoute === 'analysis' ? 'page' : undefined}>
              <Layers aria-hidden="true" /> Analysis
              {selectedImage && <span className="ms-nav-dot" aria-label="Image selected" />}
            </button>
          </nav>

          <div className="ms-header-status">
            {jobLabel && <span className={`ms-job-chip ${activeJob?.status === 'failed' ? 'failed' : ''}`}>{jobLabel}</span>}
            <button type="button" onClick={onOpenApiModal} className={`ms-api-button ${apiConnected === false ? 'offline' : apiConnected === true ? 'online' : ''}`} aria-label={`${apiLabel}. Open API settings`}>
              <span className="ms-api-indicator"><ApiIcon aria-hidden="true" /></span>
              <span>{apiLabel}</span>
              <Compass className="ms-api-settings-icon" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
