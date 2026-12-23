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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#162544] tracking-tight flex items-center gap-2.5">
            <FlaskConical className="w-6 h-6 text-[#2C4A8F]" />
            Testing & Evaluation
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            Run benchmark incident bundles or upload unseen JSON payloads with isolated ground-truth scoring.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {onNavigateMode && (
            <>
              <button
                type="button"
                onClick={() => onNavigateMode("product_overview")}
                className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#FAFBF5] border border-[#CBD8E6] text-[#162544] font-medium text-[13px] flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4 text-[#4489BE]" />
                Product Overview
              </button>
              <button
                type="button"
                onClick={() => onNavigateMode("agent_ops")}
                className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#FAFBF5] border border-[#CBD8E6] text-[#2C4A8F] font-semibold text-[13px] flex items-center gap-1.5 cursor-pointer transition-colors"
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
            className="px-4 py-2.5 rounded-xl bg-[#2C4A8F] hover:bg-[#223B75] disabled:opacity-50 text-white font-semibold text-[13px] flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <RefreshCcw className={`w-4 h-4 ${runningAll ? "animate-spin" : ""}`} />
            {runningAll ? "Running Suite..." : `Run All ${sampleBundles.length} Benchmarks`}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">{error}</div>
      )}

      {/* Curated Sample Incident Library */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[#162544]">
          Sample Incident Library ({sampleBundles.length} Cases)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sampleBundles.map((sb) => (
            <div key={sb.bundle_id} className="p-5 rounded-xl panel-surface flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[#2C4A8F]">{sb.bundle_id}</span>
                  <span className="px-2 py-0.5 rounded-md bg-[#F0F0E1] border border-[#DCE5EE] text-xs font-mono text-[#475569]">
                    {sb.difficulty}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-[#162544] leading-snug">{sb.title}</h3>
                <p className="text-[13px] text-[#475569] leading-relaxed">{sb.description}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {sb.highlights.map((h) => (
                    <span
                      key={h}
                      className="px-2 py-0.5 rounded-md panel-inset text-xs text-[#334155]"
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
                className="w-full py-2 rounded-xl bg-[#84D8EB]/30 hover:bg-[#84D8EB]/50 border border-[#4489BE]/40 text-[#162544] text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5 text-[#2C4A8F]" />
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
            <h2 className="text-base font-bold text-[#162544]">Upload or Paste Custom Incident Bundle</h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Test unseen incidents with zero hard-coding and optional held-out ground truth.
            </p>
          </div>
          <label className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-xs font-medium text-[#162544] flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-4 h-4 text-[#4489BE]" />
            Load Bundle JSON
            <input type="file" accept=".json,application/json" onChange={handleUpload} className="hidden" />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-[13px]">
          <div>
            <label className="block text-[#475569] font-medium mb-1.5">Incident Bundle JSON (Agent Input)</label>
            <textarea
              rows={7}
              value={customJson}
              onChange={(e) => setCustomJson(e.target.value)}
              placeholder='{"title": "Unseen Kafka Lag", "alerts": [...], "logs": [...], "configs": [...], "metadata": {"dependencies": [...]}}'
              className="w-full p-3.5 rounded-xl bg-[#F7F8F0] border border-[#CBD8E6] text-[#162544] font-mono text-xs focus:outline-none focus:border-[#4489BE]"
            />
          </div>
          <div>
            <label className="block text-[#475569] font-medium mb-1.5">Held-Out Ground Truth JSON (Optional)</label>
            <textarea
              rows={7}
              value={gtJson}
              onChange={(e) => setGtJson(e.target.value)}
              placeholder='{"expected_failure_class_id": "infrastructure_config_changes", "expected_root_cause_component": "...", "expected_keywords": ["oom"]}'
              className="w-full p-3.5 rounded-xl bg-[#F7F8F0] border border-[#CBD8E6] text-[#162544] font-mono text-xs focus:outline-none focus:border-[#4489BE]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={!customJson.trim() || runningId === "custom"}
            onClick={runCustom}
            className="px-4 py-2.5 rounded-xl bg-[#2C4A8F] hover:bg-[#223B75] disabled:opacity-40 text-white font-semibold text-[13px] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Play className="w-4 h-4" />
            Execute Reproducible Test Run
          </button>
          {lastCustomIncident && (
            <button
              type="button"
              onClick={() => onOpenIncident(lastCustomIncident.incident_id, "investigation")}
              className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[13px] font-semibold cursor-pointer"
            >
              Inspect {lastCustomIncident.incident_id} →
            </button>
          )}
        </div>
      </section>

      {/* Evaluation Scorecard */}
      <section className="p-6 rounded-xl panel-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#162544] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
            Evaluation Scorecard ({evaluations.length} runs)
          </h2>
          <div className="font-mono text-xs px-3.5 py-1.5 rounded-lg panel-inset text-[#2C4A8F] font-semibold tabular-nums">
            Mean Score: <strong>{avgScore}/100</strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBF5] text-[#526580] font-semibold text-xs uppercase tracking-wide">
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
            <tbody className="divide-y divide-[#EAEFF5]">
              {evaluations.map((ev) => (
                <tr key={ev.eval_id} className="hover:bg-[#F7F8F0]">
                  <td className="py-3.5 px-4">
                    <div className="font-mono text-xs font-bold text-[#2C4A8F]">{ev.bundle_id}</div>
                    <button
                      type="button"
                      onClick={() => onOpenIncident(ev.incident_id, "investigation")}
                      className="text-[#162544] hover:text-[#4489BE] text-left font-medium cursor-pointer"
                    >
                      {ev.incident_id} · {ev.bundle_title.slice(0, 34)}
                    </button>
                  </td>
                  <td className="py-3.5 px-3">
                    {ev.failure_class_match ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <XCircle className="w-4 h-4 text-amber-600" />
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs">
                    {ev.component_match ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <span className="text-amber-700 font-semibold">{ev.root_cause_component_predicted}</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[#162544] tabular-nums">
                    {Math.round(ev.evidence_coverage * 100)}%
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs font-semibold">
                    {ev.all_claims_grounded ? (
                      <span className="text-emerald-700">100%</span>
                    ) : (
                      <span className="text-rose-700">FAIL</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs whitespace-nowrap">
                    {ev.guardrail_compliant ? (
                      <span className="text-emerald-700 font-semibold">
                        PASS ({ev.secrets_redacted_count}R/{ev.injections_caught_count}I)
                      </span>
                    ) : (
                      <span className="text-rose-700 font-semibold">FAIL</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-xs text-[#526580] whitespace-nowrap tabular-nums">
                    {ev.wall_clock_ms}ms · {ev.total_tokens}t · L{ev.investigation_loops}
                  </td>
                  <td className="py-3.5 px-3 font-mono font-bold text-[#2C4A8F] tabular-nums">{ev.overall_score}</td>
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
                        className="p-2 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-[#162544] cursor-pointer"
                        title="Download Approval Package JSON"
                      >
                        <Download className="w-3.5 h-3.5 text-[#4489BE]" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `/api/incidents/${encodeURIComponent(ev.incident_id)}/reasoning-trace`,
                            `${ev.incident_id}-reasoning-trace.json`
                          )
                        }
                        className="p-2 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-[#162544] cursor-pointer"
                        title="Download Reasoning Trace"
                      >
                        <FileJson className="w-3.5 h-3.5 text-[#2C4A8F]" />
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
