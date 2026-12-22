import React, { useState } from "react";
import { AlertTriangle, FileText, Lock, ShieldAlert, X } from "lucide-react";
import type { EvidenceItem, IncidentStatus, Severity } from "../types";

export function SeverityBadge({ severity }: { severity: Severity | string }) {
  const styles: Record<string, string> = {
    SEV1: "bg-rose-50 text-rose-800 border-rose-200",
    SEV2: "bg-amber-50 text-amber-800 border-amber-200",
    SEV3: "bg-[#84D8EB]/30 text-[#1E3A6E] border-[#4489BE]/40",
    SEV4: "bg-[#F0F0E1] text-[#334155] border-[#CBD5E1]",
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold border ${styles[severity] ?? styles.SEV3}`}
    >
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: IncidentStatus | string }) {
  const styles: Record<string, string> = {
    PENDING_APPROVAL: "bg-amber-50 text-amber-800 border-amber-200",
    APPROVED: "bg-emerald-50 text-emerald-800 border-emerald-200",
    REJECTED: "bg-rose-50 text-rose-800 border-rose-200",
    NEEDS_MORE_INFO: "bg-[#2C4A8F]/10 text-[#2C4A8F] border-[#2C4A8F]/25",
    INVESTIGATING: "bg-[#84D8EB]/35 text-[#162544] border-[#4489BE]/40",
    DETECTING: "bg-[#84D8EB]/35 text-[#162544] border-[#4489BE]/40",
    CHALLENGING: "bg-[#2C4A8F]/10 text-[#2C4A8F] border-[#2C4A8F]/25",
    VERIFYING: "bg-[#84D8EB]/30 text-[#1E3A6E] border-[#4489BE]/35",
    DIAGNOSING: "bg-[#4489BE]/15 text-[#2C4A8F] border-[#4489BE]/35",
    RECOMMENDING: "bg-emerald-50 text-emerald-800 border-emerald-200",
    FALSE_ALARM: "bg-[#F0F0E1] text-[#475569] border-[#CBD5E1]",
    QUEUED: "bg-[#F0F0E1] text-[#475569] border-[#CBD5E1]",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${styles[status] ?? "bg-[#F7F8F0] text-[#334155] border-[#CBD5E1]"}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {status.replaceAll("_", " ")}
    </span>
  );
}

export function EvidencePill({
  evidenceId,
  evidenceMap,
}: {
  evidenceId: string;
  evidenceMap: Record<string, EvidenceItem>;
}) {
  const [open, setOpen] = useState(false);
  const item = evidenceMap[evidenceId];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-mono font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          item?.prompt_injection_detected
            ? "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100"
            : "bg-[#84D8EB]/25 text-[#2C4A8F] border-[#4489BE]/35 hover:bg-[#84D8EB]/45"
        }`}
        title={item ? `${item.title} (${item.source_ref})` : evidenceId}
      >
        <FileText className="w-3 h-3" />
        {evidenceId}
        {item?.prompt_injection_detected && <ShieldAlert className="w-3 h-3 text-rose-600" />}
      </button>

      {open && item && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#162544]/40 backdrop-blur-xs p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-white border border-[#D5E0EB] rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#F7F8F0]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="px-2.5 py-0.5 rounded-md bg-[#2C4A8F] text-white font-mono text-xs font-semibold shrink-0">
                  {item.evidence_id}
                </span>
                <span className="text-sm font-semibold text-[#162544] truncate">{item.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[#475569] hover:text-[#162544] p-1.5 rounded-lg hover:bg-[#EAEAD8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F7F8F0] p-4 rounded-xl border border-[#DCE5EE] font-mono text-xs">
                <div>
                  <span className="text-[#526580]">Source Type: </span>
                  <span className="text-[#162544] font-medium">{item.source_type}</span>
                </div>
                <div>
                  <span className="text-[#526580]">Component: </span>
                  <span className="text-[#2C4A8F] font-semibold">{item.component}</span>
                </div>
                <div>
                  <span className="text-[#526580]">Source Ref: </span>
                  <span className="text-[#162544]">{item.source_ref}</span>
                </div>
                <div>
                  <span className="text-[#526580]">Timestamp: </span>
                  <span className="text-[#162544]">{item.timestamp}</span>
                </div>
                <div>
                  <span className="text-[#526580]">SHA-256 Prefix: </span>
                  <span className="text-[#334155]">{item.sha256_prefix}</span>
                </div>
                <div>
                  <span className="text-[#526580]">Relevance: </span>
                  <span className="text-emerald-700 font-semibold">{Math.round(item.relevance_score * 100)}%</span>
                </div>
              </div>

              {item.redacted_count > 0 && (
                <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  <Lock className="w-4 h-4 shrink-0 text-amber-700" />
                  <span>
                    Masked <strong>{item.redacted_count}</strong> sensitive secret/PII token(s):{" "}
                    <span className="font-mono">{item.redacted_types.join(", ")}</span>
                  </span>
                </div>
              )}

              {item.prompt_injection_detected && (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-700 mt-0.5" />
                  <div>
                    <div className="font-semibold">Prompt Injection Quarantined (Untrusted Data)</div>
                    <div className="text-rose-800 mt-0.5 font-mono">{item.injection_notes.join(" | ")}</div>
                  </div>
                </div>
              )}

              <div>
                <div className="text-[#526580] uppercase tracking-wider text-xs font-semibold mb-1.5">
                  Sanitized Evidence Payload
                </div>
                <pre className="p-4 rounded-xl bg-[#FAFAF4] border border-[#DCE5EE] text-[#162544] font-mono text-xs whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                  {item.content}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
