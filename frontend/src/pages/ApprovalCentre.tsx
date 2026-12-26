import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson,
  FileText,
  Lock,
  RefreshCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { ApprovalDecisionType, IncidentRecord } from "../types";
import { triggerDownload } from "../api";
import { EvidencePill, SeverityBadge, StatusBadge } from "../components/EvidenceBadge";
import { IncidentPicker } from "../components/IncidentPicker";
import { ACTION_LABEL } from "./Resolution";

export function ApprovalCentre({
  incident,
  incidents,
  onSelect,
  onOpenResolution,
  onDecision,
}: {
  incident: IncidentRecord | null;
  incidents: IncidentRecord[];
  onSelect: (id: string) => void;
  onOpenResolution: (id: string) => void;
  onDecision: (id: string, decision: ApprovalDecisionType, reviewer: string, notes: string) => Promise<void>;
}) {
  const [viewMode, setViewMode] = useState<"human" | "json">("human");
  const [expandEvidence, setExpandEvidence] = useState(false);
  const [reviewer, setReviewer] = useState("oncall-sre@nirnay.ops");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const eligible = incidents.filter((i) => i.approval_package);
  const picker = <IncidentPicker incidents={eligible} value={incident?.incident_id ?? ""} onChange={onSelect} />;

  if (!incident || !incident.approval_package) {
    return (
      <div className="space-y-4">
        {picker}
        <div className="p-10 text-center text-sm text-mute-2 rounded-xl panel-surface">
          No approval package yet. One appears when an investigation finishes and stops at the human gate.
        </div>
      </div>
    );
  }

  const pkg = incident.approval_package;
  const s = pkg.one_screen_summary;
  const plan = pkg.resolution ?? incident.resolution ?? null;
  const rec = plan?.recommendation ?? null;
  const decided = incident.decisions.length > 0;
  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));

  const handleDecision = async (decision: ApprovalDecisionType) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await onDecision(incident.incident_id, decision, reviewer, notes);
      setFeedback(
        decision === "APPROVE"
          ? "Approval recorded in audit log. No automated execution was performed (mandatory human gate enforced)."
          : decision === "REJECT"
          ? "Rejection recorded in audit log. Proposed fix was NOT applied."
          : "Additional investigation loop triggered with your guidance."
      );
      setNotes("");
    } finally {
      setSubmitting(false);
    }
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(pkg, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {picker}
        {plan && (
          <button type="button" onClick={() => onOpenResolution(incident.incident_id)} className="cursor-pointer rounded-lg border border-line-strong bg-inset px-3.5 py-2 text-xs font-medium text-ink hover:bg-hover">
            Open full resolution design
          </button>
        )}
      </div>

      {/* Header + Export Controls */}
      <div className="p-6 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-accent-soft">{incident.incident_id}</span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-inset border border-line text-mute font-mono text-xs font-medium">
              <Lock className="w-3 h-3" />
              AUTO-EXECUTION DISABLED
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-ink text-canvas font-mono text-xs font-bold">
              NOT APPLIED
            </span>
          </div>
          <h1 className="text-xl font-bold text-ink tracking-tight">Human Approval Centre</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `/api/incidents/${encodeURIComponent(incident.incident_id)}/approval-package?format=json`,
                `${incident.incident_id}-approval-package.json`
              )
            }
            className="px-3.5 py-2 rounded-lg bg-inset hover:bg-hover border border-line-strong text-xs font-medium text-ink flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-accent" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `/api/incidents/${encodeURIComponent(incident.incident_id)}/approval-package?format=markdown`,
                `${incident.incident_id}-approval-package.md`
              )
            }
            className="px-3.5 py-2 rounded-lg bg-inset hover:bg-hover border border-line-strong text-xs font-medium text-ink flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-mute" />
            Export Markdown
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `/api/incidents/${encodeURIComponent(incident.incident_id)}/reasoning-trace`,
                `${incident.incident_id}-reasoning-trace.json`
              )
            }
            className="px-3.5 py-2 rounded-lg bg-inset hover:bg-hover border border-line-strong text-xs font-medium text-ink flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-accent-soft" />
            Reasoning Trace
          </button>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div className="inline-flex items-center gap-1 bg-surface p-1 rounded-xl border border-line">
        <button
          type="button"
          onClick={() => setViewMode("human")}
          className={`px-4 py-2 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
            viewMode === "human"
              ? "bg-ink text-canvas"
              : "text-mute-2 hover:text-ink"
          }`}
        >
          Executive Summary
        </button>
        <button
          type="button"
          onClick={() => setViewMode("json")}
          className={`px-4 py-2 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
            viewMode === "json"
              ? "bg-ink text-canvas"
              : "text-mute-2 hover:text-ink"
          }`}
        >
          Raw JSON Package
        </button>
      </div>

      {viewMode === "human" ? (
        <div className="p-6 rounded-xl panel-surface space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
            <h2 className="text-base font-bold text-ink">
              One-Screen Pre-Flight Decision Summary
            </h2>
            <span className="font-mono text-xs font-semibold text-accent-soft">
              Confidence: {Math.round(Number(s.confidence ?? 0) * 100)}% ({String(s.uncertainty_level)})
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            <div className="p-4 rounded-xl panel-inset space-y-2">
              <div className="font-mono text-xs font-bold uppercase text-mute-2">What Broke (Symptom)</div>
              <p className="text-ink leading-relaxed">{String(s.what_broke)}</p>
              <div className="text-xs text-mute-2 font-mono pt-1">
                First affected: {String(s.first_affected_component)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-inset border border-line space-y-2">
              <div className="font-mono text-xs font-bold uppercase text-mute">Why It Broke (Root Cause)</div>
              <p className="text-ink leading-relaxed">{String(s.why_it_broke)}</p>
            </div>
            <div className="md:col-span-2 p-4 rounded-xl bg-inset border border-line space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold uppercase text-ink-2">
                  Recommended Change (NOT APPLIED)
                </span>
                <span className="font-mono text-xs font-semibold text-mute">change_applied = false</span>
              </div>
              <p className="text-sm text-ink leading-relaxed font-semibold">{String(s.what_to_change)}</p>
            </div>
          </div>

          {rec && plan && (
            <div className="p-4 rounded-xl bg-inset border border-line space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold uppercase text-ink-2">Agent recommendation</span>
                <span className="font-mono text-xs font-bold text-ink">
                  {ACTION_LABEL[rec.action]} · {rec.confidence_pct}% · independent review: {plan.review.verdict.replaceAll("_", " ").toLowerCase()}
                </span>
              </div>
              <p className="text-[13px] text-ink-2 leading-relaxed">{rec.summary}</p>
              {rec.conditions.length > 0 && (
                <ul className="space-y-1 text-[13px] text-ink-2">
                  {rec.conditions.map((c, i) => <li key={i}>{i + 1}. {c}</li>)}
                </ul>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div className="p-3 rounded-xl panel-inset text-ink flex items-center justify-between"><span>Impacted</span><strong>{plan.impacted_components.length}</strong></div>
                <div className="p-3 rounded-xl panel-inset text-ink flex items-center justify-between"><span>Risks</span><strong>{plan.risks.length}</strong></div>
                <div className="p-3 rounded-xl panel-inset text-ink flex items-center justify-between"><span>Objections</span><strong>{plan.review.objections.length}</strong></div>
                <div className="p-3 rounded-xl panel-inset text-ink flex items-center justify-between"><span>Rollback steps</span><strong>{plan.rollback.steps.length}</strong></div>
              </div>
            </div>
          )}

          {/* Pre-Flight Guardrail Checklist */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs font-mono">
            <div className="p-3.5 rounded-xl bg-inset border border-line text-ink-2 flex items-center justify-between">
              <span>Read-Only</span>
              <strong>{pkg.guardrails.read_only_enforced ? "PASS" : "OFF"}</strong>
            </div>
            <div className="p-3.5 rounded-xl panel-inset text-ink flex items-center justify-between">
              <span>Secrets Masked</span>
              <strong className="text-mute">{pkg.guardrails.secrets_redacted_count}</strong>
            </div>
            <div className="p-3.5 rounded-xl panel-inset text-ink flex items-center justify-between">
              <span>Injections Blocked</span>
              <strong className="text-mute">{pkg.guardrails.prompt_injections_detected}</strong>
            </div>
            <div className="p-3.5 rounded-xl panel-inset text-ink flex items-center justify-between">
              <span>Seed / Loops</span>
              <strong className="text-accent-soft">
                {pkg.reproducibility.seed} / L{pkg.reproducibility.investigation_loops}
              </strong>
            </div>
          </div>

          {/* Expandable Evidence Links */}
          <div className="border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setExpandEvidence((v) => !v)}
              className="flex items-center gap-2 text-[13px] font-semibold text-accent-soft hover:text-accent cursor-pointer"
            >
              {expandEvidence ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {expandEvidence ? "Hide" : "Expand"} Cited Evidence Ledger ({pkg.evidence_citations.length} citations)
            </button>
            {expandEvidence && (
              <div className="mt-3 space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {pkg.evidence_citations.map((ev) => (
                  <div key={ev.evidence_id} className="p-3.5 rounded-xl panel-inset text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                        <span className="font-semibold text-ink">{ev.title}</span>
                      </div>
                      <span className="font-mono text-mute-3">{ev.source_ref}</span>
                    </div>
                    <p className="font-mono text-ink-2 leading-relaxed">{ev.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl panel-surface overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-line bg-surface-1">
            <span className="font-mono text-xs font-semibold text-mute-2">
              approval_package.json · v{pkg.package_version}
            </span>
            <button
              type="button"
              onClick={copyJson}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface hover:bg-canvas border border-line-strong text-xs font-mono text-ink cursor-pointer"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-mute" /> : <Copy className="w-3.5 h-3.5 text-accent" />}
              {copiedJson ? "Copied JSON" : "Copy JSON"}
            </button>
          </div>
          <pre className="p-5 text-xs font-mono text-ink overflow-x-auto max-h-[500px] overflow-y-auto leading-relaxed bg-surface-1">
            {JSON.stringify(pkg, null, 2)}
          </pre>
        </div>
      )}

      {/* Mandatory Human Decision Gate */}
      <div className="p-6 rounded-xl panel-surface border-accent/40 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-accent-soft" />
            <h2 className="text-base font-bold text-ink">Mandatory Human Engineer Decision Gate</h2>
          </div>
          <span className="text-xs font-mono text-mute-2">
            Recording a decision updates audit governance only — zero automated execution.
          </span>
        </div>

        {feedback && (
          <div className="p-3.5 rounded-xl bg-inset border border-line text-[13px] text-ink-2 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-mute shrink-0" />
            {feedback}
          </div>
        )}

        {rec && (rec.action === "DO_NOT_APPLY" || rec.action === "INVESTIGATE_FURTHER") && (
          <div className="p-3.5 rounded-xl bg-inset border border-line text-[13px] text-ink-2">
            The agents recommend <strong>{ACTION_LABEL[rec.action].toLowerCase()}</strong>. You can still decide otherwise; your decision and notes are recorded either way.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
          <div>
            <label className="block text-mute font-medium mb-1.5">Reviewer Identity</label>
            <input
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-mute font-medium mb-1.5">Decision Notes / Guidance</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Verified against staging PR; approved for manual cherry-pick..."
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink placeholder:text-mute-3 focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("APPROVE")}
            className="px-4 py-2.5 rounded-xl bg-ink hover:bg-ink-hover text-canvas font-semibold text-[13px] flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            Approve (nothing is applied)
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("REQUEST_MORE_INVESTIGATION")}
            className="px-4 py-2.5 rounded-xl bg-transparent hover:bg-hover border border-line-strong text-ink font-semibold text-[13px] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RefreshCcw className="w-4 h-4 text-mute-2" />
            Request further investigation
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("REJECT")}
            className="px-4 py-2.5 rounded-xl bg-transparent hover:bg-hover border border-line-strong text-rose-400 font-semibold text-[13px] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <XCircle className="w-4 h-4" />
            Reject
          </button>
        </div>

        {incident.decisions.length > 0 && (
          <div className="pt-4 border-t border-line space-y-2.5">
            <div className="text-xs font-mono font-semibold uppercase text-mute-2">Decision history ({decided ? incident.decisions.length : 0})</div>
            {incident.decisions.map((d) => (
              <div
                key={d.decision_id}
                className="p-3 rounded-xl panel-inset text-[13px] flex flex-wrap justify-between gap-2"
              >
                <div>
                  <span className="font-mono font-bold text-accent-soft mr-2">{d.decision}</span>
                  <span className="text-ink">by {d.reviewer}</span>
                  {d.notes && <span className="text-mute"> — "{d.notes}"</span>}
                </div>
                <span className="font-mono text-xs text-mute flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-mute" />
                  execution_performed=false · {d.timestamp}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
