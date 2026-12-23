import { PageHeader } from "../components/PageHeader";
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
      <PageHeader
        page="history"
        section="Governance"
        title="Incident History"
        icon={<Archive className="size-6 text-mute-2" />}
        description="Searchable historical incidents, root-cause diagnoses, approved remediations, and outcomes."
      />

      <div className="flex flex-wrap gap-3 p-4 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-mute-3 absolute left-3.5 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prior diagnoses, components, or fixes..."
            className="w-full pl-10 pr-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink placeholder:text-mute-3 focus:outline-none focus:border-accent"
          />
        </div>
        <select
          value={fcFilter}
          onChange={(e) => setFcFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink focus:outline-none focus:border-accent"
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
                <span className="font-mono text-xs font-bold text-accent-soft">{item.incident_id}</span>
                <SeverityBadge severity={item.severity} />
                <span className="px-2.5 py-0.5 rounded-md bg-canvas border border-line text-xs font-medium text-ink-2">
                  {item.failure_class_name}
                </span>
              </div>
              <div className="flex items-center gap-2.5 font-mono text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-inset text-mute border border-line font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {item.outcome}
                </span>
                <span className="text-mute-2 font-semibold">{Math.round(item.confidence * 100)}% conf</span>
              </div>
            </div>
            <h3 className="text-base font-bold text-ink">{item.title}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
              <div className="p-4 rounded-xl panel-inset">
                <span className="text-mute-2 uppercase font-mono text-xs font-semibold">Diagnosis</span>
                <p className="text-ink-2 mt-1 leading-relaxed">{item.root_cause_summary}</p>
              </div>
              <div className="p-4 rounded-xl panel-inset">
                <span className="text-mute-2 uppercase font-mono text-xs font-semibold">Approved Recommendation</span>
                <p className="text-ink-2 mt-1 leading-relaxed">{item.remediation_summary}</p>
              </div>
            </div>
            <div className="text-xs font-mono text-mute-3">
              Component: {item.first_affected_component} · Date: {item.created_at}
              {item.approved_by ? ` · Approved by: ${item.approved_by}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
