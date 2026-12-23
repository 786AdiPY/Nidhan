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
  const [reviewer, setReviewer] = useState("oncall-sre@nirnay.ops");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  if (!incident || !incident.approval_package) {
    return (
      <div className="p-10 text-center text-sm text-[#526580] rounded-xl panel-surface">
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
    <div className="space-y-6">
      {/* Header + Export Controls */}
      <div className="p-6 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-[#2C4A8F]">{incident.incident_id}</span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-xs font-medium">
              <Lock className="w-3 h-3" />
              AUTO-EXECUTION DISABLED
            </span>
          </div>
          <h1 className="text-xl font-bold text-[#162544] tracking-tight">Human Approval Centre</h1>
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
            className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-xs font-medium text-[#162544] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#4489BE]" />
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
            className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-xs font-medium text-[#162544] flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-700" />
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
            className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-xs font-medium text-[#162544] flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-[#2C4A8F]" />
            Reasoning Trace
          </button>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div className="inline-flex items-center gap-1 bg-white p-1 rounded-xl border border-[#D5E0EB]">
        <button
          type="button"
          onClick={() => setViewMode("human")}
          className={`px-4 py-2 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
            viewMode === "human"
              ? "bg-[#2C4A8F] text-white"
              : "text-[#526580] hover:text-[#162544]"
          }`}
        >
          Executive Summary
        </button>
        <button
          type="button"
          onClick={() => setViewMode("json")}
          className={`px-4 py-2 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
            viewMode === "json"
              ? "bg-[#2C4A8F] text-white"
              : "text-[#526580] hover:text-[#162544]"
          }`}
        >
          Raw JSON Package
        </button>
      </div>

      {viewMode === "human" ? (
        <div className="p-6 rounded-xl panel-surface space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-4">
            <h2 className="text-base font-bold text-[#162544]">
              One-Screen Pre-Flight Decision Summary
            </h2>
            <span className="font-mono text-xs font-semibold text-[#2C4A8F]">
              Confidence: {Math.round(Number(s.confidence ?? 0) * 100)}% ({String(s.uncertainty_level)})
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            <div className="p-4 rounded-xl panel-inset space-y-2">
              <div className="font-mono text-xs font-bold uppercase text-[#4489BE]">What Broke (Symptom)</div>
              <p className="text-[#162544] leading-relaxed">{String(s.what_broke)}</p>
              <div className="text-xs text-[#526580] font-mono pt-1">
                First affected: {String(s.first_affected_component)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2">
              <div className="font-mono text-xs font-bold uppercase text-rose-800">Why It Broke (Root Cause)</div>
              <p className="text-[#162544] leading-relaxed">{String(s.why_it_broke)}</p>
            </div>
            <div className="md:col-span-2 p-4 rounded-xl bg-amber-50/70 border border-amber-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold uppercase text-amber-900">
                  Recommended Change (NOT APPLIED)
                </span>
                <span className="font-mono text-xs font-semibold text-amber-800">change_applied = false</span>
              </div>
              <p className="text-sm text-[#162544] leading-relaxed font-semibold">{String(s.what_to_change)}</p>
            </div>
          </div>

          {/* Pre-Flight Guardrail Checklist */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs font-mono">
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between">
              <span>Read-Only</span>
              <strong>{pkg.guardrails.read_only_enforced ? "PASS" : "OFF"}</strong>
            </div>
            <div className="p-3.5 rounded-xl panel-inset text-[#162544] flex items-center justify-between">
              <span>Secrets Masked</span>
              <strong className="text-amber-700">{pkg.guardrails.secrets_redacted_count}</strong>
            </div>
            <div className="p-3.5 rounded-xl panel-inset text-[#162544] flex items-center justify-between">
              <span>Injections Blocked</span>
              <strong className="text-rose-700">{pkg.guardrails.prompt_injections_detected}</strong>
            </div>
            <div className="p-3.5 rounded-xl panel-inset text-[#162544] flex items-center justify-between">
              <span>Seed / Loops</span>
              <strong className="text-[#2C4A8F]">
                {pkg.reproducibility.seed} / L{pkg.reproducibility.investigation_loops}
              </strong>
            </div>
          </div>

          {/* Expandable Evidence Links */}
          <div className="border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={() => setExpandEvidence((v) => !v)}
              className="flex items-center gap-2 text-[13px] font-semibold text-[#2C4A8F] hover:text-[#4489BE] cursor-pointer"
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
                        <span className="font-semibold text-[#162544]">{ev.title}</span>
                      </div>
                      <span className="font-mono text-[#64748B]">{ev.source_ref}</span>
                    </div>
                    <p className="font-mono text-[#334155] leading-relaxed">{ev.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl panel-surface overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-[#E2E8F0] bg-[#FAFBF5]">
            <span className="font-mono text-xs font-semibold text-[#526580]">
              approval_package.json · v{pkg.package_version}
            </span>
            <button
              type="button"
              onClick={copyJson}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white hover:bg-[#F0F0E1] border border-[#CBD8E6] text-xs font-mono text-[#162544] cursor-pointer"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-[#4489BE]" />}
              {copiedJson ? "Copied JSON" : "Copy JSON"}
            </button>
          </div>
          <pre className="p-5 text-xs font-mono text-[#162544] overflow-x-auto max-h-[500px] overflow-y-auto leading-relaxed bg-[#FAFAF4]">
            {JSON.stringify(pkg, null, 2)}
          </pre>
        </div>
      )}

      {/* Mandatory Human Decision Gate */}
      <div className="p-6 rounded-xl panel-surface border-[#4489BE]/40 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#2C4A8F]" />
            <h2 className="text-base font-bold text-[#162544]">Mandatory Human Engineer Decision Gate</h2>
          </div>
          <span className="text-xs font-mono text-[#526580]">
            Recording a decision updates audit governance only — zero automated execution.
          </span>
        </div>

        {feedback && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[13px] text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
          <div>
            <label className="block text-[#475569] font-medium mb-1.5">Reviewer Identity</label>
            <input
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[#162544] font-mono focus:outline-none focus:border-[#4489BE]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[#475569] font-medium mb-1.5">Decision Notes / Guidance</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Verified against staging PR; approved for manual cherry-pick..."
              className="w-full px-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[#162544] placeholder:text-[#64748B] focus:outline-none focus:border-[#4489BE]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("APPROVE")}
            className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-[13px] flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            Approve Package (No Auto-Apply)
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("REQUEST_MORE_INVESTIGATION")}
            className="px-4 py-2.5 rounded-xl bg-[#84D8EB]/30 hover:bg-[#84D8EB]/50 border border-[#4489BE]/40 text-[#162544] font-semibold text-[13px] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RefreshCcw className="w-4 h-4 text-[#2C4A8F]" />
            Request Further Investigation
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision("REJECT")}
            className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 font-semibold text-[13px] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <XCircle className="w-4 h-4" />
            Reject Diagnosis
          </button>
        </div>

        {incident.decisions.length > 0 && (
          <div className="pt-4 border-t border-[#E2E8F0] space-y-2.5">
            <div className="text-xs font-mono font-semibold uppercase text-[#526580]">Decision Audit History</div>
            {incident.decisions.map((d) => (
              <div
                key={d.decision_id}
                className="p-3 rounded-xl panel-inset text-[13px] flex flex-wrap justify-between gap-2"
              >
                <div>
                  <span className="font-mono font-bold text-[#2C4A8F] mr-2">{d.decision}</span>
                  <span className="text-[#162544]">by {d.reviewer}</span>
                  {d.notes && <span className="text-[#475569]"> — "{d.notes}"</span>}
                </div>
                <span className="font-mono text-xs text-emerald-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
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
