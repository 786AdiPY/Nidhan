import React, { useMemo, useState } from "react";
import { Archive, ArrowRight, Search } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { SeverityBadge } from "../components/EvidenceBadge";
import { EmptyState } from "../components/EmptyState";
import type { IncidentRecord } from "../types";
import { describeTokens, formatDuration, isTerminal, pct, runStateLabel } from "../lib/report";

export function IncidentHistory({
  incidents,
  onOpenReport,
  onNew,
}: {
  incidents: IncidentRecord[];
  onOpenReport: (id: string) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState<"ALL" | "DONE" | "RUNNING" | "FALSE_ALARM" | "FAILED">("ALL");

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return incidents.filter((i) => {
      if (outcome === "DONE" && !(isTerminal(i.status) && i.status !== "FAILED" && !i.is_false_alarm)) return false;
      if (outcome === "RUNNING" && isTerminal(i.status)) return false;
      if (outcome === "FALSE_ALARM" && !i.is_false_alarm) return false;
      if (outcome === "FAILED" && i.status !== "FAILED") return false;
      if (!q) return true;
      const hay = `${i.incident_id} ${i.title} ${i.failure_class_name} ${i.first_affected_component} ${i.rca?.root_cause_description ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [incidents, query, outcome]);

  return (
    <div className="space-y-6">
      <PageHeader
        page="history"
        section="Investigate"
        title="Investigation History"
        icon={<Archive className="size-6 text-mute-2" />}
        description="Every investigation you have submitted, with its diagnosis and full report."
        actions={
          <button type="button" onClick={onNew} className="px-3.5 py-2 rounded-lg bg-ink hover:bg-ink-hover text-canvas text-[13px] font-semibold cursor-pointer">
            New investigation
          </button>
        }
      />

      <div className="flex flex-wrap gap-3 p-4 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-mute-3 absolute left-3.5 top-2.5" />
          <label htmlFor="hist-q" className="sr-only">
            Search investigations
          </label>
          <input
            id="hist-q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, component, or diagnosis…"
            className="w-full pl-10 pr-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink placeholder:text-mute-3 focus:outline-none focus:border-accent"
          />
        </div>
        <select
          aria-label="Filter by outcome"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as typeof outcome)}
          className="px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink focus:outline-none focus:border-accent"
        >
          <option value="ALL">All outcomes</option>
          <option value="DONE">Diagnosed</option>
          <option value="RUNNING">Running</option>
          <option value="FALSE_ALARM">False alarm</option>
          <option value="FAILED">Failed</option>
        </select>
      </div>

      {incidents.length === 0 ? (
        <EmptyState title="No investigations yet" hint="Submit an incident bundle to start your first investigation." />
      ) : filtered.length === 0 ? (
        <EmptyState title="Nothing matches" hint="Try a different search or filter." />
      ) : (
        <ul className="space-y-3">
          {filtered.map((inc) => {
            const tok = describeTokens(inc.metrics);
            return (
              <li key={inc.incident_id}>
                <button
                  type="button"
                  onClick={() => onOpenReport(inc.incident_id)}
                  className="group w-full text-left p-5 rounded-xl panel-surface hover:border-accent/60 transition-colors cursor-pointer space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-bold text-accent-soft">{inc.incident_id}</span>
                      <SeverityBadge severity={inc.severity} />
                      <span className="px-2.5 py-0.5 rounded-full border border-line-strong text-xs text-ink-2">
                        {inc.is_false_alarm ? "False alarm" : runStateLabel(inc.status)}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-mute-3">{inc.created_at.replace("T", " ").slice(0, 19)}Z</span>
                  </div>
                  <h3 className="text-base font-semibold text-strong leading-snug">{inc.title}</h3>
                  <p className="text-[13px] text-ink-2 leading-relaxed line-clamp-2">
                    {inc.rca?.summary_one_liner ?? (isTerminal(inc.status) ? "No diagnosis was produced." : "Investigation in progress…")}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-mute-2">
                    <span>
                      {inc.first_affected_component} · {inc.evidence_ledger.length} evidence · {inc.tool_calls.length} tool calls
                      {inc.metrics ? ` · ${formatDuration(inc.metrics.wall_clock_ms)}` : ""} · tokens {tok.value}
                      {inc.rca ? ` · ${pct(inc.rca.confidence)} confidence` : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 text-accent-soft font-semibold font-sans">
                      Open report <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
