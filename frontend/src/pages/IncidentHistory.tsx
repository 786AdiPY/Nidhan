import React, { useMemo, useState } from "react";
import { Archive, CheckCircle2, Search } from "lucide-react";
import type { HistoricalIncident } from "../types";
import { SeverityBadge } from "../components/EvidenceBadge";

export function IncidentHistory({ history }: { history: HistoricalIncident[] }) {
  const [query, setQuery] = useState("");
  const [fcFilter, setFcFilter] = useState("ALL");

  const classes = useMemo(() => {
    const map = new Map<string, string>();
    history.forEach((h) => map.set(h.failure_class_id, h.failure_class_name));
    return Array.from(map.entries());
  }, [history]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return history.filter((h) => {
      if (fcFilter !== "ALL" && h.failure_class_id !== fcFilter) return false;
      if (!q) return true;
      const hay = `${h.incident_id} ${h.title} ${h.root_cause_summary} ${h.remediation_summary} ${h.first_affected_component}`.toLowerCase();
      return hay.includes(q);
    });
  }, [history, query, fcFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#162544] tracking-tight flex items-center gap-2.5">
          <Archive className="w-5 h-5 text-[#2C4A8F]" />
          Incident History
        </h1>
        <p className="text-sm text-[#475569] mt-1">
          Searchable historical incidents, root-cause diagnoses, approved remediations, and outcomes.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 p-4 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prior diagnoses, components, or fixes..."
            className="w-full pl-10 pr-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] placeholder:text-[#64748B] focus:outline-none focus:border-[#4489BE]"
          />
        </div>
        <select
          value={fcFilter}
          onChange={(e) => setFcFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] focus:outline-none focus:border-[#4489BE]"
        >
          <option value="ALL">All Failure Classes</option>
          {classes.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-4">
        {filtered.map((item) => (
          <div key={item.incident_id} className="p-6 rounded-xl panel-surface space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs font-bold text-[#2C4A8F]">{item.incident_id}</span>
                <SeverityBadge severity={item.severity} />
                <span className="px-2.5 py-0.5 rounded-md bg-[#F0F0E1] border border-[#DCE5EE] text-xs font-medium text-[#334155]">
                  {item.failure_class_name}
                </span>
              </div>
              <div className="flex items-center gap-2.5 font-mono text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {item.outcome}
                </span>
                <span className="text-[#526580] font-semibold">{Math.round(item.confidence * 100)}% conf</span>
              </div>
            </div>
            <h3 className="text-base font-bold text-[#162544]">{item.title}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
              <div className="p-4 rounded-xl panel-inset">
                <span className="text-[#526580] uppercase font-mono text-xs font-semibold">Diagnosis</span>
                <p className="text-[#334155] mt-1 leading-relaxed">{item.root_cause_summary}</p>
              </div>
              <div className="p-4 rounded-xl panel-inset">
                <span className="text-[#2C4A8F] uppercase font-mono text-xs font-semibold">Approved Recommendation</span>
                <p className="text-[#334155] mt-1 leading-relaxed">{item.remediation_summary}</p>
              </div>
            </div>
            <div className="text-xs font-mono text-[#64748B]">
              Component: {item.first_affected_component} · Date: {item.created_at}
              {item.approved_by ? ` · Approved by: ${item.approved_by}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
