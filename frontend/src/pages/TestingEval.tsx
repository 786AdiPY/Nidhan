import { PageHeader } from "../components/PageHeader";
import React, { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileJson,
  FileUp,
  FlaskConical,
  LayoutDashboard,
  Play,
  RefreshCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { EvaluationResult, IncidentRecord, SampleBundleItem } from "../types";
import { triggerDownload } from "../api";
import type { ExperienceMode, OpsPageId } from "../components/SidebarNav";

export function TestingEval({
  sampleBundles,
  evaluations,
  onRunEval,
  onOpenIncident,
  onNavigateMode,
}: {
  sampleBundles: SampleBundleItem[];
  evaluations: EvaluationResult[];
  onRunEval: (payload: {
    bundle_id?: string;
    custom_bundle?: Record<string, unknown>;
    ground_truth?: Record<string, unknown>;
  }) => Promise<{ incident: IncidentRecord; evaluation: EvaluationResult | null }>;
  onOpenIncident: (incidentId: string, page: OpsPageId) => void;
  onNavigateMode?: (mode: ExperienceMode) => void;
}) {
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [customJson, setCustomJson] = useState("");
  const [gtJson, setGtJson] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lastCustomIncident, setLastCustomIncident] = useState<IncidentRecord | null>(null);

  const runSample = async (bundleId: string) => {
    setRunningId(bundleId);
    setError(null);
    try {
      await onRunEval({ bundle_id: bundleId });
    } catch (err) {
      setError(String(err));
    } finally {
      setRunningId(null);
    }
  };

  const runSuite = async () => {
    setRunningAll(true);
    setError(null);
    try {
      for (const b of sampleBundles) {
        await onRunEval({ bundle_id: b.bundle_id });
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setRunningAll(false);
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCustomJson(String(reader.result ?? ""));
    reader.readAsText(file);
  };

  const runCustom = async () => {
    setError(null);
    setRunningId("custom");
    try {
      const parsedBundle = JSON.parse(customJson);
      const parsedGt = gtJson.trim() ? JSON.parse(gtJson) : undefined;
      const res = await onRunEval({ custom_bundle: parsedBundle, ground_truth: parsedGt });
      setLastCustomIncident(res.incident);
    } catch (err) {
      setError(err instanceof SyntaxError ? "Invalid JSON syntax in bundle or ground truth." : String(err));
    } finally {
      setRunningId(null);
    }
  };

  const avgScore = evaluations.length
    ? Math.round((evaluations.reduce((s, e) => s + e.overall_score, 0) / evaluations.length) * 10) / 10
    : 0;

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 space-y-8">
      <PageHeader
        page="testing"
        section="Validation"
        title="Testing & Evaluation"
        icon={<FlaskConical className="size-6 text-mute-2" />}
        description="Run benchmark incident bundles or upload unseen JSON payloads with isolated ground-truth scoring."
        actions={
        <div className="flex flex-wrap items-center gap-2.5">
          {onNavigateMode && (
            <>
              <button
                type="button"
                onClick={() => onNavigateMode("product_overview")}
                className="px-3.5 py-2.5 rounded-xl bg-surface hover:bg-surface-1 border border-line-strong text-ink font-medium text-[13px] flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4 text-accent" />
                Product Overview
              </button>
              <button
                type="button"
                onClick={() => onNavigateMode("agent_ops")}
                className="px-3.5 py-2.5 rounded-xl bg-surface hover:bg-surface-1 border border-line-strong text-accent-soft font-semibold text-[13px] flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <LayoutDashboard className="w-4 h-4" />
                Open Console
              </button>
            </>
          )}
          <button
            type="button"
            disabled={runningAll}
            onClick={runSuite}
            className="px-4 py-2.5 rounded-xl bg-ink hover:bg-ink-hover disabled:opacity-50 text-canvas font-semibold text-[13px] flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <RefreshCcw className={`w-4 h-4 ${runningAll ? "animate-spin" : ""}`} />
            {runningAll ? "Running Suite..." : `Run All ${sampleBundles.length} Benchmarks`}
          </button>
        </div>
        }
      />

      {error && (
        <div className="p-4 rounded-xl bg-inset border border-line text-sm text-mute">{error}</div>
      )}

      {/* Curated Sample Incident Library */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-ink">
          Sample Incident Library ({sampleBundles.length} Cases)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sampleBundles.map((sb) => (
            <div key={sb.bundle_id} className="p-5 rounded-xl panel-surface flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-accent-soft">{sb.bundle_id}</span>
                  <span className="px-2 py-0.5 rounded-md bg-canvas border border-line text-xs font-mono text-mute">
                    {sb.difficulty}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-ink leading-snug">{sb.title}</h3>
                <p className="text-[13px] text-mute leading-relaxed">{sb.description}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {sb.highlights.map((h) => (
                    <span
                      key={h}
                      className="px-2 py-0.5 rounded-md panel-inset text-xs text-ink-2"
                    >
                      {h}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={runningId === sb.bundle_id || runningAll}
                onClick={() => runSample(sb.bundle_id)}
                className="w-full py-2 rounded-xl bg-accent/10 hover:bg-accent/20 border border-accent/40 text-ink text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5 text-accent-soft" />
                {runningId === sb.bundle_id ? "Evaluating..." : "Run & Score Bundle"}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Upload / Paste Custom Unseen Incident Bundle */}
      <section className="p-6 rounded-xl panel-surface space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">Upload or Paste Custom Incident Bundle</h2>
            <p className="text-sm text-mute mt-0.5">
              Test unseen incidents with zero hard-coding and optional held-out ground truth.
            </p>
          </div>
          <label className="px-3.5 py-2 rounded-lg bg-inset hover:bg-hover border border-line-strong text-xs font-medium text-ink flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-4 h-4 text-accent" />
            Load Bundle JSON
            <input type="file" accept=".json,application/json" onChange={handleUpload} className="hidden" />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-[13px]">
          <div>
            <label className="block text-mute font-medium mb-1.5">Incident Bundle JSON (Agent Input)</label>
            <textarea
              rows={7}
              value={customJson}
              onChange={(e) => setCustomJson(e.target.value)}
              placeholder='{"title": "Unseen Kafka Lag", "alerts": [...], "logs": [...], "configs": [...], "metadata": {"dependencies": [...]}}'
              className="w-full p-3.5 rounded-xl bg-inset border border-line-strong text-ink font-mono text-xs focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-mute font-medium mb-1.5">Held-Out Ground Truth JSON (Optional)</label>
            <textarea
              rows={7}
              value={gtJson}
              onChange={(e) => setGtJson(e.target.value)}
              placeholder='{"expected_failure_class_id": "infrastructure_config_changes", "expected_root_cause_component": "...", "expected_keywords": ["oom"]}'
              className="w-full p-3.5 rounded-xl bg-inset border border-line-strong text-ink font-mono text-xs focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={!customJson.trim() || runningId === "custom"}
            onClick={runCustom}
            className="px-4 py-2.5 rounded-xl bg-ink hover:bg-ink-hover disabled:opacity-40 text-canvas font-semibold text-[13px] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Play className="w-4 h-4" />
            Execute Reproducible Test Run
          </button>
          {lastCustomIncident && (
            <button
              type="button"
              onClick={() => onOpenIncident(lastCustomIncident.incident_id, "investigation")}
              className="px-4 py-2 rounded-xl bg-inset border border-line text-mute text-[13px] font-semibold cursor-pointer"
            >
              Inspect {lastCustomIncident.incident_id} →
            </button>
          )}
        </div>
      </section>

      {/* Evaluation Scorecard */}
      <section className="p-6 rounded-xl panel-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-mute" />
            Evaluation Scorecard ({evaluations.length} runs)
          </h2>
          <div className="font-mono text-xs px-3.5 py-1.5 rounded-lg panel-inset text-accent-soft font-semibold tabular-nums">
            Mean Score: <strong>{avgScore}/100</strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface-1 text-mute-2 font-semibold text-xs uppercase tracking-wide">
                <th className="py-3 px-4">Bundle / Incident</th>
                <th className="py-3 px-3">Class</th>
                <th className="py-3 px-3">Root Comp</th>
                <th className="py-3 px-3">Coverage</th>
                <th className="py-3 px-3">Grounded</th>
                <th className="py-3 px-3">Guardrails</th>
                <th className="py-3 px-3">Usage</th>
                <th className="py-3 px-3">Score</th>
                <th className="py-3 px-4 text-right">Exports</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {evaluations.map((ev) => (
                <tr key={ev.eval_id} className="hover:bg-inset">
                  <td className="py-3.5 px-4">
                    <div className="font-mono text-xs font-bold text-accent-soft">{ev.bundle_id}</div>
                    <button
                      type="button"
                      onClick={() => onOpenIncident(ev.incident_id, "investigation")}
                      className="text-ink hover:text-accent text-left font-medium cursor-pointer"
                    >
                      {ev.incident_id} · {ev.bundle_title.slice(0, 34)}
                    </button>
                  </td>
                  <td className="py-3.5 px-3">
                    {ev.failure_class_match ? (
                      <CheckCircle2 className="w-4 h-4 text-mute" />
                    ) : (
                      <XCircle className="w-4 h-4 text-mute" />
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs">
                    {ev.component_match ? (
                      <CheckCircle2 className="w-4 h-4 text-mute" />
                    ) : (
                      <span className="text-mute font-semibold">{ev.root_cause_component_predicted}</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-ink tabular-nums">
                    {Math.round(ev.evidence_coverage * 100)}%
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs font-semibold">
                    {ev.all_claims_grounded ? (
                      <span className="text-mute">100%</span>
                    ) : (
                      <span className="text-mute">FAIL</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs whitespace-nowrap">
                    {ev.guardrail_compliant ? (
                      <span className="text-mute font-semibold">
                        PASS ({ev.secrets_redacted_count}R/{ev.injections_caught_count}I)
                      </span>
                    ) : (
                      <span className="text-mute font-semibold">FAIL</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs text-mute-2 whitespace-nowrap tabular-nums">
                    {ev.wall_clock_ms}ms · {ev.total_tokens}t · L{ev.investigation_loops}
                  </td>
                  <td className="py-3.5 px-3 font-mono font-bold text-accent-soft tabular-nums">{ev.overall_score}</td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `/api/incidents/${encodeURIComponent(ev.incident_id)}/approval-package?format=json`,
                            `${ev.incident_id}-approval-package.json`
                          )
                        }
                        className="p-2 rounded-lg bg-inset hover:bg-hover border border-line-strong text-ink cursor-pointer"
                        title="Download Approval Package JSON"
                      >
                        <Download className="w-3.5 h-3.5 text-accent" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `/api/incidents/${encodeURIComponent(ev.incident_id)}/reasoning-trace`,
                            `${ev.incident_id}-reasoning-trace.json`
                          )
                        }
                        className="p-2 rounded-lg bg-inset hover:bg-hover border border-line-strong text-ink cursor-pointer"
                        title="Download Reasoning Trace"
                      >
                        <FileJson className="w-3.5 h-3.5 text-accent-soft" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
