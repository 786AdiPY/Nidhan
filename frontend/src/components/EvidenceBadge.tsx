import React, { useState } from "react";
import { AlertTriangle, FileText, Lock, ShieldAlert, X } from "lucide-react";
import type { EvidenceItem, IncidentStatus, Severity } from "../types";

const SEVERITY_DOT: Record<string, string> = {
  SEV1: "bg-rose-500",
  SEV2: "bg-amber-500",
  SEV3: "bg-accent",
  SEV4: "bg-mute-3",
};

/** Severity: neutral outlined tag; the dot is the only colour. */
export function SeverityBadge({ severity }: { severity: Severity | string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-line-strong px-2 py-0.5 font-mono text-xs font-semibold text-ink-2">
      <span className={`size-1.5 rounded-full ${SEVERITY_DOT[severity] ?? "bg-accent"}`} />
      {severity}
    </span>
  );
}

const STATUS_DOT: Record<string, string> = {
  PENDING_APPROVAL: "bg-amber-500",
  APPROVED: "bg-emerald-500",
  REJECTED: "bg-rose-500",
  NEEDS_MORE_INFO: "bg-accent",
  INVESTIGATING: "bg-accent",
  DETECTING: "bg-accent",
  CHALLENGING: "bg-accent",
  VERIFYING: "bg-accent",
  DIAGNOSING: "bg-accent",
  RECOMMENDING: "bg-accent",
  FALSE_ALARM: "bg-mute-3",
  QUEUED: "bg-mute-3",
};

/** Status: neutral outlined pill; the dot carries state. */
export function StatusBadge({ status }: { status: IncidentStatus | string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-0.5 text-xs font-medium text-ink-2">
      <span className={`size-1.5 rounded-full ${STATUS_DOT[status] ?? "bg-mute-3"}`} />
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
            ? "bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/15"
            : "bg-accent/10 text-accent-soft border-accent/35 hover:bg-accent/20"
        }`}
        title={item ? `${item.title} (${item.source_ref})` : evidenceId}
      >
        <FileText className="w-3 h-3" />
        {evidenceId}
        {item?.prompt_injection_detected && <ShieldAlert className="w-3 h-3 text-rose-400" />}
      </button>

      {open && item && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-surface border border-line rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-inset">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="px-2.5 py-0.5 rounded-md bg-ink text-canvas font-mono text-xs font-semibold shrink-0">
                  {item.evidence_id}
                </span>
                <span className="text-sm font-semibold text-ink truncate">{item.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-mute hover:text-ink p-1.5 rounded-lg hover:bg-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-inset p-4 rounded-xl border border-line font-mono text-xs">
                <div>
                  <span className="text-mute-2">Source Type: </span>
                  <span className="text-ink font-medium">{item.source_type}</span>
                </div>
                <div>
                  <span className="text-mute-2">Component: </span>
                  <span className="text-accent-soft font-semibold">{item.component}</span>
                </div>
                <div>
                  <span className="text-mute-2">Source Ref: </span>
                  <span className="text-ink">{item.source_ref}</span>
                </div>
                <div>
                  <span className="text-mute-2">Timestamp: </span>
                  <span className="text-ink">{item.timestamp}</span>
                </div>
                <div>
                  <span className="text-mute-2">SHA-256 Prefix: </span>
                  <span className="text-ink-2">{item.sha256_prefix}</span>
                </div>
                <div>
                  <span className="text-mute-2">Relevance: </span>
                  <span className="text-emerald-400 font-semibold">{Math.round(item.relevance_score * 100)}%</span>
                </div>
              </div>

              {item.redacted_count > 0 && (
                <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                  <Lock className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    Masked <strong>{item.redacted_count}</strong> sensitive secret/PII token(s):{" "}
                    <span className="font-mono">{item.redacted_types.join(", ")}</span>
                  </span>
                </div>
              )}

              {item.prompt_injection_detected && (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div>
                    <div className="font-semibold">Prompt Injection Quarantined (Untrusted Data)</div>
                    <div className="text-rose-400 mt-0.5 font-mono">{item.injection_notes.join(" | ")}</div>
                  </div>
                </div>
              )}

              <div>
                <div className="text-mute-2 uppercase tracking-wider text-xs font-semibold mb-1.5">
                  Sanitized Evidence Payload
                </div>
                <pre className="p-4 rounded-xl bg-surface-1 border border-line text-ink font-mono text-xs whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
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
