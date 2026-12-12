import { AlertTriangle, ArrowLeft, Download, Map as MapIcon } from 'lucide-react';
import { AnalysisMapViewer } from '../../features/map';
import { getApiBaseUrl, getImagePreviewUrl } from '../api/client';
import type { ImageMetadata, JobResultsResponse, JobStatusResponse, RiskGrid } from '../types/contracts';

interface AnalysisViewProps {
  selectedImage: ImageMetadata | null;
  localPreviewUrl?: string;
  job: JobStatusResponse | null;
  results: JobResultsResponse | null;
  isLoadingResults: boolean;
  resultsError: string | null;
  onBackToWorkspace: () => void;
  onRetryResults: () => void;
  onRiskGridUpdated: (riskGrid: RiskGrid) => void;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AnalysisView({
  selectedImage,
  localPreviewUrl,
  job,
  results,
  isLoadingResults,
  resultsError,
  onBackToWorkspace,
  onRetryResults,
  onRiskGridUpdated,
}: AnalysisViewProps) {
  if (!selectedImage && !job) {
    return (
      <section className="ms-panel p-8 text-center flex flex-col items-center gap-2.5">
        <MapIcon className="w-6 h-6 text-[#737067]" />
        <h2 className="text-sm font-semibold text-[#efece3]">No Scene Selected</h2>
        <p className="text-xs text-[#a8a498] max-w-md">
          Select or upload an LRO NAC image in the Workspace tab to open the 2D map viewer and
          screening controls.
        </p>
        <button type="button" onClick={onBackToWorkspace} className="ms-btn-primary mt-1">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Workspace</span>
        </button>
      </section>
    );
  }

  const imageId = selectedImage?.image_id ?? job?.image_id ?? '';
  const hasLunarTransform =
    selectedImage?.coordinate_frame === 'lunar_local_m' && selectedImage?.image_to_lunar !== null;
  const hasGroundScale =
    selectedImage?.gsd_x_m_per_px !== null &&
    selectedImage?.gsd_x_m_per_px !== undefined &&
    selectedImage?.gsd_x_m_per_px > 0 &&
    selectedImage?.gsd_y_m_per_px !== null &&
    selectedImage?.gsd_y_m_per_px !== undefined &&
    selectedImage?.gsd_y_m_per_px > 0;
  const hasValidCoverage = selectedImage?.coverage === 'valid';

  const riskCounts = results
    ? results.risk_grid.cells.reduce(
        (acc, cell) => {
          acc[cell.class] = (acc[cell.class] ?? 0) + 1;
          return acc;
        },
        { safe: 0, caution: 0, unsafe: 0, uncertain: 0 } as Record<string, number>,
      )
    : null;

  const uncertaintyReasons: string[] = [];
  if (localPreviewUrl) {
    uncertaintyReasons.push(
      'Local browser preview only — upload to FastAPI backend to run YOLO detection and RiskGrid scoring.',
    );
  }
  if (selectedImage && !hasLunarTransform) {
    uncertaintyReasons.push(
      'No verified image_to_lunar transform (coordinates remain in image_px).',
    );
  }
  if (results && selectedImage && (!hasGroundScale || !hasValidCoverage)) {
    const missingParts = [
      !hasGroundScale ? 'ground scale (GSD X/Y)' : '',
      !hasValidCoverage ? `valid coverage (currently "${selectedImage.coverage}")` : '',
    ].filter(Boolean);
    uncertaintyReasons.push(
      `Missing ${missingParts.join(' and ')} — risk cells stay uncertain.`,
    );
  }

  function handleExportJson() {
    if (!results) return;
    const slug = (selectedImage?.source_image_id ?? imageId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const payload = {
      screening_only: true,
      exported_at: new Date().toISOString(),
      image_metadata: selectedImage,
      job_id: job?.job_id ?? results.job_id,
      thresholds: results.thresholds ?? job?.thresholds,
      detections: results.detections,
      risk_grid: results.risk_grid,
      landing_advice: results.landing_advice ?? null,
    };
    triggerDownload(
      `moonsafe_${slug}_screening.json`,
      JSON.stringify(payload, null, 2),
      'application/json',
    );
  }

  function handleExportCsv() {
    if (!results) return;
    const slug = (selectedImage?.source_image_id ?? imageId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const header = [
      'detection_id',
      'confidence',
      'x_min_px',
      'y_min_px',
      'x_max_px',
      'y_max_px',
      'estimated_size_m',
      'size_uncertainty_m',
      'frame',
      'pos_x',
      'pos_y',
      'pos_uncertainty_m',
      'model_version',
    ].join(',');
    const rows = results.detections.map((d) =>
      [
        d.detection_id,
        d.confidence.toFixed(4),
        d.bbox_px[0].toFixed(2),
        d.bbox_px[1].toFixed(2),
        d.bbox_px[2].toFixed(2),
        d.bbox_px[3].toFixed(2),
        d.estimated_size_m ?? '',
        d.size_uncertainty_m ?? '',
        d.position.frame,
        d.position.x.toFixed(4),
        d.position.y.toFixed(4),
        d.position.uncertainty_m ?? '',
        d.model_version,
      ].join(','),
    );
    triggerDownload(`moonsafe_${slug}_detections.csv`, [header, ...rows].join('\n'), 'text/csv');
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Context & Telemetry Bar */}
      <div className="ms-panel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToWorkspace}
            className="ms-btn-secondary text-xs py-1 px-2.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Workspace</span>
          </button>

          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-sm font-semibold text-[#efece3] truncate">
              {selectedImage?.source_image_id ?? imageId}
            </h2>
            <span className="text-[11px] font-mono text-[#737067] tabular-nums">
              {selectedImage
                ? `${selectedImage.width_px.toLocaleString()} × ${selectedImage.height_px.toLocaleString()} px`
                : 'Metadata unavailable'}
            </span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                hasLunarTransform
                  ? 'text-[#65b995] border-[#5bb58b]/30 bg-[#5bb58b]/10'
                  : 'text-[#b5a3d4] border-[#a48ec7]/30 bg-[#a48ec7]/10'
              }`}
            >
              {hasLunarTransform ? 'lunar_local_m' : 'image_px'}
            </span>
          </div>
        </div>

        {/* Inline Tabular Telemetry Counters + Export */}
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
          <span className="text-[#efece3]">
            <span className="text-[#737067] mr-1">Detections</span>
            {results ? results.detections.length : '—'}
          </span>
          <span className="text-[#eb9d94]">
            <span className="text-[#737067] mr-1">Unsafe</span>
            {riskCounts ? riskCounts.unsafe : '—'}
          </span>
          <span className="text-[#e3b35c]">
            <span className="text-[#737067] mr-1">Caution</span>
            {riskCounts ? riskCounts.caution : '—'}
          </span>
          <span className="text-[#65b995]">
            <span className="text-[#737067] mr-1">Safe</span>
            {riskCounts ? riskCounts.safe : '—'}
          </span>
          <span className="text-[#b5a3d4]">
            <span className="text-[#737067] mr-1">Uncertain</span>
            {riskCounts ? riskCounts.uncertain : '—'}
          </span>

          {results && (
            <div className="flex items-center gap-1.5 border-l border-[var(--ms-border-subtle)] pl-3 font-sans">
              <button
                type="button"
                onClick={handleExportJson}
                className="ms-btn-secondary text-[11px] py-1 px-2"
                title="Download complete screening snapshot JSON"
              >
                <Download className="w-3 h-3" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="ms-btn-secondary text-[11px] py-1 px-2"
                title="Download detections table CSV"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Single Consolidated Epistemic Notice (only when needed) */}
      {uncertaintyReasons.length > 0 && (
        <div className="ms-panel border-[#a48ec7]/35 bg-[#1b1822] px-3.5 py-2 flex items-start gap-2 text-xs text-[#d6cbe8]">
          <AlertTriangle className="w-3.5 h-3.5 text-[#a48ec7] shrink-0 mt-0.5" />
          <span>{uncertaintyReasons.join(' ')}</span>
        </div>
      )}

      {selectedImage ? (
        <AnalysisMapViewer
          imageMetadata={selectedImage}
          job={job}
          results={results}
          isLoadingResults={isLoadingResults}
          resultsError={resultsError}
          onRetryResults={onRetryResults}
          previewUrl={localPreviewUrl ?? getImagePreviewUrl(imageId)}
          apiBaseUrl={getApiBaseUrl()}
          onRiskGridUpdated={onRiskGridUpdated}
        />
      ) : (
        <div className="ms-panel p-6 text-center text-xs text-[#a8a498]">
          Scene metadata is no longer available in the registry. Return to Workspace to select an
          image.
        </div>
      )}
    </div>
  );
}
