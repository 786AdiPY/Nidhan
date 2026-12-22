import React, { useState } from "react";
import { FileUp, Play, Sparkles, X } from "lucide-react";
import type { SampleBundleItem } from "../types";

export function IngestModal({
  open,
  onClose,
  sampleBundles,
  onIngest,
}: {
  open: boolean;
  onClose: () => void;
  sampleBundles: SampleBundleItem[];
  onIngest: (bundle: Record<string, unknown>, sourceBundleId?: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<"sample" | "signal" | "json">("sample");
  const [title, setTitle] = useState("Orders Pipeline Freshness Breach");
  const [component, setComponent] = useState("orders_daily_mart");
  const [upstreamComponent, setUpstreamComponent] = useState("orders_kafka_consumer");
  const [alertMessage, setAlertMessage] = useState("SLA breach: orders_daily_mart missing partition due to upstream schema/connection error.");
  const [logMessage, setLogMessage] = useState("ERROR: Connection timeout and missing column 'order_currency' after config deployment.");
  const [changeDetail, setChangeDetail] = useState("Updated consumer schema config without backward compatibility check.");
  const [jsonText, setJsonText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setJsonText(String(reader.result ?? ""));
      setTab("json");
    };
    reader.readAsText(file);
  };

  const submitSignal = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const earlier = new Date(Date.now() - 12 * 60000).toISOString();
      const bundle = {
        title,
        description: alertMessage,
        alerts: [
          {
            alert_id: `ALT-${Math.floor(100 + Math.random() * 900)}`,
            timestamp: now,
            component,
            severity: "CRITICAL",
            message: alertMessage,
            sla_breach: true,
          },
        ],
        logs: [
          {
            timestamp: new Date(Date.now() - 4 * 60000).toISOString(),
            component: upstreamComponent,
            level: "ERROR",
            message: logMessage,
          },
        ],
        changes: [
          {
            timestamp: earlier,
            repo: "data-platform-core",
            component: upstreamComponent,
            file: `pipelines/${upstreamComponent}.yaml`,
            commit_id: "e3b91a04",
            author: "ci-deployer",
            summary: changeDetail,
            diff: `- baseline_config\n+ ${changeDetail}`,
          },
        ],
        metadata: {
          dependencies: [
            { upstream: upstreamComponent, downstream: component, relationship: "feeds" },
          ],
        },
      };
      await onIngest(bundle);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitJson = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const parsed = JSON.parse(jsonText);
      await onIngest(parsed, parsed.bundle_id);
      onClose();
    } catch (err) {
      setError(err instanceof SyntaxError ? "Invalid JSON bundle format." : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-[#0F1623] border border-slate-700/80 rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#0B111D]">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Ingest Abnormal Signal or Incident Bundle</h3>
            <p className="text-xs text-slate-400">Triggers real-time 8-agent investigation (strictly read-only; ends at human gate).</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-slate-800 bg-[#0B111D]/60 px-6 gap-6 text-xs font-medium">
          {[
            { id: "sample", label: "Sample Incident Library" },
            { id: "signal", label: "Submit Abnormal Signal" },
            { id: "json", label: "Upload / Paste JSON Bundle" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as "sample" | "signal" | "json")}
              className={`py-3 border-b-2 transition-colors ${
                tab === t.id ? "border-cyan-400 text-cyan-300" : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/40 text-xs text-rose-300">
              {error}
            </div>
          )}

          {tab === "sample" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sampleBundles.map((sb) => (
                <div
                  key={sb.bundle_id}
                  className="p-4 rounded-xl bg-[#0B111D] border border-slate-800 hover:border-cyan-500/50 transition-all flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="font-mono text-[11px] text-cyan-400">{sb.bundle_id}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300">
                        {sb.difficulty}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-100 leading-snug">{sb.title}</h4>
                    <p className="text-xs text-slate-400 mt-1">{sb.description}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {sb.highlights.map((h) => (
                        <span key={h} className="px-1.5 py-0.5 rounded bg-slate-800/80 text-[10px] text-slate-300">
                          {h}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      setSubmitting(true);
                      try {
                        await onIngest(sb.bundle, sb.bundle_id);
                        onClose();
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="w-full py-2 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Run Live Investigation
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "signal" && (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Incident Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Alerting Component (Symptom)</label>
                  <input
                    value={component}
                    onChange={(e) => setComponent(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Upstream Component</label>
                  <input
                    value={upstreamComponent}
                    onChange={(e) => setUpstreamComponent(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Alert Signal Message</label>
                <textarea
                  rows={2}
                  value={alertMessage}
                  onChange={(e) => setAlertMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Observed Log Telemetry</label>
                <textarea
                  rows={2}
                  value={logMessage}
                  onChange={(e) => setLogMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Recent Change / Deployment Context</label>
                <input
                  value={changeDetail}
                  onChange={(e) => setChangeDetail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
                />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={submitSignal}
                className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {submitting ? "Launching Investigation..." : "Dispatch Signal to DetectionAgent"}
              </button>
            </div>
          )}

          {tab === "json" && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Upload a `.json` incident bundle or paste raw JSON below</span>
                <label className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer flex items-center gap-1.5">
                  <FileUp className="w-3.5 h-3.5" />
                  Choose JSON File
                  <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
              <textarea
                rows={10}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='{"title": "...", "alerts": [...], "logs": [...], "changes": [...], "metadata": {"dependencies": [...]}}'
                className="w-full p-3 rounded-xl bg-[#070B12] border border-slate-700 text-slate-200 font-mono text-xs"
              />
              <button
                type="button"
                disabled={submitting || !jsonText.trim()}
                onClick={submitJson}
                className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Ingest Bundle & Investigate
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
