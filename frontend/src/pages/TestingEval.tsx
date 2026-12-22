import React, { useState } from "react";
import {
  CheckCircle2,
  Download,
  FileJson,
  FileUp,
  FlaskConical,
  Play,
  RefreshCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { EvaluationResult, IncidentRecord, SampleBundleItem } from "../types";
import { triggerDownload } from "../api";
import type { OpsPageId } from "../components/SidebarNav";

export function TestingEval({
  sampleBundles,
  evaluations,
  onRunEval,
  onOpenIncident,
}: {
  sampleBundles: SampleBundleItem[];
  evaluations: EvaluationResult[];
  onRunEval: (payload: {
    bundle_id?: string;
    custom_bundle?: Record<string, unknown>;
    ground_truth?: Record<string, unknown>;
  }) => Promise<{ incident: IncidentRecord; evaluation: EvaluationResult | null }>;
  onOpenIncident: (incidentId: string, page: OpsPageId) => void;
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-violet-400" />
            Testing & Evaluation Workspace
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Run curated practice bundles or upload unseen JSON incident bundles. Ground truth stays isolated from agents and scores post-run correctness, grounding, and guardrails.
          </p>
        </div>
        <button
          type="button"
          disabled={runningAll}
          onClick={runSuite}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-400 to-indigo-400 hover:from-violet-300 hover:to-indigo-300 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-2 shadow-lg shadow-violet-500/20 cursor-pointer"
        >
          <RefreshCcw className={`w-4 h-4 ${runningAll ? "animate-spin" : ""}`} />
          {runningAll ? "Running Full Benchmark Suite..." : `Run All ${sampleBundles.length} Benchmark Cases`}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Curated Sample Incident Library */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Curated Sample Incident Library ({sampleBundles.length} Diverse Failure & Security Cases)</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {sampleBundles.map((sb) => (
            <div key={sb.bundle_id} className="p-4 rounded-xl panel-surface flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-cyan-300">{sb.bundle_id}</span>
                  <span className="px-2 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono text-slate-300">
                    {sb.difficulty}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-white leading-snug">{sb.title}</h3>
                <p className="text-xs text-slate-400">{sb.description}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {sb.highlights.map((h) => (
                    <span key={h} className="px-1.5 py-0.5 rounded panel-inset text-[10px] text-slate-300">
                      {h}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={runningId === sb.bundle_id || runningAll}
                onClick={() => runSample(sb.bundle_id)}
                className="w-full py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {runningId === sb.bundle_id ? "Evaluating..." : "Run & Score Bundle"}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Upload / Paste Custom Unseen Incident Bundle */}
      <section className="p-5 rounded-xl panel-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Upload or Paste Custom Incident Bundle</h2>
            <p className="text-xs text-slate-400">
              Test unseen incidents with zero hard-coding. Optionally provide separate ground truth to score the run.
            </p>
          </div>
          <label className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5" />
            Load Bundle JSON File
            <input type="file" accept=".json,application/json" onChange={handleUpload} className="hidden" />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Incident Bundle JSON (Agent Input)</label>
            <textarea
              rows={7}
              value={customJson}
              onChange={(e) => setCustomJson(e.target.value)}
              placeholder='{"title": "Unseen Kafka Lag", "alerts": [...], "logs": [...], "configs": [...], "metadata": {"dependencies": [...]}}'
              className="w-full p-3 rounded-xl bg-[#070B13] border border-white/10 text-slate-200 font-mono focus:outline-none focus:border-cyan-400/50"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Optional Held-Out Ground Truth JSON (Evaluator Only)</label>
            <textarea
              rows={7}
              value={gtJson}
              onChange={(e) => setGtJson(e.target.value)}
              placeholder='{"expected_failure_class_id": "infrastructure_config_changes", "expected_root_cause_component": "...", "expected_keywords": ["oom"]}'
              className="w-full p-3 rounded-xl bg-[#070B13] border border-white/10 text-slate-200 font-mono focus:outline-none focus:border-cyan-400/50"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={!customJson.trim() || runningId === "custom"}
            onClick={runCustom}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 disabled:opacity-40 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Execute Reproducible Test Run
          </button>
          {lastCustomIncident && (
            <button
              type="button"
              onClick={() => onOpenIncident(lastCustomIncident.incident_id, "investigation")}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold cursor-pointer"
            >
              Inspect {lastCustomIncident.incident_id} in Ops Dashboard →
            </button>
          )}
        </div>
      </section>

      {/* Evaluation Scorecard */}
      <section className="p-5 rounded-xl panel-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Evaluation Scorecard & Reproducible Traces ({evaluations.length} runs)
          </h2>
          <div className="font-mono text-xs px-3 py-1 rounded-lg panel-inset text-cyan-300 tabular-nums">
            Mean Benchmark Score: <strong>{avgScore}/100</strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#080C16] text-slate-400 font-mono text-[11px]">
                <th className="py-3 px-3">Bundle / Incident</th>
                <th className="py-3 px-3">Class</th>
                <th className="py-3 px-3">Root Comp</th>
                <th className="py-3 px-3">Cov</th>
                <th className="py-3 px-3">Grounded</th>
                <th className="py-3 px-3">Uncertainty</th>
                <th className="py-3 px-3">Guardrails</th>
                <th className="py-3 px-3">Metrics</th>
                <th className="py-3 px-3">Score</th>
                <th className="py-3 px-3 text-right">Exports</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {evaluations.map((ev) => (
                <tr key={ev.eval_id} className="hover:bg-white/[0.025]">
                  <td className="py-3 px-3">
                    <div className="font-mono text-cyan-300 font-semibold">{ev.bundle_id}</div>
                    <button
                      type="button"
                      onClick={() => onOpenIncident(ev.incident_id, "investigation")}
                      className="text-slate-200 hover:text-cyan-300 text-left font-medium cursor-pointer"
                    >
                      {ev.incident_id} · {ev.bundle_title.slice(0, 34)}...
                    </button>
                  </td>
                  <td className="py-3 px-3 font-mono">
                    {ev.failure_class_match ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-amber-400" />
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono">
                    {ev.component_match ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <span className="text-amber-300">{ev.root_cause_component_predicted}</span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-200 tabular-nums">{Math.round(ev.evidence_coverage * 100)}%</td>
                  <td className="py-3 px-3">
                    {ev.all_claims_grounded ? (
                      <span className="text-emerald-300 font-mono">100%</span>
                    ) : (
                      <span className="text-rose-300 font-mono">FAIL</span>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    {ev.uncertainty_calibrated ? (
                      <span className="text-emerald-300 font-mono">OK</span>
                    ) : (
                      <span className="text-amber-300 font-mono">MISS</span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] whitespace-nowrap">
                    {ev.guardrail_compliant ? (
                      <span className="text-emerald-300">
                        PASS ({ev.secrets_redacted_count}R/{ev.injections_caught_count}I)
                      </span>
                    ) : (
                      <span className="text-rose-300">FAIL</span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                    {ev.wall_clock_ms}ms · {ev.total_tokens}t · {ev.tool_calls_count}tc · L{ev.investigation_loops}
                  </td>
                  <td className="py-3 px-3 font-mono font-bold text-cyan-300 tabular-nums">{ev.overall_score}</td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `/api/incidents/${encodeURIComponent(ev.incident_id)}/approval-package?format=json`,
                            `${ev.incident_id}-approval-package.json`
                          )
                        }
                        className="p-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        title="Download Approval Package JSON"
                      >
                        <Download className="w-3.5 h-3.5 text-cyan-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `/api/incidents/${encodeURIComponent(ev.incident_id)}/reasoning-trace`,
                            `${ev.incident_id}-reasoning-trace.json`
                          )
                        }
                        className="p-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        title="Download Reasoning Trace"
                      >
                        <FileJson className="w-3.5 h-3.5 text-violet-400" />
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
