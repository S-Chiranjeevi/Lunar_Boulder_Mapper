import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Cpu, Database, Info } from 'lucide-react';

interface ModelCardProps {
  modelVersion?: string | null;
  detectionCount?: number | null;
  hasResults?: boolean;
}

const HELD_OUT_METRICS = [
  {
    label: 'Precision',
    value: '0.3032',
    hint: 'Share of predicted boxes matching a labeled boulder',
  },
  {
    label: 'Recall',
    value: '0.2924',
    hint: 'Share of labeled boulders detected on held-out tiles',
  },
  {
    label: 'mAP50',
    value: '0.1915',
    hint: 'Detection accuracy at 50% box overlap (IoU ≥ 0.50)',
  },
  {
    label: 'mAP50–95',
    value: '0.0539',
    hint: 'Strict overlap average across IoU 0.50–0.95',
  },
] as const;

export function ModelCard({
  modelVersion,
  detectionCount = null,
  hasResults = false,
}: ModelCardProps) {
  const [showPlainGuide, setShowPlainGuide] = useState(true);
  const activeVersion = modelVersion?.trim() || 'moonsafe-yolov8n-lunar-10pct-5ep.pt';

  return (
    <section
      aria-labelledby="model-card-heading"
      className="ms-panel p-4 flex flex-col gap-3 text-xs"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 id="model-card-heading" className="text-sm font-semibold text-slate-100">
                Experimental Detector Model Card
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-amber-950/70 border border-amber-500/35 font-mono text-[10px] text-amber-200 uppercase">
                Experimental · Exploratory
              </span>
            </div>
            <p className="font-mono text-[11px] text-sky-300 truncate mt-0.5">
              checkpoint: {activeVersion}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowPlainGuide((prev) => !prev)}
          aria-expanded={showPlainGuide}
          className="ms-btn-secondary text-[11px] py-1 px-2.5 shrink-0"
        >
          <span>{showPlainGuide ? 'Hide Explanation' : 'What These Mean'}</span>
          {showPlainGuide ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Provenance Summary */}
      <div className="ms-panel-elevated p-3 flex flex-col gap-1.5 text-[11px]">
        <div className="flex items-center gap-1.5 text-slate-200 font-medium">
          <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>Model &amp; Dataset Provenance</span>
        </div>
        <p className="text-slate-300 leading-relaxed">
          YOLOv8n trained for <strong>5 epochs</strong> on a <strong>10% sample (326 tiles)</strong>{' '}
          of the prepared lunar training split (validation: <strong>702 tiles</strong>). Labels
          originate from the lunar subset of the <strong>BOULDERING</strong> dataset (Prieur et al.,
          Zenodo record <code className="text-sky-300">14250874</code>, CC BY 4.0), grouped by
          site/observation to prevent split leakage.
        </p>
      </div>

      {/* Held-Out Exploratory Evaluation Metrics */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
          <span className="text-slate-300 font-medium">
            Exploratory Held-Out Test Metrics (700 tiles · 17,845 labeled objects)
          </span>
          <span className="font-mono text-[10px] text-slate-400">unvalidated baseline</span>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {HELD_OUT_METRICS.map((metric) => (
            <div
              key={metric.label}
              className="rounded-lg bg-[#0b0f18] border border-slate-800 p-2.5 flex flex-col gap-0.5"
            >
              <dt className="text-[10px] font-mono uppercase tracking-wide text-slate-400">
                {metric.label}
              </dt>
              <dd className="text-base font-mono font-semibold text-slate-100">{metric.value}</dd>
              <dd className="text-[10px] text-slate-400 leading-snug">{metric.hint}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Plain-Language Explanation & Caveats */}
      {showPlainGuide && (
        <div className="bg-slate-900/75 border border-slate-800 rounded-lg p-3 flex flex-col gap-2 text-[11px] text-slate-300 leading-relaxed">
          <div className="flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <strong>What these numbers mean in plain language:</strong> On unseen test tiles, roughly{' '}
              <strong>30%</strong> of predicted boxes matched a labeled boulder (precision{' '}
              <code className="text-slate-200">0.3032</code>) and about <strong>29%</strong> of
              actual labeled boulders were found (recall{' '}
              <code className="text-slate-200">0.2924</code>). Low{' '}
              <code className="text-slate-200">mAP50–95</code> (<code className="text-slate-200">0.0539</code>)
              indicates box boundaries and small-rock detections are imprecise. These are early
              exploratory results—not validated operational accuracy.
            </div>
          </div>

          <div className="flex items-start gap-2 text-amber-100/95 bg-amber-950/35 border border-amber-500/25 rounded-md p-2.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <strong>Confidence &amp; Zero-Detection Caution:</strong> Per-detection confidence
              values are uncalibrated ranking scores, <em>not</em> calibrated probabilities of a real
              boulder.{' '}
              {hasResults && detectionCount === 0 ? (
                <>
                  This run returned <strong>0 detections</strong>—that means no boxes cleared the
                  detector cutoff, <strong>not</strong> that the terrain is boulder-free.
                </>
              ) : (
                <>
                  <strong>“No detections returned” does not mean “boulder-free”</strong>; missed
                  boulders or sub-resolution rocks can still be present.
                </>
              )}{' '}
              Metric sizes and lunar positions stay unavailable when image scale or a lunar
              transform is missing.
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
