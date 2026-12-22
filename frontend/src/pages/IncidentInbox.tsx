import React, { useMemo, useState } from "react";
import { AlertTriangle, Lock, Plus, Search, ShieldAlert } from "lucide-react";
import type { IncidentRecord } from "../types";
import type { OpsPageId } from "../components/SidebarNav";
import { SeverityBadge, StatusBadge } from "../components/EvidenceBadge";

export function IncidentInbox({
  incidents,
  onSelectIncident,
  onOpenIngest,
}: {
  incidents: IncidentRecord[];
  onSelectIncident: (id: string, page: OpsPageId) => void;
  onOpenIngest: () => void;
}) {
  const [search, setSearch] = useState("");
  const [sevFilter, setSevFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return incidents.filter((inc) => {
      if (sevFilter !== "ALL" && inc.severity !== sevFilter) return false;
      if (statusFilter !== "ALL" && inc.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${inc.incident_id} ${inc.title} ${inc.failure_class_name} ${inc.first_affected_component}`.toLowerCase();
      return hay.includes(q);
    });
  }, [incidents, search, sevFilter, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#162544] tracking-tight">Incident Inbox</h1>
          <p className="text-sm text-[#475569] mt-1">
            Correlated signals prioritized by failure domain, severity, and first affected component.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenIngest}
          className="px-4 py-2.5 rounded-xl bg-[#2C4A8F] hover:bg-[#223B75] text-white font-semibold text-[13px] flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" />
          Ingest Signal
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search incident ID, component, or failure class..."
            className="w-full pl-10 pr-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] placeholder:text-[#64748B] focus:outline-none focus:border-[#4489BE]"
          />
        </div>
        <select
          value={sevFilter}
          onChange={(e) => setSevFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] focus:outline-none focus:border-[#4489BE]"
        >
          <option value="ALL">All Severities</option>
          <option value="SEV1">SEV1</option>
          <option value="SEV2">SEV2</option>
          <option value="SEV3">SEV3</option>
          <option value="SEV4">SEV4</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] focus:outline-none focus:border-[#4489BE]"
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="INVESTIGATING">Investigating</option>
        </select>
      </div>

      {/* Streamlined 6-column table with fixed desktop proportions so all controls fit cleanly */}
      <div className="rounded-xl panel-surface overflow-x-auto">
        <table className="w-full min-w-[840px] table-fixed text-left border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#FAFBF5] text-[#526580] font-semibold text-xs uppercase tracking-wide">
              <th className="w-[31%] py-3.5 px-4">Incident</th>
              <th className="w-[9%] py-3.5 px-3">Severity</th>
              <th className="w-[18%] py-3.5 px-3">First Affected</th>
              <th className="w-[10%] py-3.5 px-3">Confidence</th>
              <th className="w-[18%] py-3.5 px-3">Status</th>
              <th className="w-[14%] py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAEFF5]">
            {filtered.map((inc) => (
              <tr key={inc.incident_id} className="hover:bg-[#F7F8F0]/80 transition-colors">
                <td className="py-4 px-4">
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-xs font-bold text-[#2C4A8F] shrink-0">{inc.incident_id}</span>
                    <span className="text-xs text-[#64748B] truncate">· {inc.failure_class_name}</span>
                  </div>
                  <div className="text-sm font-semibold text-[#162544] truncate mt-0.5">{inc.title}</div>
                </td>
                <td className="py-4 px-3 whitespace-nowrap">
                  <SeverityBadge severity={inc.severity} />
                </td>
                <td className="py-4 px-3">
                  <div className="font-mono text-xs font-semibold text-[#162544] truncate">
                    {inc.first_affected_component}
                  </div>
                  <div className="text-xs text-[#64748B] mt-0.5">{inc.correlated_alerts.length} alert(s)</div>
                </td>
                <td className="py-4 px-3 font-mono font-semibold tabular-nums whitespace-nowrap">
                  {inc.rca ? (
                    <span
                      className={
                        inc.rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN"
                          ? "text-amber-700"
                          : "text-emerald-700"
                      }
                    >
                      {Math.round(inc.rca.confidence * 100)}%
                    </span>
                  ) : (
                    <span className="text-[#94A3B8]">—</span>
                  )}
                </td>
                <td className="py-4 px-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={inc.status} />
                    {inc.guardrails.secrets_redacted_count > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1 font-mono text-[11px]"
                        title="Secrets masked"
                      >
                        <Lock className="w-3 h-3" />
                        {inc.guardrails.secrets_redacted_count}
                      </span>
                    )}
                    {inc.guardrails.prompt_injections_detected > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 inline-flex items-center gap-1 font-mono text-[11px]"
                        title="Prompt injection quarantined"
                      >
                        <ShieldAlert className="w-3 h-3" />
                        {inc.guardrails.prompt_injections_detected}
                      </span>
                    )}
                    {inc.rca?.escalation_recommended && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-[#2C4A8F]/10 text-[#2C4A8F] border border-[#2C4A8F]/25 inline-flex items-center gap-1 font-mono text-[11px]"
                        title="Escalation recommended"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        Uncertain
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-4 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "investigation")}
                      className="px-2.5 py-1.5 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-xs font-medium text-[#162544] cursor-pointer transition-colors"
                    >
                      Trace
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "approval")}
                      className="px-2.5 py-1.5 rounded-lg bg-[#2C4A8F] hover:bg-[#223B75] text-xs font-medium text-white cursor-pointer transition-colors"
                    >
                      Gate
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
