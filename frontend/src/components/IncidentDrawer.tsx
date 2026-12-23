import React, { useEffect, useRef } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Clock,
  Lock,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import type { OpsPageId } from "./SidebarNav";
import { SeverityBadge, StatusBadge } from "./EvidenceBadge";
import { useFocusReturn, usePresence, useRetained } from "../hooks/motion";

const STAGE_STEPS = [
  { key: "detect", label: "Detect" },
  { key: "investigate", label: "Investigate" },
  { key: "challenge", label: "Challenge" },
  { key: "verify", label: "Verify" },
  { key: "gate", label: "Gate" },
];

export function getStageIndex(status: string): number {
  switch (status) {
    case "QUEUED":
    case "DETECTING":
      return 0;
    case "INVESTIGATING":
    case "DIAGNOSING":
      return 1;
    case "CHALLENGING":
      return 2;
    case "VERIFYING":
    case "RECOMMENDING":
      return 3;
    case "PENDING_APPROVAL":
    case "APPROVED":
    case "REJECTED":
    case "NEEDS_MORE_INFO":
    case "FALSE_ALARM":
      return 4;
    default:
      return 1;
  }
}

export function IncidentPipelineMini({ status }: { status: string }) {
  const idx = getStageIndex(status);
  const resolved = status === "APPROVED" || status === "FALSE_ALARM";
  const rejected = status === "REJECTED";

  return (
    <div className="flex items-center gap-1" title={`Pipeline stage: ${STAGE_STEPS[idx]?.label ?? status}`}>
      {STAGE_STEPS.map((step, i) => {
        const done = i < idx || (i === idx && resolved);
        const current = i === idx && !resolved;
        return (
          <div key={step.key} className="flex items-center gap-1">
            <span
              className={`h-1.5 rounded-full transition-all ${
                done
                  ? "w-4 bg-emerald-600"
                  : current
                  ? rejected
                    ? "w-5 bg-rose-500"
                    : status === "PENDING_APPROVAL"
                    ? "w-5 bg-amber-500"
                    : "w-5 bg-[#4489BE]"
                  : "w-3 bg-[#DCE5EE]"
              }`}
            />
          </div>
        );
      })}
    </div>
  );
}

export function IncidentDrawer({
  incident: incidentProp,
  onClose,
  onNavigate,
}: {
  incident: IncidentRecord | null;
  onClose: () => void;
  onNavigate: (id: string, page: OpsPageId) => void;
}) {
  const open = incidentProp !== null;
  // Keep rendering the last incident while the exit animation plays.
  const incident = useRetained(incidentProp);
  const { mounted, state } = usePresence(open, 200);
  const closeRef = useRef<HTMLButtonElement>(null);
  useFocusReturn(open, closeRef);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted || !incident) return null;

  const conf = incident.rca ? Math.round(incident.rca.confidence * 100) : null;
  const stageIdx = getStageIndex(incident.status);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Incident quick view"
      data-state={state}
    >
      <div
        className="overlay-backdrop fixed inset-0 bg-[#162544]/30 backdrop-blur-[2px]"
        data-state={state}
        onClick={onClose}
      />
      <aside
        className="drawer-panel relative z-10 w-full max-w-lg bg-white border-l border-[#D5E0EB] shadow-2xl flex flex-col h-full"
        data-state={state}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#FAFBF5] flex items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-[#2C4A8F]">{incident.incident_id}</span>
              <SeverityBadge severity={incident.severity} />
              <StatusBadge status={incident.status} />
            </div>
            <h2 className="text-base font-bold text-[#162544] leading-snug">{incident.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#526580] hover:text-[#162544] hover:bg-[#EAEAD8] cursor-pointer transition-colors shrink-0"
            aria-label="Close quick view"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Pipeline Stage Stepper */}
          <div className="p-4 rounded-xl bg-[#F7F8F0] border border-[#DCE5EE] space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[#526580] uppercase tracking-wider">
              <span>Agent Pipeline</span>
              <span className="font-mono text-[#2C4A8F]">{STAGE_STEPS[stageIdx]?.label}</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {STAGE_STEPS.map((step, i) => {
                const done = i < stageIdx || (i === stageIdx && incident.status === "APPROVED");
                const active = i === stageIdx && incident.status !== "APPROVED";
                return (
                  <div key={step.key} className="space-y-1.5">
                    <div
                      className={`h-1.5 rounded-full ${
                        done
                          ? "bg-emerald-600"
                          : active
                          ? incident.status === "PENDING_APPROVAL"
                            ? "bg-amber-500"
                            : incident.status === "REJECTED"
                            ? "bg-rose-500"
                            : "bg-[#4489BE]"
                          : "bg-[#DCE5EE]"
                      }`}
                    />
                    <div
                      className={`text-[10px] font-medium truncate ${
                        active ? "text-[#162544] font-semibold" : done ? "text-emerald-700" : "text-[#64748B]"
                      }`}
                    >
                      {step.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Key Metadata Grid */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-white border border-[#DCE5EE]">
              <div className="text-[#64748B] font-medium mb-1">Failure Class</div>
              <div className="font-semibold text-[#162544]">{incident.failure_class_name}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-white border border-[#DCE5EE]">
              <div className="text-[#64748B] font-medium mb-1">First Affected</div>
              <div className="font-mono font-semibold text-[#2C4A8F] truncate">{incident.first_affected_component}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-white border border-[#DCE5EE]">
              <div className="text-[#64748B] font-medium mb-1">Evidence Items</div>
              <div className="font-mono font-bold text-[#162544] text-sm">
                {incident.evidence_ledger.length} <span className="font-normal text-xs text-[#64748B]">EV links</span>
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-white border border-[#DCE5EE]">
              <div className="text-[#64748B] font-medium mb-1">RCA Confidence</div>
              {conf !== null ? (
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono font-bold text-sm ${
                      incident.rca?.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN"
                        ? "text-amber-700"
                        : "text-emerald-700"
                    }`}
                  >
                    {conf}%
                  </span>
                  <div className="flex-1 h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                    <div
                      className={`h-full ${
                        incident.rca?.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN"
                          ? "bg-amber-500"
                          : "bg-emerald-600"
                      }`}
                      style={{ width: `${conf}%` }}
                    />
                  </div>
                </div>
              ) : (
                <span className="font-mono text-[#94A3B8]">Pending</span>
              )}
            </div>
          </div>

          {/* Root Cause Summary */}
          {incident.rca && (
            <div className="p-4 rounded-xl bg-white border border-[#D5E0EB] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#526580]">
                  Root Cause Summary
                </span>
                {incident.rca.escalation_recommended && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                    <AlertTriangle className="w-3 h-3" />
                    Escalation advised
                  </span>
                )}
              </div>
              <p className="text-[13px] text-[#162544] leading-relaxed">{incident.rca.root_cause_description || incident.rca.summary_one_liner}</p>
            </div>
          )}

          {/* Guardrail Telemetry */}
          <div className="p-4 rounded-xl bg-[#F7F8F0] border border-[#DCE5EE] flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex items-center gap-1.5 text-[#2C4A8F] font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>{incident.guardrails.secrets_redacted_count} secrets masked</span>
            </div>
            <span className="text-[#CBD8E6]">|</span>
            <div
              className={`inline-flex items-center gap-1.5 font-semibold ${
                incident.guardrails.prompt_injections_detected > 0 ? "text-rose-700" : "text-[#526580]"
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{incident.guardrails.prompt_injections_detected} injections blocked</span>
            </div>
          </div>

          {/* Correlated Alerts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#526580]">
                Correlated Alerts ({incident.correlated_alerts.length})
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#64748B]">
                <Clock className="w-3 h-3" />
                {incident.created_at.slice(0, 19).replace("T", " ")}Z
              </span>
            </div>
            <div className="space-y-2">
              {incident.correlated_alerts.slice(0, 5).map((alert, idx) => {
                const aId = String(alert.alert_id ?? alert.id ?? idx);
                const aComp = String(alert.component ?? alert.source ?? "unknown-component");
                const aTs = typeof alert.timestamp === "string" ? alert.timestamp.slice(11, 19) + "Z" : "";
                const aMsg = String(alert.message ?? alert.summary ?? alert.title ?? "Correlated alert signal");
                return (
                  <div
                    key={aId}
                    className="px-3.5 py-2.5 rounded-lg bg-[#FAFBF5] border border-[#E2E8F0] text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between font-mono text-[#2C4A8F] font-semibold">
                      <span>{aComp}</span>
                      <span className="text-[#64748B] font-normal">{aTs}</span>
                    </div>
                    <div className="text-[#334155] leading-snug">{aMsg}</div>
                  </div>
                );
              })}
              {incident.correlated_alerts.length > 5 && (
                <div className="text-xs text-[#64748B] font-mono px-1">
                  + {incident.correlated_alerts.length - 5} more alert(s) in full trace
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-[#E2E8F0] bg-[#FAFBF5] grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate(incident.incident_id, "investigation");
            }}
            className="px-3 py-2.5 rounded-lg bg-white hover:bg-[#F0F0E1] border border-[#CBD8E6] text-xs font-semibold text-[#162544] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Activity className="w-3.5 h-3.5 text-[#4489BE]" />
            Trace
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate(incident.incident_id, "remediation");
            }}
            className="px-3 py-2.5 rounded-lg bg-white hover:bg-[#F0F0E1] border border-[#CBD8E6] text-xs font-semibold text-[#162544] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Wrench className="w-3.5 h-3.5 text-[#2C4A8F]" />
            Fix Diff
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate(incident.incident_id, "approval");
            }}
            className="px-3 py-2.5 rounded-lg bg-[#2C4A8F] hover:bg-[#223B75] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Gate
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </aside>
    </div>
  );
}
