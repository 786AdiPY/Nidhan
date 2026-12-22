import React, { useState } from "react";
import { AlertTriangle, FileText, Lock, ShieldAlert, X } from "lucide-react";
import type { EvidenceItem, IncidentStatus, Severity } from "../types";

export function SeverityBadge({ severity }: { severity: Severity | string }) {
  const styles: Record<string, string> = {
    SEV1: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    SEV2: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    SEV3: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
    SEV4: "bg-slate-500/15 text-slate-300 border-slate-500/40",
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${styles[severity] ?? styles.SEV3}`}
    >
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: IncidentStatus | string }) {
  const styles: Record<string, string> = {
    PENDING_APPROVAL: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    APPROVED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    REJECTED: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    NEEDS_MORE_INFO: "bg-violet-500/15 text-violet-300 border-violet-500/40",
    INVESTIGATING: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
    DETECTING: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
    CHALLENGING: "bg-violet-500/15 text-violet-300 border-violet-500/40",
    VERIFYING: "bg-sky-500/15 text-sky-300 border-sky-500/40",
    DIAGNOSING: "bg-indigo-500/15 text-indigo-300 border-indigo-500/40",
    RECOMMENDING: "bg-teal-500/15 text-teal-300 border-teal-500/40",
    FALSE_ALARM: "bg-slate-500/15 text-slate-300 border-slate-500/40",
    QUEUED: "bg-slate-600/20 text-slate-300 border-slate-600/40",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium border ${styles[status] ?? "bg-slate-700/30 text-slate-300 border-slate-600"}`}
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
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          item?.prompt_injection_detected
            ? "bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25"
            : "bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20"
        }`}
        title={item ? `${item.title} (${item.source_ref})` : evidenceId}
      >
        <FileText className="w-3 h-3" />
        {evidenceId}
        {item?.prompt_injection_detected && <ShieldAlert className="w-3 h-3 text-rose-400" />}
      </button>

      {open && item && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-[#0F1623] border border-slate-700/80 rounded-xl max-w-2xl w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#0B111D]">
              <div className="flex items-center gap-2.5">
                <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono text-xs font-semibold">
                  {item.evidence_id}
                </span>
                <span className="text-sm font-semibold text-slate-100">{item.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-slate-400 hover:text-slate-200 p-1 rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-[#090D16] p-3 rounded-lg border border-slate-800/80 font-mono">
                <div>
                  <span className="text-slate-500">Source Type:</span>{" "}
                  <span className="text-slate-200">{item.source_type}</span>
                </div>
                <div>
                  <span className="text-slate-500">Component:</span>{" "}
                  <span className="text-cyan-300">{item.component}</span>
                </div>
                <div>
                  <span className="text-slate-500">Source Ref:</span>{" "}
                  <span className="text-slate-200">{item.source_ref}</span>
                </div>
                <div>
                  <span className="text-slate-500">Timestamp:</span>{" "}
                  <span className="text-slate-200">{item.timestamp}</span>
                </div>
                <div>
                  <span className="text-slate-500">SHA-256 Prefix:</span>{" "}
                  <span className="text-slate-300">{item.sha256_prefix}</span>
                </div>
                <div>
                  <span className="text-slate-500">Relevance:</span>{" "}
                  <span className="text-emerald-300">{Math.round(item.relevance_score * 100)}%</span>
                </div>
              </div>

              {item.redacted_count > 0 && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200">
                  <Lock className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    Masked <strong>{item.redacted_count}</strong> sensitive secret/PII token(s):{" "}
                    <span className="font-mono">{item.redacted_types.join(", ")}</span>
                  </span>
                </div>
              )}

              {item.prompt_injection_detected && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div>
                    <div className="font-semibold">Prompt Injection Quarantined (Untrusted Data)</div>
                    <div className="text-rose-300/90 mt-0.5 font-mono">{item.injection_notes.join(" | ")}</div>
                  </div>
                </div>
              )}

              <div>
                <div className="text-slate-400 uppercase tracking-wider text-[10px] font-semibold mb-1.5">
                  Sanitized Evidence Payload
                </div>
                <pre className="p-3.5 rounded-lg bg-[#070B12] border border-slate-800 text-slate-200 font-mono text-xs whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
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
