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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Incident Inbox</h1>
          <p className="text-xs text-slate-400">
            Correlated abnormal signals classified by failure domain, severity, and first affected component.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenIngest}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-semibold text-xs flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Ingest Signal / Bundle
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search incident ID, component, failure class..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#070B13] border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-cyan-400/50"
          />
        </div>
        <select
          value={sevFilter}
          onChange={(e) => setSevFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[#070B13] border border-white/10 text-xs text-slate-200"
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
          className="px-3 py-1.5 rounded-lg bg-[#070B13] border border-white/10 text-xs text-slate-200"
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="INVESTIGATING">Investigating</option>
        </select>
      </div>

      <div className="rounded-xl panel-surface overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-white/[0.07] bg-[#080C16] text-slate-400 font-mono text-[11px]">
              <th className="py-3 px-4">Incident</th>
              <th className="py-3 px-4">Severity</th>
              <th className="py-3 px-4">Failure Class</th>
              <th className="py-3 px-4">First Affected</th>
              <th className="py-3 px-4">Alerts</th>
              <th className="py-3 px-4">Confidence</th>
              <th className="py-3 px-4">Guardrails</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {filtered.map((inc) => (
              <tr key={inc.incident_id} className="hover:bg-white/[0.025] transition-colors">
                <td className="py-3.5 px-4 max-w-xs">
                  <div className="font-mono text-cyan-300 font-semibold">{inc.incident_id}</div>
                  <div className="text-slate-100 font-medium truncate mt-0.5">{inc.title}</div>
                </td>
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <SeverityBadge severity={inc.severity} />
                </td>
                <td className="py-3.5 px-4 text-slate-300">{inc.failure_class_name}</td>
                <td className="py-3.5 px-4 font-mono text-slate-200">{inc.first_affected_component}</td>
                <td className="py-3.5 px-4 font-mono text-slate-300 tabular-nums">{inc.correlated_alerts.length}</td>
                <td className="py-3.5 px-4 font-mono tabular-nums">
                  {inc.rca ? (
                    <span
                      className={
                        inc.rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN"
                          ? "text-amber-300"
                          : "text-emerald-300"
                      }
                    >
                      {Math.round(inc.rca.confidence * 100)}%
                    </span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                <td className="py-3.5 px-4">
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    {inc.guardrails.secrets_redacted_count > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" />
                        {inc.guardrails.secrets_redacted_count}
                      </span>
                    )}
                    {inc.guardrails.prompt_injections_detected > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                        <ShieldAlert className="w-2.5 h-2.5" />
                        {inc.guardrails.prompt_injections_detected}
                      </span>
                    )}
                    {inc.rca?.escalation_recommended && (
                      <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 flex items-center gap-1">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        Uncertain
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <StatusBadge status={inc.status} />
                </td>
                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "investigation")}
                      className="px-2.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                    >
                      Trace
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "rca")}
                      className="px-2.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                    >
                      RCA
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "approval")}
                      className="px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 cursor-pointer"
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
