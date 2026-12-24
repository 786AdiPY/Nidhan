import { PageHeader } from "../components/PageHeader";
import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ScrollText, Search } from "lucide-react";
import type { AuditEntry } from "../types";

const PAGE_SIZE = 10;

export function AuditLog({ audit }: { audit: AuditEntry[] }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return audit.filter((a) => {
      if (category !== "ALL" && a.category !== category) return false;
      if (!q) return true;
      const hay = `${a.incident_id} ${a.actor} ${a.category} ${a.action} ${a.status}`.toLowerCase();
      return hay.includes(q);
    });
  }, [audit, search, category]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => setPage(1), [search, category]);
  useEffect(() => setPage((p) => Math.min(p, pageCount)), [pageCount]);
  const start = (page - 1) * PAGE_SIZE;
  const rows = filtered.slice(start, start + PAGE_SIZE);

  const catStyle: Record<string, string> = {
    GUARDRAIL_BLOCK: "bg-inset text-mute border-line",
    INJECTION_FLAG: "bg-inset text-mute border-line",
    REDACTION: "bg-inset text-mute border-line",
    LOOP: "bg-accent/10 text-accent-soft border-accent/25",
    APPROVAL_GATE: "bg-inset text-mute border-line",
    TOOL_CALL: "bg-accent/10 text-ink border-accent/40",
  };

  return (
    <div className="space-y-6">
      <PageHeader
        page="audit"
        section="Governance"
        title="Audit Log"
        icon={<ScrollText className="size-6 text-mute-2" />}
        description="Immutable log of agent executions, read-only tool calls, blocked writes, redactions, injections, and human approvals."
      />

      <div className="flex flex-wrap gap-3 p-4 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-mute-3 absolute left-3.5 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by incident ID, actor, or action..."
            className="w-full pl-10 pr-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink placeholder:text-mute-3 focus:outline-none focus:border-accent"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-[13px] text-ink focus:outline-none focus:border-accent"
        >
          <option value="ALL">All Categories</option>
          <option value="AGENT_EXECUTION">Agent Execution</option>
          <option value="TOOL_CALL">Tool Calls</option>
          <option value="HYPOTHESIS">Hypotheses</option>
          <option value="LOOP">Investigation Loops</option>
          <option value="REDACTION">Secret Redactions</option>
          <option value="INJECTION_FLAG">Injection Flags</option>
          <option value="GUARDRAIL_BLOCK">Blocked Writes</option>
          <option value="APPROVAL_GATE">Human Approval Gate</option>
          <option value="CONNECTOR_TEST">Connector Tests</option>
          <option value="CONFIG_CHANGE">Config Changes</option>
        </select>
      </div>

      <div className="rounded-xl panel-surface overflow-x-auto">
        <table className="w-full text-left border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line bg-surface-1 text-mute-2 font-semibold text-xs uppercase tracking-wide">
              <th className="py-3.5 px-4">Timestamp</th>
              <th className="py-3.5 px-4">Incident</th>
              <th className="py-3.5 px-4">Category</th>
              <th className="py-3.5 px-4">Actor</th>
              <th className="py-3.5 px-4">Action</th>
              <th className="py-3.5 px-4">Usage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {rows.map((entry) => (
              <tr key={entry.audit_id} className="hover:bg-inset">
                <td className="py-3 px-4 font-mono text-xs text-mute-3 whitespace-nowrap">{entry.timestamp}</td>
                <td className="py-3 px-4 font-mono text-xs font-semibold text-accent-soft whitespace-nowrap">
                  {entry.incident_id}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-xs font-medium border ${
                      catStyle[entry.category] ?? "bg-inset text-ink-2 border-line"
                    }`}
                  >
                    {entry.category}
                  </span>
                </td>
                <td className="py-3 px-4 font-mono text-xs font-medium text-ink whitespace-nowrap">
                  {entry.actor}
                </td>
                <td className="py-3 px-4 text-ink-2">{entry.action}</td>
                <td className="py-3 px-4 font-mono text-xs text-mute-2 whitespace-nowrap">
                  {entry.tokens_used > 0 ? `${entry.tokens_used} tok` : ""}
                  {entry.latency_ms > 0 ? ` · ${entry.latency_ms} ms` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && <p className="py-10 text-center text-[13px] text-mute-2">No audit entries match.</p>}
        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[13px] text-mute-2">
            <span>
              {start + 1}-{start + rows.length} of {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                aria-label="Previous page"
                className="inline-flex items-center gap-1 rounded-lg border border-line-strong px-3 py-1.5 text-ink hover:bg-inset disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ChevronLeft className="size-4" /> Prev
              </button>
              <span className="min-w-[80px] text-center font-mono text-xs">
                Page {page} / {pageCount}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                disabled={page === pageCount}
                aria-label="Next page"
                className="inline-flex items-center gap-1 rounded-lg border border-line-strong px-3 py-1.5 text-ink hover:bg-inset disabled:opacity-40 disabled:hover:bg-transparent"
              >
                Next <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
