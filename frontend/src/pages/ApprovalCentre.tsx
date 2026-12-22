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

export function ApprovalCentre({
  incident,
  onDecision,
}: {
  incident: IncidentRecord | null;
  onDecision: (id: string, decision: ApprovalDecisionType, reviewer: string, notes: string) => Promise<void>;
}) {
  const [viewMode, setViewMode] = useState<"human" | "json">("human");
  const [expandEvidence, setExpandEvidence] = useState(false);
  const [reviewer, setReviewer] = useState("oncall-sre@shaastra.ops");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  if (!incident || !incident.approval_package) {
    return (
      <div className="p-10 text-center text-sm text-slate-400 rounded-xl panel-surface">
        Approval Package will appear once ApprovalAgent completes packaging and halts at the human gate.
      </div>
    );
  }

  const pkg = incident.approval_package;
  const s = pkg.one_screen_summary;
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
    <div className="space-y-5">
      {/* Header + Export Controls */}
      <div className="p-5 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-cyan-300 font-semibold">{incident.incident_id}</span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono text-[10px]">
              <Lock className="w-3 h-3" />
              AUTO-EXECUTION DISABLED
            </span>
          </div>
          <h1 className="text-lg font-bold text-white tracking-tight">Human Approval Centre</h1>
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
            className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Export JSON Package
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `/api/incidents/${encodeURIComponent(incident.incident_id)}/approval-package?format=markdown`,
                `${incident.incident_id}-approval-package.md`
              )
            }
            className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-400" />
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
            className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-violet-400" />
            Reasoning Trace
          </button>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setViewMode("human")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            viewMode === "human"
              ? "bg-cyan-500/20 text-cyan-100 border border-cyan-400/40"
              : "bg-white/[0.03] text-slate-400 border border-white/[0.06]"
          }`}
        >
          Human-Readable Executive Package
        </button>
        <button
          type="button"
          onClick={() => setViewMode("json")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            viewMode === "json"
              ? "bg-cyan-500/20 text-cyan-100 border border-cyan-400/40"
              : "bg-white/[0.03] text-slate-400 border border-white/[0.06]"
          }`}
        >
          Machine-Readable JSON Package
        </button>
      </div>

      {viewMode === "human" ? (
        <div className="space-y-4">
          {/* One-Screen Summary */}
          <div className="p-5 rounded-xl panel-surface space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                One-Screen Pre-Flight Decision Summary
              </h2>
              <span className="font-mono text-xs text-cyan-300">
                Confidence: {Math.round(Number(s.confidence ?? 0) * 100)}% ({String(s.uncertainty_level)})
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl panel-inset space-y-1.5">
                <div className="font-mono text-[10px] uppercase text-cyan-400">What Broke (Symptom)</div>
                <p className="text-slate-200 leading-relaxed">{String(s.what_broke)}</p>
                <div className="text-[11px] text-slate-400 font-mono pt-1">
                  First affected: {String(s.first_affected_component)}
                </div>
              </div>
              <div className="p-4 rounded-xl panel-inset space-y-1.5">
                <div className="font-mono text-[10px] uppercase text-rose-400">Why It Broke (Root Cause)</div>
                <p className="text-slate-200 leading-relaxed">{String(s.why_it_broke)}</p>
              </div>
              <div className="md:col-span-2 p-4 rounded-xl panel-inset border-amber-500/35 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase text-amber-400">
                    Recommended Change (NOT APPLIED)
                  </span>
                  <span className="font-mono text-[10px] text-amber-300">change_applied = false</span>
                </div>
                <p className="text-white leading-relaxed font-medium">{String(s.what_to_change)}</p>
              </div>
            </div>

            {/* Pre-Flight Guardrail Checklist */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 flex items-center justify-between">
                <span>Read-Only</span>
                <strong>{pkg.guardrails.read_only_enforced ? "PASS" : "OFF"}</strong>
              </div>
              <div className="p-3 rounded-xl panel-inset text-slate-200 flex items-center justify-between">
                <span>Secrets Masked</span>
                <strong className="text-amber-300">{pkg.guardrails.secrets_redacted_count}</strong>
              </div>
              <div className="p-3 rounded-xl panel-inset text-slate-200 flex items-center justify-between">
                <span>Injections Blocked</span>
                <strong className="text-rose-300">{pkg.guardrails.prompt_injections_detected}</strong>
              </div>
              <div className="p-3 rounded-xl panel-inset text-slate-200 flex items-center justify-between">
                <span>Seed / Loops</span>
                <strong className="text-cyan-300">
                  {pkg.reproducibility.seed} / L{pkg.reproducibility.investigation_loops}
                </strong>
              </div>
            </div>

            {/* Expandable Evidence Links */}
            <div className="border-t border-white/[0.07] pt-3">
              <button
                type="button"
                onClick={() => setExpandEvidence((v) => !v)}
                className="flex items-center gap-2 text-xs font-semibold text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                {expandEvidence ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                {expandEvidence ? "Hide" : "Expand"} Full Evidence Ledger ({pkg.evidence_citations.length} citations)
              </button>
              {expandEvidence && (
                <div className="mt-3 space-y-2 max-h-72 overflow-y-auto pr-1">
                  {pkg.evidence_citations.map((ev) => (
                    <div key={ev.evidence_id} className="p-3 rounded-xl panel-inset text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                          <span className="font-semibold text-slate-200">{ev.title}</span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-500">{ev.source_ref}</span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400">{ev.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl panel-surface overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.07] bg-[#080C16]">
            <span className="font-mono text-xs text-slate-400">approval_package.json · v{pkg.package_version}</span>
            <button
              type="button"
              onClick={copyJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.1] text-xs font-mono text-slate-200 cursor-pointer"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedJson ? "Copied JSON" : "Copy JSON"}
            </button>
          </div>
          <pre className="p-4 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-[480px] overflow-y-auto leading-relaxed bg-[#060911]">
            {JSON.stringify(pkg, null, 2)}
          </pre>
        </div>
      )}

      {/* Mandatory Human Decision Gate */}
      <div className="p-5 rounded-xl panel-surface border-cyan-500/35 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">Mandatory Human Engineer Decision Gate</h2>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Recording a decision updates audit governance only — zero automated execution.
          </span>
        </div>

        {feedback && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Reviewer Identity</label>
            <input
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#070B13] border border-white/10 text-slate-100 font-mono focus:outline-none focus:border-cyan-400/50"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-slate-400 mb-1">Decision Notes / Follow-Up Investigation Guidance</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Verified against staging PR; approved for manual cherry-pick / request deeper IAM audit..."
              className="w-full px-3 py-2 rounded-lg bg-[#070B13] border border-white/10 text-slate-100 focus:outline-none focus:border-cyan-400/50"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("APPROVE")}
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            Approve Package (No Auto-Apply)
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("REQUEST_MORE_INVESTIGATION")}
            className="px-4 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCcw className="w-4 h-4" />
            Request Further Investigation
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("REJECT")}
            className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <XCircle className="w-4 h-4" />
            Reject Diagnosis
          </button>
        </div>

        {incident.decisions.length > 0 && (
          <div className="pt-3 border-t border-white/[0.07] space-y-2">
            <div className="text-[11px] font-mono uppercase text-slate-400">Decision Audit History</div>
            {incident.decisions.map((d) => (
              <div key={d.decision_id} className="p-2.5 rounded-lg panel-inset text-xs flex flex-wrap justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-cyan-300 mr-2">{d.decision}</span>
                  <span className="text-slate-200">by {d.reviewer}</span>
                  {d.notes && <span className="text-slate-400"> — "{d.notes}"</span>}
                </div>
                <span className="font-mono text-[10px] text-emerald-300 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-400" />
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
