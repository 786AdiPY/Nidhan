import React, { useEffect, useRef, useState } from "react";
import { FileUp, Play, Sparkles, X } from "lucide-react";
import type { SampleBundleItem } from "../types";
import { useFocusReturn, usePresence } from "../hooks/motion";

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
  const { mounted, state } = usePresence(open, 180);
  const closeRef = useRef<HTMLButtonElement>(null);
  useFocusReturn(open, closeRef);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submitting, onClose]);

  if (!mounted) return null;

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
    <div
      className="overlay-backdrop fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
      data-state={state}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ingest signal or incident bundle"
        className="modal-panel bg-surface border border-line rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-surface-1">
          <div>
            <h3 className="text-base font-bold text-ink">Ingest Signal or Incident Bundle</h3>
            <p className="text-xs text-mute-2 mt-0.5">
              Starts a read-only 8-agent investigation that pauses at the human approval gate.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-mute-2 hover:text-ink hover:bg-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-line bg-inset px-6 gap-6 text-[13px] font-medium">
          {[
            { id: "sample", label: "Sample Library" },
            { id: "signal", label: "Submit Signal" },
            { id: "json", label: "Upload / Paste JSON" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as "sample" | "signal" | "json")}
              className={`py-3 border-b-2 transition-colors cursor-pointer ${
                tab === t.id
                  ? "border-accent text-accent-soft font-semibold"
                  : "border-transparent text-mute-2 hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
          {error && (
            <div className="p-3.5 rounded-xl bg-inset border border-line text-xs text-mute">{error}</div>
          )}

          {tab === "sample" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {sampleBundles.map((sb) => (
                <div
                  key={sb.bundle_id}
                  className="p-4 rounded-xl bg-surface-1 border border-line hover:border-accent transition-all flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="font-mono text-xs font-semibold text-accent-soft">{sb.bundle_id}</span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-surface border border-line text-mute">
                        {sb.difficulty}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-ink leading-snug">{sb.title}</h4>
                    <p className="text-xs text-mute mt-1 leading-relaxed">{sb.description}</p>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {sb.highlights.map((h) => (
                        <span
                          key={h}
                          className="px-2 py-0.5 rounded-md bg-surface border border-line text-[11px] text-ink-2"
                        >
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
                    className="w-full py-2 px-3 rounded-lg bg-ink hover:bg-ink-hover text-canvas text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Run Investigation
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "signal" && (
            <div className="space-y-4 text-[13px]">
              <div>
                <label className="block text-mute font-medium mb-1">Incident Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-mute font-medium mb-1">Alerting Component (Symptom)</label>
                  <input
                    value={component}
                    onChange={(e) => setComponent(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-mute font-medium mb-1">Upstream Component</label>
                  <input
                    value={upstreamComponent}
                    onChange={(e) => setUpstreamComponent(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
                  />
                </div>
              </div>
              <div>
                <label className="block text-mute font-medium mb-1">Alert Signal Message</label>
                <textarea
                  rows={2}
                  value={alertMessage}
                  onChange={(e) => setAlertMessage(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-mute font-medium mb-1">Observed Log Telemetry</label>
                <textarea
                  rows={2}
                  value={logMessage}
                  onChange={(e) => setLogMessage(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-mute font-medium mb-1">Recent Change / Deployment Context</label>
                <input
                  value={changeDetail}
                  onChange={(e) => setChangeDetail(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
                />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={submitSignal}
                className="w-full py-2.5 rounded-xl bg-ink hover:bg-ink-hover text-canvas font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {submitting ? "Launching Investigation..." : "Dispatch Signal to DetectionAgent"}
              </button>
            </div>
          )}

          {tab === "json" && (
            <div className="space-y-4 text-[13px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-mute">Upload a `.json` incident bundle or paste raw JSON below</span>
                <label className="px-3 py-1.5 rounded-lg bg-inset hover:bg-hover border border-line-strong text-ink font-medium cursor-pointer flex items-center gap-1.5">
                  <FileUp className="w-4 h-4 text-accent" />
                  Choose JSON File
                  <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
              <textarea
                rows={10}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='{"title": "...", "alerts": [...], "logs": [...], "changes": [...], "metadata": {"dependencies": [...]}}'
                className="w-full p-3.5 rounded-xl bg-inset border border-line-strong text-ink font-mono text-xs focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                disabled={submitting || !jsonText.trim()}
                onClick={submitJson}
                className="w-full py-2.5 rounded-xl bg-ink hover:bg-ink-hover disabled:opacity-40 text-canvas font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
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
