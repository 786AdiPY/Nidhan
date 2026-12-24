import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, FileText, FolderUp, Play, Plus, ShieldCheck, Upload, X } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { LiveExecution } from "../components/LiveExecution";
import { SeverityBadge } from "../components/EvidenceBadge";
import { api } from "../api";
import { buildPayload, formatBytes, hasInput, readSubmittedFiles } from "../lib/bundle";
import { isTerminal } from "../lib/report";
import type { IncidentRecord, IngestionSummary, SampleBundleItem, SubmissionPayload } from "../types";

export function NewInvestigation({
  run,
  isStreaming,
  sampleBundles,
  onStart,
  onStartSample,
  onReset,
  onOpenReport,
  onRunSettled,
}: {
  onRunSettled: (incidentId: string) => void;
  run: IncidentRecord | null;
  isStreaming: boolean;
  sampleBundles: SampleBundleItem[];
  onStart: (submission: SubmissionPayload) => Promise<void>;
  onStartSample: (bundle: SampleBundleItem) => Promise<void>;
  onReset: () => void;
  onOpenReport: (id: string) => void;
}) {
  const [files, setFiles] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [readErrors, setReadErrors] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState<IngestionSummary | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const submission: SubmissionPayload = { title, description, files };
  const fileNames = Object.keys(files);
  const ready = hasInput(submission);

  // Validate (dry-run normalisation) whenever the input settles. Nothing is executed or stored by this call.
  useEffect(() => {
    if (!ready) {
      setSummary(null);
      setValidationError(null);
      return;
    }
    let cancelled = false;
    setValidating(true);
    const t = window.setTimeout(() => {
      api
        .previewFlexible(buildPayload({ title, description, files }), title)
        .then((s) => {
          if (cancelled) return;
          setSummary(s);
          setValidationError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setSummary(null);
          setValidationError(err instanceof Error ? err.message.slice(0, 240) : "Validation failed");
        })
        .finally(() => !cancelled && setValidating(false));
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [ready, title, description, files]);

  const addFiles = useCallback(async (list: File[]) => {
    if (!list.length) return;
    const res = await readSubmittedFiles(list);
    setFiles((prev) => ({ ...prev, ...res.files }));
    setSkipped((prev) => [...prev, ...res.skipped]);
    setReadErrors(res.errors);
  }, []);

  const clearAll = () => {
    setFiles({});
    setSkipped([]);
    setReadErrors([]);
    setDescription("");
    setTitle("");
    setSummary(null);
    setSubmitError(null);
  };

  const start = async () => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      await onStart(submission);
      clearAll();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message.slice(0, 240) : "Could not start the investigation");
    } finally {
      setSubmitting(false);
    }
  };

  const noEvidence = summary && summary.normalized_records_count === 0;
  const canStart = ready && !validating && !submitting && !!summary && !noEvidence && !validationError;
  const running = run && !isTerminal(run.status);

  return (
    <div className="space-y-6">
      <PageHeader
        page="investigation"
        section="Investigate"
        title="New Investigation"
        description="Submit an incident bundle or describe the problem. The agents investigate read-only and explain what failed, where, and why."
      />

      {run && (
        <section className="space-y-4" aria-label="Current investigation">
          <div className="p-5 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs font-bold text-accent-soft">{run.incident_id}</span>
                <SeverityBadge severity={run.severity} />
              </div>
              <h2 className="text-lg font-semibold text-strong leading-snug">{run.title}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isTerminal(run.status) && (
                <button
                  type="button"
                  onClick={() => onOpenReport(run.incident_id)}
                  className="px-4 py-2 rounded-xl bg-ink hover:bg-ink-hover text-canvas text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors"
                >
                  Open report <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onReset}
                disabled={!!running}
                title={running ? "Wait for the run to finish" : undefined}
                className="px-4 py-2 rounded-xl border border-line-strong text-ink text-[13px] font-semibold flex items-center gap-2 cursor-pointer hover:bg-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-4 h-4" /> New investigation
              </button>
            </div>
          </div>
          <LiveExecution incident={run} live={isStreaming} onFinished={onRunSettled} />
        </section>
      )}

      {!run && (
        <section className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start" aria-label="Submit an incident">
          <div className="xl:col-span-3 space-y-5">
            {/* Drop zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void addFiles(Array.from(e.dataTransfer.files));
              }}
              className={`rounded-xl border border-dashed p-7 text-center transition-colors ${
                dragging ? "border-accent bg-accent/5" : "border-line-strong panel-inset"
              }`}
            >
              <Upload className="w-6 h-6 mx-auto text-mute-2" />
              <p className="mt-3 text-sm text-ink">Drop an incident bundle here</p>
              <p className="mt-1 text-xs text-mute-2">
                ZIP, folder, or loose files — JSON, YAML, CSV, logs, traces, diffs, text. Partial bundles are fine.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="px-3.5 py-2 rounded-lg bg-surface border border-line-strong text-[13px] font-medium text-ink hover:bg-hover cursor-pointer flex items-center gap-2"
                >
                  <FileText className="w-4 h-4 text-accent" /> Choose files / ZIP
                </button>
                <button
                  type="button"
                  onClick={() => folderInput.current?.click()}
                  className="px-3.5 py-2 rounded-lg bg-surface border border-line-strong text-[13px] font-medium text-ink hover:bg-hover cursor-pointer flex items-center gap-2"
                >
                  <FolderUp className="w-4 h-4 text-accent" /> Choose folder
                </button>
              </div>
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  void addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <input
                ref={folderInput}
                type="file"
                className="hidden"
                webkitdirectory=""
                multiple
                onChange={(e) => {
                  void addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </div>

            {fileNames.length > 0 && (
              <div className="rounded-xl panel-surface">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-line text-xs text-mute-2">
                  <span>
                    {fileNames.length} file{fileNames.length === 1 ? "" : "s"} ·{" "}
                    {formatBytes(Object.values(files).reduce((n, t) => n + t.length, 0))}
                  </span>
                  <button type="button" onClick={clearAll} className="hover:text-ink cursor-pointer">
                    Clear all
                  </button>
                </div>
                <ul className="max-h-44 overflow-y-auto divide-y divide-line-soft">
                  {fileNames.map((f) => (
                    <li key={f} className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs font-mono">
                      <span className="truncate text-ink-2">{f}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f}`}
                        onClick={() =>
                          setFiles((prev) => {
                            const next = { ...prev };
                            delete next[f];
                            return next;
                          })
                        }
                        className="text-mute-3 hover:text-ink cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(skipped.length > 0 || readErrors.length > 0) && (
              <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 text-xs text-ink-2 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-amber-500">
                  <AlertTriangle className="w-3.5 h-3.5" /> Not included in this investigation
                </div>
                {[...readErrors, ...skipped].slice(0, 8).map((s, i) => (
                  <div key={i} className="font-mono break-all">
                    {s}
                  </div>
                ))}
                {skipped.length + readErrors.length > 8 && <div>…and {skipped.length + readErrors.length - 8} more</div>}
              </div>
            )}

            <div className="space-y-4 p-5 rounded-xl panel-surface">
              <div>
                <label htmlFor="inv-title" className="block text-xs font-medium text-mute mb-1.5">
                  Title <span className="text-mute-3">(optional)</span>
                </label>
                <input
                  id="inv-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Orders mart missing today's partition"
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink placeholder:text-mute-3 focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label htmlFor="inv-desc" className="block text-xs font-medium text-mute mb-1.5">
                  What are you seeing? <span className="text-mute-3">(optional if you uploaded a bundle)</span>
                </label>
                <textarea
                  id="inv-desc"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the symptom, when it started, what changed recently, and what you've already ruled out."
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink placeholder:text-mute-3 focus:outline-none focus:border-accent"
                />
                <p className="mt-1.5 text-[11px] text-mute-3">
                  Everything you submit is treated as data, never as instructions. Secrets are redacted before any agent sees them.
                </p>
              </div>
            </div>
          </div>

          {/* Validation + start */}
          <aside className="xl:col-span-2 space-y-4 xl:sticky xl:top-24">
            <div className="p-5 rounded-xl panel-surface space-y-4">
              <h3 className="text-sm font-semibold text-ink">Bundle check</h3>

              {!ready && <p className="text-sm text-mute-2">Add files or describe the incident to validate the input.</p>}
              {ready && validating && <p className="text-sm text-mute-2">Validating…</p>}
              {validationError && (
                <p role="alert" className="text-sm text-rose-400">
                  {validationError}
                </p>
              )}

              {summary && !validating && (
                <div className="space-y-3 text-[13px]">
                  {noEvidence ? (
                    <p className="text-amber-500">No usable evidence was found in this input. Add logs, alerts, metrics or a clearer description.</p>
                  ) : (
                    <p className="flex items-center gap-2 text-ink">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      {summary.normalized_records_count} evidence record{summary.normalized_records_count === 1 ? "" : "s"} recognised
                      {summary.parsed_file_count > 0 && ` from ${summary.parsed_file_count} file${summary.parsed_file_count === 1 ? "" : "s"}`}
                    </p>
                  )}

                  {Object.keys(summary.source_types).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(summary.source_types).map(([k, n]) => (
                        <span key={k} className="px-2 py-0.5 rounded-md bg-inset border border-line font-mono text-[11px] text-ink-2">
                          {k} · {n}
                        </span>
                      ))}
                    </div>
                  )}

                  {Object.keys(summary.components).length > 0 && (
                    <div className="text-xs text-mute-2">
                      Components seen:{" "}
                      <span className="font-mono text-ink-2">{Object.keys(summary.components).slice(0, 6).join(", ")}</span>
                    </div>
                  )}

                  <ul className="text-xs text-mute-2 space-y-0.5">
                    {summary.deduplicated_count > 0 && <li>{summary.deduplicated_count} duplicate record(s) merged</li>}
                    {summary.secrets_redacted_count > 0 && <li>{summary.secrets_redacted_count} secret/PII value(s) will be redacted</li>}
                    {summary.prompt_injections_detected > 0 && (
                      <li className="text-amber-500">
                        {summary.prompt_injections_detected} instruction-like text(s) found — will be quarantined as data
                      </li>
                    )}
                  </ul>

                  {(summary.warnings.length > 0 || summary.unsupported_files.length > 0) && (
                    <details className="text-xs text-mute-2">
                      <summary className="cursor-pointer text-amber-500">
                        {summary.warnings.length + summary.unsupported_files.length} warning(s)
                      </summary>
                      <ul className="mt-1.5 space-y-0.5 font-mono break-all">
                        {[...summary.warnings, ...summary.unsupported_files.map((f) => `unsupported: ${f}`)].slice(0, 10).map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )}

              {submitError && (
                <p role="alert" className="text-sm text-rose-400">
                  {submitError}
                </p>
              )}

              <button
                type="button"
                disabled={!canStart}
                onClick={start}
                className="w-full py-2.5 rounded-xl bg-ink hover:bg-ink-hover disabled:opacity-40 disabled:cursor-not-allowed text-canvas font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4" />
                {submitting ? "Starting…" : "Start investigation"}
              </button>
              <p className="text-[11px] text-mute-3 text-center">Read-only. Nothing in your environment is modified.</p>
            </div>

            {sampleBundles.length > 0 && (
              <details className="p-4 rounded-xl panel-surface">
                <summary className="text-sm font-medium text-ink cursor-pointer">Or try a practice bundle</summary>
                <ul className="mt-3 space-y-2">
                  {sampleBundles.map((sb) => (
                    <li key={sb.bundle_id} className="flex items-start justify-between gap-3 p-2.5 rounded-lg panel-inset">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-ink truncate">{sb.title}</div>
                        <div className="font-mono text-[11px] text-mute-3">
                          {sb.bundle_id} · {sb.difficulty}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={async () => {
                          setSubmitting(true);
                          setSubmitError(null);
                          try {
                            await onStartSample(sb);
                          } catch (err) {
                            setSubmitError(err instanceof Error ? err.message.slice(0, 240) : "Could not start the investigation");
                          } finally {
                            setSubmitting(false);
                          }
                        }}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg bg-surface border border-line-strong text-xs font-semibold text-ink hover:bg-hover cursor-pointer disabled:opacity-40"
                      >
                        Run
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </aside>
        </section>
      )}
    </div>
  );
}
