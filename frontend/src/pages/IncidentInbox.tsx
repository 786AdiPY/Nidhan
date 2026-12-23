import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Table2,
  X,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import type { OpsPageId } from "../components/SidebarNav";
import { SeverityBadge, StatusBadge } from "../components/EvidenceBadge";
import { IncidentDrawer, IncidentPipelineMini } from "../components/IncidentDrawer";

type SortKey = "id" | "severity" | "confidence" | "alerts";
type ViewMode = "table" | "board";

const SEV_RANK: Record<string, number> = { SEV1: 4, SEV2: 3, SEV3: 2, SEV4: 1 };

const BOARD_LANES: Array<{ key: string; label: string; statuses: string[]; accent: string }> = [
  { key: "active", label: "Investigating", statuses: ["QUEUED", "DETECTING", "INVESTIGATING", "DIAGNOSING", "CHALLENGING", "VERIFYING", "RECOMMENDING"], accent: "border-t-[#4489BE]" },
  { key: "pending", label: "Pending Human Gate", statuses: ["PENDING_APPROVAL", "NEEDS_MORE_INFO"], accent: "border-t-amber-500" },
  { key: "approved", label: "Approved", statuses: ["APPROVED"], accent: "border-t-emerald-600" },
  { key: "closed", label: "Rejected / False Alarm", statuses: ["REJECTED", "FALSE_ALARM"], accent: "border-t-rose-500" },
];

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
  const [quickFilter, setQuickFilter] = useState<"ALL" | "PENDING" | "GUARDRAIL" | "UNCERTAIN">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("severity");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [peekIncident, setPeekIncident] = useState<IncidentRecord | null>(null);

  const counts = useMemo(() => {
    const bySev: Record<string, number> = { ALL: incidents.length, SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 };
    let pending = 0;
    let guardrail = 0;
    let uncertain = 0;
    for (const inc of incidents) {
      bySev[inc.severity] = (bySev[inc.severity] ?? 0) + 1;
      if (inc.status === "PENDING_APPROVAL") pending += 1;
      if (inc.guardrails.secrets_redacted_count > 0 || inc.guardrails.prompt_injections_detected > 0) guardrail += 1;
      if (inc.rca?.escalation_recommended || inc.rca?.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN") uncertain += 1;
    }
    return { bySev, pending, guardrail, uncertain };
  }, [incidents]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const list = incidents.filter((inc) => {
      if (sevFilter !== "ALL" && inc.severity !== sevFilter) return false;
      if (quickFilter === "PENDING" && inc.status !== "PENDING_APPROVAL") return false;
      if (
        quickFilter === "GUARDRAIL" &&
        inc.guardrails.secrets_redacted_count === 0 &&
        inc.guardrails.prompt_injections_detected === 0
      )
        return false;
      if (
        quickFilter === "UNCERTAIN" &&
        !inc.rca?.escalation_recommended &&
        inc.rca?.uncertainty_level !== "LOW_CONFIDENCE_UNCERTAIN"
      )
        return false;
      if (!q) return true;
      const hay = `${inc.incident_id} ${inc.title} ${inc.failure_class_name} ${inc.first_affected_component}`.toLowerCase();
      return hay.includes(q);
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "severity") return ((SEV_RANK[a.severity] ?? 0) - (SEV_RANK[b.severity] ?? 0)) * mult;
      if (sortKey === "confidence") return ((a.rca?.confidence ?? -1) - (b.rca?.confidence ?? -1)) * mult;
      if (sortKey === "alerts") return (a.correlated_alerts.length - b.correlated_alerts.length) * mult;
      return a.incident_id.localeCompare(b.incident_id) * mult;
    });
  }, [incidents, search, sevFilter, quickFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "id" ? "asc" : "desc");
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 opacity-45" />;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-[#2C4A8F]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#2C4A8F]" />
    );
  };

  const hasFilters = search.trim() !== "" || sevFilter !== "ALL" || quickFilter !== "ALL";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#162544] tracking-tight">Incident Inbox</h1>
          <p className="text-sm text-[#475569] mt-1">
            Click any row to quick-peek evidence & root cause, or switch to board view for gate triage.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {/* View Mode Toggle */}
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-[#D5E0EB]">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === "table"
                  ? "bg-[#F0F0E1] text-[#2C4A8F] border border-[#CBD8E6]"
                  : "text-[#526580] hover:text-[#162544] border border-transparent"
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === "board"
                  ? "bg-[#F0F0E1] text-[#2C4A8F] border border-[#CBD8E6]"
                  : "text-[#526580] hover:text-[#162544] border border-transparent"
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              Board
            </button>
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
      </div>

      {/* Interactive Filter Surface */}
      <div className="p-4 rounded-xl panel-surface space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search incident ID, component, or failure class..."
              className="w-full pl-10 pr-8 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] placeholder:text-[#64748B] focus:outline-none focus:border-[#4489BE]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-2.5 text-[#64748B] hover:text-[#162544] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "ALL", label: "All", count: incidents.length },
                { id: "PENDING", label: "Pending Gate", count: counts.pending },
                { id: "GUARDRAIL", label: "Guardrails", count: counts.guardrail },
                { id: "UNCERTAIN", label: "Uncertain", count: counts.uncertain },
              ] as const
            ).map((chip) => {
              const active = quickFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setQuickFilter(chip.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition-all ${
                    active
                      ? "bg-[#2C4A8F] text-white border-[#2C4A8F]"
                      : "bg-[#F7F8F0] text-[#334155] border-[#DCE5EE] hover:border-[#4489BE]"
                  }`}
                >
                  {chip.label}
                  <span
                    className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
                      active ? "bg-white/20 text-white" : "bg-white text-[#526580]"
                    }`}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAEFF5]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mr-1">Severity</span>
            {(["ALL", "SEV1", "SEV2", "SEV3", "SEV4"] as const).map((sev) => {
              const active = sevFilter === sev;
              return (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSevFilter(sev)}
                  className={`px-2.5 py-1 rounded-md font-mono text-xs font-semibold border cursor-pointer transition-colors ${
                    active
                      ? "bg-[#84D8EB]/35 text-[#162544] border-[#4489BE]"
                      : "bg-white text-[#526580] border-[#DCE5EE] hover:border-[#4489BE]"
                  }`}
                >
                  {sev} <span className="font-normal opacity-75">({counts.bySev[sev] ?? 0})</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 text-xs text-[#64748B]">
            <span className="font-mono tabular-nums">
              Showing <strong className="text-[#162544]">{filtered.length}</strong> of {incidents.length}
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setSevFilter("ALL");
                  setQuickFilter("ALL");
                }}
                className="text-[#2C4A8F] hover:text-[#4489BE] font-semibold cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table View */}
      {viewMode === "table" && (
        <div className="rounded-xl panel-surface overflow-x-auto">
          <table className="w-full min-w-[880px] table-fixed text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBF5] text-[#526580] font-semibold text-xs uppercase tracking-wide">
                <th className="w-[30%] py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort("id")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#162544]"
                  >
                    Incident {renderSortIcon("id")}
                  </button>
                </th>
                <th className="w-[10%] py-3.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("severity")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#162544]"
                  >
                    Severity {renderSortIcon("severity")}
                  </button>
                </th>
                <th className="w-[16%] py-3.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("alerts")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#162544]"
                  >
                    First Affected {renderSortIcon("alerts")}
                  </button>
                </th>
                <th className="w-[11%] py-3.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("confidence")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#162544]"
                  >
                    Confidence {renderSortIcon("confidence")}
                  </button>
                </th>
                <th className="w-[19%] py-3.5 px-3">Pipeline & Status</th>
                <th className="w-[14%] py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFF5]">
              {filtered.map((inc) => {
                const conf = inc.rca ? Math.round(inc.rca.confidence * 100) : null;
                return (
                  <tr
                    key={inc.incident_id}
                    onClick={() => setPeekIncident(inc)}
                    className="hover:bg-[#F7F8F0] transition-colors cursor-pointer group"
                  >
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-2 truncate">
                        <span className="font-mono text-xs font-bold text-[#2C4A8F] group-hover:underline shrink-0">
                          {inc.incident_id}
                        </span>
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
                      {conf !== null ? (
                        <div className="space-y-1">
                          <span
                            className={
                              inc.rca?.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN"
                                ? "text-amber-700"
                                : "text-emerald-700"
                            }
                          >
                            {conf}%
                          </span>
                          <div className="w-16 h-1.5 rounded-full bg-[#DCE5EE] overflow-hidden">
                            <div
                              className={`h-full ${
                                inc.rca?.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN"
                                  ? "bg-amber-500"
                                  : "bg-emerald-600"
                              }`}
                              style={{ width: `${conf}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#94A3B8]">—</span>
                      )}
                    </td>
                    <td className="py-4 px-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={inc.status} />
                          {inc.guardrails.secrets_redacted_count > 0 && (
                            <span
                              className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1 font-mono text-[10px]"
                              title="Secrets masked"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              {inc.guardrails.secrets_redacted_count}
                            </span>
                          )}
                          {inc.guardrails.prompt_injections_detected > 0 && (
                            <span
                              className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 inline-flex items-center gap-1 font-mono text-[10px]"
                              title="Prompt injection quarantined"
                            >
                              <ShieldAlert className="w-2.5 h-2.5" />
                              {inc.guardrails.prompt_injections_detected}
                            </span>
                          )}
                          {inc.rca?.escalation_recommended && (
                            <span
                              className="px-1.5 py-0.5 rounded bg-[#2C4A8F]/10 text-[#2C4A8F] border border-[#2C4A8F]/25 inline-flex items-center gap-1 font-mono text-[10px]"
                              title="Escalation recommended"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </div>
                        <IncidentPipelineMini status={inc.status} />
                      </div>
                    </td>
                    <td
                      className="py-4 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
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
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-[#64748B]">
                    No incidents match your current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Board / Kanban View */}
      {viewMode === "board" && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {BOARD_LANES.map((lane) => {
            const items = filtered.filter((inc) => lane.statuses.includes(inc.status));
            return (
              <div
                key={lane.key}
                className={`rounded-xl panel-surface border-t-4 ${lane.accent} overflow-hidden`}
              >
                <div className="px-4 py-3 border-b border-[#EAEFF5] bg-[#FAFBF5] flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#162544]">{lane.label}</span>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-[#DCE5EE] font-mono text-[11px] font-bold text-[#2C4A8F]">
                    {items.length}
                  </span>
                </div>
                <div className="p-3 space-y-2.5 min-h-[120px]">
                  {items.map((inc) => {
                    const conf = inc.rca ? Math.round(inc.rca.confidence * 100) : null;
                    return (
                      <div
                        key={inc.incident_id}
                        onClick={() => setPeekIncident(inc)}
                        className="p-3.5 rounded-xl bg-[#F7F8F0] hover:bg-white border border-[#DCE5EE] hover:border-[#4489BE] transition-all cursor-pointer space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#2C4A8F]">{inc.incident_id}</span>
                          <SeverityBadge severity={inc.severity} />
                        </div>
                        <div className="text-[13px] font-semibold text-[#162544] leading-snug line-clamp-2">
                          {inc.title}
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-[#526580] pt-1 border-t border-[#E2E8F0]">
                          <span className="truncate pr-2">{inc.first_affected_component}</span>
                          {conf !== null && (
                            <span className={conf >= 55 ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"}>
                              {conf}%
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {items.length === 0 && (
                    <div className="py-6 text-center text-xs text-[#64748B]">No incidents</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Slide-over Quick-Peek Drawer */}
      <IncidentDrawer
        incident={peekIncident}
        onClose={() => setPeekIncident(null)}
        onNavigate={onSelectIncident}
      />
    </div>
  );
}
