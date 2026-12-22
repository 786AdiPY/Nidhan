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
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <Archive className="w-5 h-5 text-cyan-400" />
          Incident History & Prior Knowledge Base
        </h1>
        <p className="text-xs text-slate-400">
          Searchable historical incidents, root-cause diagnoses, approved remediations, and outcomes queried by InvestigationAgent.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 p-3.5 rounded-xl bg-[#0F1623] border border-slate-800">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prior diagnoses, components, fixes..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-xs text-slate-100"
          />
        </div>
        <select
          value={fcFilter}
          onChange={(e) => setFcFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-xs text-slate-200"
        >
          <option value="ALL">All Failure Classes</option>
          {classes.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-3">
        {filtered.map((item) => (
          <div key={item.incident_id} className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-xs font-semibold text-cyan-300">{item.incident_id}</span>
                <SeverityBadge severity={item.severity} />
                <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-slate-300">
                  {item.failure_class_name}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  <CheckCircle2 className="w-3 h-3" />
                  {item.outcome}
                </span>
                <span className="text-slate-400">{Math.round(item.confidence * 100)}% conf</span>
              </div>
            </div>
            <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#090D16] border border-slate-800">
                <span className="text-slate-500 uppercase font-mono text-[10px]">Diagnosis</span>
                <p className="text-slate-300 mt-1">{item.root_cause_summary}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#090D16] border border-slate-800">
                <span className="text-slate-500 uppercase font-mono text-[10px]">Approved Recommendation</span>
                <p className="text-slate-300 mt-1">{item.remediation_summary}</p>
              </div>
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              Component: {item.first_affected_component} · Date: {item.created_at}
              {item.approved_by ? ` · Approved by: ${item.approved_by}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
