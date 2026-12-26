import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Download, FileJson, FileText, HelpCircle, Plus, ShieldAlert, Terminal } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { CausalGraphSvg } from "../components/CausalGraphSvg";
import { EvidencePill, SeverityBadge } from "../components/EvidenceBadge";
import { IncidentReportCard } from "../components/IncidentReportCard";
import { LiveExecution } from "../components/LiveExecution";
import { TimeMachine } from "../components/TimeMachine";
import { api } from "../api";
import type { IncidentRecord, SubmissionPayload } from "../types";
import {
  buildJsonPackage,
  buildMarkdown,
  describeTokens,
  downloadBlob,
  formatDuration,
  hypothesisBucket,
  isTerminal,
  locatorOf,
  pct,
  runStateLabel,
} from "../lib/report";

function Section({ n, title, children }: { n: number | string; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl panel-surface p-6 space-y-4" aria-labelledby={`sec-${n}`}>
      <h2 id={`sec-${n}`} className="flex items-baseline gap-3 text-base font-semibold text-strong">
        <span className="font-mono text-xs text-accent">{String(n).padStart(2, "0")}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const ROLE_ORDER: Record<string, number> = {
  UPSTREAM_CONTEXT: 0,
  ROOT_CAUSE: 1,
  INTERMEDIATE: 2,
  AFFECTED_DOWNSTREAM: 3,
  SYMPTOM: 4,
};

const ROLE_LABEL: Record<string, string> = {
  ROOT_CAUSE: "Root cause",
  INTERMEDIATE: "Propagation",
  AFFECTED_DOWNSTREAM: "Downstream impact",
  SYMPTOM: "Observed symptom",
  UPSTREAM_CONTEXT: "Context",
};

function alertField(a: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = a[k];
    if (typeof v === "string" && v) return v;
    if (typeof v === "number") return String(v);
  }
  return "";
}

export function InvestigationReport({
  incident,
  submission,
  onNew,
  onWatchLive,
  onBack,
  onOpenResolution,
}: {
  incident: IncidentRecord | null;
  submission: SubmissionPayload | null;
  onNew: () => void;
  onWatchLive: (id: string) => void;
  onBack: () => void;
  onOpenResolution?: (id: string) => void;
}) {
  const [showTrace, setShowTrace] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const evidenceMap = useMemo(
    () => Object.fromEntries((incident?.evidence_ledger ?? []).map((e) => [e.evidence_id, e])),
    [incident?.evidence_ledger]
  );
  const citedBy = useMemo(() => {
    const map = new Map<string, number>();
    incident?.rca?.claim_checks.forEach((c) => c.cited_evidence_ids.forEach((id) => map.set(id, (map.get(id) ?? 0) + 1)));
    return map;
  }, [incident]);

  if (!incident) {
    return (
      <div className="space-y-6">
        <PageHeader page="report" section="Investigate" title="Investigation Report" />
        <div className="p-10 text-center rounded-xl panel-surface space-y-4">
          <p className="text-sm text-mute-2">No investigation selected. Start a new one or open a previous report.</p>
          <div className="flex justify-center gap-3">
            <button type="button" onClick={onNew} className="px-4 py-2 rounded-xl bg-ink hover:bg-ink-hover text-canvas text-[13px] font-semibold cursor-pointer">
              New investigation
            </button>
            <button type="button" onClick={onBack} className="px-4 py-2 rounded-xl border border-line-strong text-ink text-[13px] font-semibold cursor-pointer hover:bg-hover">
              All reports
            </button>
          </div>
        </div>
      </div>
    );
  }

  const rca = incident.rca;
  const m = incident.metrics;
  const tokens = describeTokens(m);
  const done = isTerminal(incident.status);
  const failed = incident.status === "FAILED";
  const failureReason = [...incident.events].reverse().find((e) => e.event_type === "ERROR")?.message ?? "";

  const exportMd = () => {
    try {
      downloadBlob(`${incident.incident_id}-investigation-report.md`, "text/markdown", buildMarkdown(incident));
      setExportError(null);
    } catch {
      setExportError("Could not generate the Markdown report.");
    }
  };
  const exportPdf = async () => {
    try {
      const blob = await api.downloadReportPdf(incident.incident_id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${incident.incident_id}-incident-report.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportError(null);
    } catch {
      setExportError("Could not generate the PDF report.");
    }
  };
  const exportJson = async () => {
    try {
      const pkg = await buildJsonPackage(incident, submission);
      downloadBlob(`${incident.incident_id}-investigation-package.json`, "application/json", JSON.stringify(pkg, null, 2));
      setExportError(null);
    } catch {
      setExportError("Could not generate the JSON package.");
    }
  };

  const chain = rca ? [...rca.causal_nodes].sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9)) : [];
  const buckets = (["supported", "rejected", "unresolved"] as const).map((b) => ({
    key: b,
    items: incident.hypotheses.filter((h) => hypothesisBucket(h.status) === b),
  }));
  const ungrounded = rca?.claim_checks.filter((c) => !c.grounded) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        page="report"
        section="Investigate"
        title="Investigation Report"
        description={`${incident.incident_id} · ${incident.title}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onBack} className="px-3.5 py-2 rounded-lg border border-line-strong text-ink hover:bg-hover text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> All reports
            </button>
            <button type="button" onClick={exportPdf} disabled={!done || failed || !incident.rca} className="px-3.5 py-2 rounded-lg bg-ink hover:bg-ink-hover disabled:opacity-40 text-canvas text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
              <Download className="w-4 h-4" /> PDF
            </button>
            <button type="button" onClick={exportMd} disabled={!done} className="px-3.5 py-2 rounded-lg border border-line-strong text-ink hover:bg-hover disabled:opacity-40 text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
              <FileText className="w-4 h-4" /> Markdown
            </button>
            <button type="button" onClick={exportJson} disabled={!done} className="px-3.5 py-2 rounded-lg border border-line-strong text-ink hover:bg-hover disabled:opacity-40 text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
              <FileJson className="w-4 h-4" /> JSON package
            </button>
            <button type="button" onClick={onNew} className="px-3.5 py-2 rounded-lg border border-line-strong text-ink hover:bg-hover text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
              <Plus className="w-4 h-4" /> New
            </button>
          </div>
        }
      />
      {exportError && (
        <p role="alert" className="text-sm text-rose-400">
          {exportError}
        </p>
      )}

      {!done && (
        <div className="p-4 rounded-xl border border-accent/40 bg-accent/5 text-sm text-ink flex flex-wrap items-center justify-between gap-3">
          <span>This investigation is still running ({runStateLabel(incident.status)}). The report fills in as agents finish.</span>
          <button type="button" onClick={() => onWatchLive(incident.incident_id)} className="inline-flex items-center gap-1.5 text-accent-soft font-semibold cursor-pointer">
            Watch live <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
      {failed && (
        <div role="alert" className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm text-rose-300">
          {failureReason ? (
            <>
              <span className="font-semibold">Investigation stopped.</span> {failureReason.replace(/^(Investigation stopped|Investigation failed|Run failed): /, "")}
            </>
          ) : (
            "The run failed before producing a complete diagnosis. Evidence and events gathered so far are shown below and in the execution trace."
          )}
        </div>
      )}
      {incident.is_false_alarm && (
        <div className="p-4 rounded-xl border border-line-strong panel-inset text-sm text-ink">
          <span className="font-semibold">Assessed as a false alarm.</span> The agents did not find evidence of a real failure.
        </div>
      )}

      {done && !failed && <IncidentReportCard incidentId={incident.incident_id} version={incident.updated_at} />}

      {/* 1 */}
      <Section n={1} title="Incident summary">
        <div className="flex flex-wrap items-center gap-2.5">
          <SeverityBadge severity={incident.severity} />
          <span className="px-2.5 py-0.5 rounded-md border border-line text-xs text-ink-2">{incident.failure_class_name}</span>
          <span className="font-mono text-xs text-mute-2">{incident.created_at}</span>
        </div>
        {incident.severity_justification && <p className="text-[13px] text-mute">{incident.severity_justification}</p>}
        {rca ? (
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            <div className="p-4 rounded-xl panel-inset">
              <dt className="font-mono text-[11px] uppercase text-mute-2">Observed symptoms</dt>
              <dd className="mt-1 text-ink-2 leading-relaxed">{rca.symptom_description}</dd>
            </div>
            <div className="p-4 rounded-xl panel-inset">
              <dt className="font-mono text-[11px] uppercase text-mute-2">Affected components &amp; impact</dt>
              <dd className="mt-1 text-ink-2 leading-relaxed">
                First affected: <span className="font-mono text-ink">{rca.first_affected_component}</span>
                {rca.blast_radius_components.length > 0 && (
                  <>
                    <br />
                    Downstream ({rca.blast_radius_components.length}):{" "}
                    <span className="font-mono text-ink">{rca.blast_radius_components.join(", ")}</span>
                  </>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-mute-2">No diagnosis available for this run.</p>
        )}
      </Section>

      {/* 2 */}
      <Section n={2} title="Detection">
        {incident.correlated_alerts.length === 0 ? (
          <p className="text-sm text-mute-2">No correlated alerts were recorded.</p>
        ) : (
          <ul className="space-y-2">
            {incident.correlated_alerts.map((a, i) => (
              <li key={i} className="p-3 rounded-lg panel-inset text-[13px] flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono text-xs text-accent-soft font-semibold">{alertField(a, "alert_id", "id") || `alert-${i + 1}`}</span>
                {alertField(a, "component") && <span className="font-mono text-xs text-ink">{alertField(a, "component")}</span>}
                {alertField(a, "severity") && <span className="font-mono text-xs text-mute">{alertField(a, "severity")}</span>}
                <span className="text-ink-2">{alertField(a, "message", "summary", "title", "description")}</span>
                {alertField(a, "timestamp", "time") && <span className="ml-auto font-mono text-[11px] text-mute-3">{alertField(a, "timestamp", "time")}</span>}
              </li>
            ))}
          </ul>
        )}
        {incident.timeline.length > 0 && (
          <details>
            <summary className="text-[13px] text-accent-soft cursor-pointer">Signal timeline ({incident.timeline.length})</summary>
            <div className="mt-3">
              <TimeMachine timeline={incident.timeline} evidenceMap={evidenceMap} />
            </div>
          </details>
        )}
      </Section>

      {/* 3 */}
      <Section n={3} title="Root-cause diagnosis">
        {rca ? (
          <div className="space-y-4">
            <p className="text-lg font-semibold text-strong leading-snug">{rca.summary_one_liner}</p>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-[13px]">
              <div className="p-4 rounded-xl border border-line-strong bg-inset space-y-1.5">
                <div className="font-mono text-[11px] uppercase text-mute-2">Root cause · {rca.root_cause_component}</div>
                <p className="text-ink leading-relaxed">{rca.root_cause_description}</p>
              </div>
              <div className="p-4 rounded-xl panel-inset space-y-1.5">
                <div className="font-mono text-[11px] uppercase text-mute-2">Why this is not just the symptom</div>
                <p className="text-ink-2 leading-relaxed">{rca.symptom_vs_cause_separation}</p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-mute-2">The investigation did not reach a diagnosis.</p>
        )}
      </Section>

      {/* 4 */}
      <Section n={4} title="Causal chain">
        {rca && chain.length > 0 ? (
          <div className="space-y-5">
            <ol className="space-y-2">
              {chain.map((n, i) => (
                <li key={n.node_id} className="flex gap-3 text-[13px]">
                  <span className="mt-0.5 font-mono text-xs text-mute-3 w-5 shrink-0">{i + 1}</span>
                  <div className="min-w-0">
                    <div>
                      <span className="font-mono text-[11px] uppercase text-accent-soft">{ROLE_LABEL[n.role] ?? n.role}</span>{" "}
                      <span className="font-semibold text-ink">{n.label}</span>
                      {n.timestamp && <span className="ml-2 font-mono text-[11px] text-mute-3">{n.timestamp}</span>}
                    </div>
                    <p className="text-ink-2 leading-relaxed">{n.details}</p>
                    {n.evidence_ids.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {n.evidence_ids.map((id) => (
                          <EvidencePill key={id} evidenceId={id} evidenceMap={evidenceMap} />
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <CausalGraphSvg nodes={rca.causal_nodes} edges={rca.causal_edges} evidenceMap={evidenceMap} />
          </div>
        ) : (
          <p className="text-sm text-mute-2">No causal chain could be established from the available evidence.</p>
        )}
      </Section>

      {/* 5 */}
      <Section n={5} title={`Evidence ledger (${incident.evidence_ledger.length})`}>
        {incident.evidence_ledger.length === 0 ? (
          <p className="text-sm text-mute-2">No evidence was retrieved.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="text-mute-2 text-[11px] uppercase tracking-wide border-b border-line">
                  <th className="py-2 pr-4">ID</th>
                  <th className="py-2 pr-4">Source</th>
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2 pr-4">Locator</th>
                  <th className="py-2">Finding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {incident.evidence_ledger.map((ev) => (
                  <tr key={ev.evidence_id} className="align-top">
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-ink-2 break-all">
                      {ev.source_type}
                      <div className="text-mute-3">{ev.source_ref}</div>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-mute whitespace-nowrap">{ev.timestamp}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-mute break-all">{locatorOf(ev)}</td>
                    <td className="py-2.5 text-ink-2">
                      {ev.title}
                      {citedBy.has(ev.evidence_id) && (
                        <span className="ml-2 font-mono text-[11px] text-accent-soft">cited ×{citedBy.get(ev.evidence_id)}</span>
                      )}
                      {ev.prompt_injection_detected && (
                        <span className="ml-2 inline-flex items-center gap-1 text-xs text-amber-500">
                          <ShieldAlert className="w-3.5 h-3.5" /> instruction-like text quarantined
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rca && rca.claim_checks.length > 0 && (
          <div className="pt-2 space-y-2">
            <h3 className="text-[13px] font-semibold text-ink">Claim verification</h3>
            {rca.claim_checks.map((c, i) => (
              <div key={i} className="p-3 rounded-lg panel-inset text-[13px] flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <span
                    className={`px-2 py-0.5 rounded-md border font-mono text-[11px] font-semibold shrink-0 ${
                      c.grounded ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500"
                    }`}
                  >
                    {c.verification_status}
                  </span>
                  <span className="text-ink-2 leading-relaxed">{c.claim}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {c.cited_evidence_ids.map((id) => (
                    <EvidencePill key={id} evidenceId={id} evidenceMap={evidenceMap} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* 6 */}
      <Section n={6} title="Hypothesis results">
        {incident.hypotheses.length === 0 ? (
          <p className="text-sm text-mute-2">No hypotheses were recorded.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {buckets.map(({ key, items }) => (
              <div key={key} className="space-y-2.5">
                <h3 className="font-mono text-[11px] uppercase tracking-wider text-mute-2">
                  {key} · {items.length}
                </h3>
                {items.length === 0 && <p className="text-xs text-mute-3">None</p>}
                {items.map((h) => (
                  <div key={h.hypothesis_id} className="p-3.5 rounded-xl panel-inset space-y-1.5 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-accent-soft">{h.hypothesis_id}</span>
                      <span className="font-mono text-xs text-mute">
                        {h.status} · {pct(h.confidence)}
                      </span>
                    </div>
                    <div className="font-semibold text-ink">{h.title}</div>
                    <p className="text-ink-2 leading-relaxed">{h.description}</p>
                    {[...h.challenger_notes, ...h.verifier_notes].slice(0, 3).map((n, i) => (
                      <p key={i} className="text-xs text-mute border-l-2 border-line-strong pl-2.5">
                        {n}
                      </p>
                    ))}
                    <div className="flex flex-wrap gap-1.5">
                      {h.supporting_evidence_ids.map((id) => (
                        <EvidencePill key={`s-${id}`} evidenceId={id} evidenceMap={evidenceMap} />
                      ))}
                      {h.contradicting_evidence_ids.map((id) => (
                        <span key={`c-${id}`} className="opacity-70" title="Contradicting evidence">
                          <EvidencePill evidenceId={id} evidenceMap={evidenceMap} />
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* 7 */}
      <Section n={7} title="Confidence and limitations">
        {rca ? (
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 rounded-xl panel-inset">
                <div className="text-[11px] uppercase text-mute-2">Confidence</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-strong">{pct(rca.confidence)}</div>
                <div className="mt-0.5 text-xs text-mute-2 flex items-center gap-1">
                  {rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN" && <HelpCircle className="w-3.5 h-3.5" />}
                  {rca.uncertainty_level.replaceAll("_", " ").toLowerCase()}
                </div>
              </div>
              <div className="p-4 rounded-xl panel-inset">
                <div className="text-[11px] uppercase text-mute-2">Evidence coverage</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-strong">{pct(rca.evidence_coverage)}</div>
              </div>
              <div className="p-4 rounded-xl panel-inset">
                <div className="text-[11px] uppercase text-mute-2">Contradictions</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-strong">{rca.conflicting_evidence_count}</div>
              </div>
              <div className="p-4 rounded-xl panel-inset">
                <div className="text-[11px] uppercase text-mute-2">Ungrounded claims</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-strong">{ungrounded.length}</div>
              </div>
            </div>
            <p className="text-ink-2 leading-relaxed">{rca.uncertainty_rationale}</p>
            {rca.confidence_breakdown && (
              <p className="font-mono text-xs text-mute">
                {rca.confidence_breakdown.formula} = {rca.confidence_breakdown.final_confidence}
                {rca.confidence_breakdown.cap_applied ? ` · ${rca.confidence_breakdown.cap_applied}` : ""}
              </p>
            )}
            {rca.missing_evidence.length > 0 && (
              <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-amber-500">
                  <AlertTriangle className="w-4 h-4" /> Missing evidence
                </div>
                {rca.missing_evidence.map((x, i) => (
                  <div key={i} className="text-ink-2">
                    • {x}
                  </div>
                ))}
              </div>
            )}
            {rca.escalation_recommended && (
              <p className="text-amber-500 font-medium">A human should review this diagnosis before anyone acts on it.</p>
            )}
            {ungrounded.length > 0 && (
              <ul className="space-y-1 text-ink-2">
                {ungrounded.map((c, i) => (
                  <li key={i}>• Not fully supported: {c.claim}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-sm text-mute-2">No confidence assessment — the run did not complete a diagnosis.</p>
        )}
      </Section>

      {/* Handoff: the diagnosis is done, the fix proposal lives on the Resolution page */}
      {incident.resolution && onOpenResolution && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-inset p-5">
          <div className="space-y-1">
            <div className="font-mono text-xs font-semibold uppercase text-mute-2">Next: resolution design</div>
            <p className="text-sm text-ink-2">
              A fix has been proposed and reviewed independently: <strong>{incident.resolution.recommendation.action.replaceAll("_", " ").toLowerCase()}</strong>. Nothing is applied until a person approves it.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenResolution(incident.incident_id)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ink hover:bg-ink-hover text-canvas font-semibold text-[13px] cursor-pointer"
          >
            Review the proposed fix <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Run metrics + trace */}
      <Section n="•" title="Run record">
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
          <div className="p-3.5 rounded-xl panel-inset">
            <dt className="text-[11px] uppercase text-mute-2">Runtime</dt>
            <dd className="mt-1 font-mono text-ink">{m ? formatDuration(m.wall_clock_ms) : "unavailable"}</dd>
          </div>
          <div className="p-3.5 rounded-xl panel-inset">
            <dt className="text-[11px] uppercase text-mute-2">LLM tokens</dt>
            <dd className="mt-1 font-mono text-ink">{tokens.value}</dd>
            <dd className="text-[11px] text-mute-2">{tokens.note}</dd>
          </div>
          <div className="p-3.5 rounded-xl panel-inset">
            <dt className="text-[11px] uppercase text-mute-2">Tool calls</dt>
            <dd className="mt-1 font-mono text-ink">{incident.tool_calls.length}</dd>
          </div>
          <div className="p-3.5 rounded-xl panel-inset">
            <dt className="text-[11px] uppercase text-mute-2">Engine</dt>
            <dd className="mt-1 font-mono text-ink break-all">{m ? `${m.engine_mode}` : "—"}</dd>
            <dd className="text-[11px] text-mute-2 break-all">{m ? `${m.model_version} · seed ${m.seed}` : ""}</dd>
          </div>
        </dl>
        <p className="text-xs text-mute-2">
          Guardrails: read-only {incident.guardrails.read_only_enforced ? "enforced" : "NOT enforced"} · {incident.guardrails.write_attempts_blocked} write attempt(s) blocked ·{" "}
          {incident.guardrails.secrets_redacted_count} secret(s) redacted · {incident.guardrails.prompt_injections_detected} prompt injection(s) quarantined. NIRNAY is an investigation advisor; no production change was made.
        </p>
        <button
          type="button"
          onClick={() => setShowTrace((v) => !v)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-line-strong text-[13px] font-semibold text-ink hover:bg-hover cursor-pointer"
        >
          <Terminal className="w-4 h-4 text-accent" />
          {showTrace ? "Hide" : "Show"} execution trace ({incident.events.length} events)
        </button>
        {showTrace && <LiveExecution incident={incident} live={false} />}
        <div className="flex items-center gap-2 text-xs text-mute-3">
          <Download className="w-3.5 h-3.5" /> Exports include the full trace, evidence locators, and run configuration.
        </div>
      </Section>
    </div>
  );
}
