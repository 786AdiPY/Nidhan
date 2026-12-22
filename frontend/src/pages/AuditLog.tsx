import React, { useMemo, useState } from "react";
import { ScrollText, Search } from "lucide-react";
import type { AuditEntry } from "../types";

export function AuditLog({ audit }: { audit: AuditEntry[] }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return audit.filter((a) => {
      if (category !== "ALL" && a.category !== category) return false;
      if (!q) return true;
      const hay = `${a.incident_id} ${a.actor} ${a.category} ${a.action} ${a.status}`.toLowerCase();
      return hay.includes(q);
    });
  }, [audit, search, category]);

  const catStyle: Record<string, string> = {
    GUARDRAIL_BLOCK: "bg-rose-50 text-rose-800 border-rose-200",
    INJECTION_FLAG: "bg-rose-50 text-rose-800 border-rose-200",
    REDACTION: "bg-amber-50 text-amber-800 border-amber-200",
    LOOP: "bg-[#2C4A8F]/10 text-[#2C4A8F] border-[#2C4A8F]/25",
    APPROVAL_GATE: "bg-emerald-50 text-emerald-800 border-emerald-200",
    TOOL_CALL: "bg-[#84D8EB]/30 text-[#162544] border-[#4489BE]/40",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#162544] tracking-tight flex items-center gap-2.5">
          <ScrollText className="w-5 h-5 text-[#2C4A8F]" />
          Audit Log
        </h1>
        <p className="text-sm text-[#475569] mt-1">
          Immutable log of agent executions, read-only tool calls, blocked writes, redactions, injections, and human approvals.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 p-4 rounded-xl panel-surface">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by incident ID, actor, or action..."
            className="w-full pl-10 pr-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] placeholder:text-[#64748B] focus:outline-none focus:border-[#4489BE]"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-[#F7F8F0] border border-[#CBD8E6] text-[13px] text-[#162544] focus:outline-none focus:border-[#4489BE]"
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
            <tr className="border-b border-[#E2E8F0] bg-[#FAFBF5] text-[#526580] font-semibold text-xs uppercase tracking-wide">
              <th className="py-3.5 px-4">Timestamp</th>
              <th className="py-3.5 px-4">Incident</th>
              <th className="py-3.5 px-4">Category</th>
              <th className="py-3.5 px-4">Actor</th>
              <th className="py-3.5 px-4">Action</th>
              <th className="py-3.5 px-4">Usage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAEFF5]">
            {filtered.map((entry) => (
              <tr key={entry.audit_id} className="hover:bg-[#F7F8F0]">
                <td className="py-3 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap">{entry.timestamp}</td>
                <td className="py-3 px-4 font-mono text-xs font-semibold text-[#2C4A8F] whitespace-nowrap">
                  {entry.incident_id}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-xs font-medium border ${
                      catStyle[entry.category] ?? "bg-[#F7F8F0] text-[#334155] border-[#DCE5EE]"
                    }`}
                  >
                    {entry.category}
                  </span>
                </td>
                <td className="py-3 px-4 font-mono text-xs font-medium text-[#162544] whitespace-nowrap">
                  {entry.actor}
                </td>
                <td className="py-3 px-4 text-[#334155]">{entry.action}</td>
                <td className="py-3 px-4 font-mono text-xs text-[#526580] whitespace-nowrap">
                  {entry.tokens_used > 0 ? `${entry.tokens_used} tok` : ""}
                  {entry.latency_ms > 0 ? ` · ${entry.latency_ms} ms` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
