import React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Clock,
  Cpu,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { DashboardSummary, IncidentRecord } from "../types";
import type { OpsPageId } from "../components/SidebarNav";
import { SeverityBadge, StatusBadge } from "../components/EvidenceBadge";

export function OpsOverview({
  summary,
  incidents,
  onSelectIncident,
  onOpenIngest,
}: {
  summary: DashboardSummary | null;
  incidents: IncidentRecord[];
  onSelectIncident: (id: string, targetPage: OpsPageId) => void;
  onOpenIngest: () => void;
}) {
  const sevEntries = Object.entries(summary?.severity_distribution ?? { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 });
  const totalSev = Math.max(1, sevEntries.reduce((acc, [, v]) => acc + v, 0));
  const statusEntries = Object.entries(summary?.status_distribution ?? {});
  const classEntries = Object.entries(summary?.failure_class_distribution ?? {});

  const sevColors: Record<string, string> = {
    SEV1: "bg-rose-500",
    SEV2: "bg-amber-500",
    SEV3: "bg-cyan-500",
    SEV4: "bg-slate-500",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Agentic Operations Overview</h1>
          <p className="text-xs text-slate-400">
            Real-time incident queue, severity posture, guardrail telemetry, and agent execution activity.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenIngest}
          className="px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs cursor-pointer"
        >
          + Trigger New Investigation
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        {[
          {
            label: "Tracked Incidents",
            value: summary?.total_incidents ?? incidents.length,
            sub: `${summary?.active_investigations ?? 0} actively running`,
            icon: <Activity className="w-4 h-4 text-cyan-400" />,
          },
          {
            label: "Pending Human Gate",
            value: summary?.pending_approval ?? 0,
            sub: "Awaiting engineer review",
            icon: <CheckSquare className="w-4 h-4 text-amber-400" />,
          },
          {
            label: "Mean Evidence Coverage",
            value: `${Math.round((summary?.mean_evidence_coverage ?? 0) * 100)}%`,
            sub: "Multi-source grounding",
            icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
          },
          {
            label: "Mean Agent Latency",
            value: `${summary?.mean_latency_ms ?? 0} ms`,
            sub: `${summary?.total_tokens?.toLocaleString() ?? 0} total tokens`,
            icon: <Clock className="w-4 h-4 text-indigo-400" />,
          },
          {
            label: "Security Guardrails",
            value: `${summary?.secrets_redacted_total ?? 0} / ${summary?.prompt_injections_quarantined ?? 0}`,
            sub: "Redactions / Injections blocked",
            icon: <ShieldAlert className="w-4 h-4 text-rose-400" />,
          },
        ].map((card) => (
          <div key={card.label} className="p-4 rounded-xl bg-[#0F1623] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{card.label}</span>
              {card.icon}
            </div>
            <div className="text-2xl font-bold font-mono text-slate-100">{card.value}</div>
            <div className="text-[11px] text-slate-500">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Severity Distribution</h2>
          <div className="space-y-3">
            {sevEntries.map(([sev, count]) => {
              const pct = Math.round((count / totalSev) * 100);
              return (
                <div key={sev} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <SeverityBadge severity={sev} />
                    <span className="font-mono text-slate-300">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${sevColors[sev] ?? "bg-cyan-500"}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Incident Gate & Workflow Status</h2>
          <div className="space-y-2.5">
            {statusEntries.length ? (
              statusEntries.map(([st, count]) => (
                <div key={st} className="flex items-center justify-between p-2.5 rounded-lg bg-[#090D16] border border-slate-800/80">
                  <StatusBadge status={st} />
                  <span className="font-mono text-sm font-semibold text-slate-200">{count}</span>
                </div>
              ))
            ) : (
              <div className="text-xs text-slate-500">No active incidents yet.</div>
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Failure Class Breakdown</h2>
          <div className="space-y-2">
            {classEntries.map(([fc, count]) => (
              <div key={fc} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#090D16] border border-slate-800/80">
                <span className="text-slate-300 truncate pr-2">{fc}</span>
                <span className="font-mono text-cyan-300 font-semibold">{count}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-emerald-300 font-mono">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Read-only enforcement: 100%
            </span>
            <span>{summary?.connectors_connected ?? 4} sources live</span>
          </div>
        </div>
      </div>

      {/* Active Incidents Quick Queue & Recent Agent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Active Incidents & Approval Queue</h2>
            <button
              type="button"
              onClick={() => incidents[0] && onSelectIncident(incidents[0].incident_id, "inbox")}
              className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              View full inbox →
            </button>
          </div>
          <div className="space-y-2.5">
            {incidents.slice(0, 6).map((inc) => (
              <div
                key={inc.incident_id}
                className="p-3.5 rounded-xl bg-[#090D16] border border-slate-800 hover:border-slate-700 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-cyan-300">{inc.incident_id}</span>
                    <SeverityBadge severity={inc.severity} />
                    <StatusBadge status={inc.status} />
                    {inc.guardrails.prompt_injections_detected > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-mono">
                        <AlertTriangle className="w-3 h-3" />
                        Injection Quarantined
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-medium text-slate-100 truncate">{inc.title}</div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {inc.failure_class_name} · First affected: {inc.first_affected_component} · Confidence:{" "}
                    {inc.rca ? `${Math.round(inc.rca.confidence * 100)}%` : "running"}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectIncident(inc.incident_id, "investigation")}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Investigate
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectIncident(inc.incident_id, "approval")}
                    className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs text-cyan-300 flex items-center gap-1 cursor-pointer"
                  >
                    Review
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-400" />
            Recent Agent Execution Activity
          </h2>
          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {(summary?.recent_activity ?? []).map((ev) => (
              <div
                key={ev.event_id}
                onClick={() => onSelectIncident(ev.incident_id, "investigation")}
                className="p-2.5 rounded-lg bg-[#090D16] border border-slate-800/80 hover:border-cyan-500/40 cursor-pointer text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-cyan-300 font-semibold">
                    {ev.incident_id} · {ev.agent}
                  </span>
                  <span className="text-slate-500">{ev.timestamp.slice(11, 19)}Z</span>
                </div>
                <div className="text-slate-300 leading-snug">{ev.message}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
