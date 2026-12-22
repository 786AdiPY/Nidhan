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
    GUARDRAIL_BLOCK: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    INJECTION_FLAG: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    REDACTION: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    LOOP: "bg-violet-500/15 text-violet-300 border-violet-500/40",
    APPROVAL_GATE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    TOOL_CALL: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <ScrollText className="w-5 h-5 text-cyan-400" />
          Platform Governance & Agent Audit Log
        </h1>
        <p className="text-xs text-slate-400">
          Immutable log of agent executions, read-only tool calls, blocked write probes, redactions, injections, loops, and human decisions.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 p-3.5 rounded-xl bg-[#0F1623] border border-slate-800">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by incident ID, actor, action..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-xs text-slate-100"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-xs text-slate-200"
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

      <div className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-[#0B111D] text-slate-400 font-mono text-[11px]">
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Incident</th>
              <th className="py-3 px-4">Category</th>
              <th className="py-3 px-4">Actor</th>
              <th className="py-3 px-4">Action</th>
              <th className="py-3 px-4">Usage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.map((entry) => (
              <tr key={entry.audit_id} className="hover:bg-slate-800/30">
                <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                  {entry.timestamp}
                </td>
                <td className="py-2.5 px-4 font-mono text-cyan-300 whitespace-nowrap">{entry.incident_id}</td>
                <td className="py-2.5 px-4 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                      catStyle[entry.category] ?? "bg-slate-800 text-slate-300 border-slate-700"
                    }`}
                  >
                    {entry.category}
                  </span>
                </td>
                <td className="py-2.5 px-4 font-mono text-slate-200 whitespace-nowrap">{entry.actor}</td>
                <td className="py-2.5 px-4 text-slate-300">{entry.action}</td>
                <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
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
