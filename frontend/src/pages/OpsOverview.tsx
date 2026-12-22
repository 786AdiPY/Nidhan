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

function CoverageRing({ pct }: { pct: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, pct)) / 100) * c;
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" className="shrink-0 -rotate-90">
      <circle cx="23" cy="23" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="4" />
      <circle
        cx="23"
        cy="23"
        r={r}
        fill="none"
        stroke="#10B981"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${c}`}
      />
    </svg>
  );
}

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
  const covPct = Math.round((summary?.mean_evidence_coverage ?? 0) * 100);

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
          <h1 className="text-xl font-bold text-white tracking-tight">Agentic Operations Overview</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Live incident queue, severity posture, guardrail enforcement telemetry, and agent activity stream.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenIngest}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-semibold text-xs shadow-lg shadow-cyan-500/20 cursor-pointer"
        >
          + Trigger New Investigation
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5">
        <div className="p-4 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tracked Incidents</span>
            <Activity className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {summary?.total_incidents ?? incidents.length}
          </div>
          <div className="text-[11px] text-slate-500">
            {summary?.active_investigations ?? 0} actively running now
          </div>
        </div>

        <div className="p-4 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Pending Human Gate</span>
            <CheckSquare className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums">
            {summary?.pending_approval ?? 0}
          </div>
          <div className="text-[11px] text-slate-500">Mandatory engineer sign-off</div>
        </div>

        <div className="p-4 rounded-xl panel-surface flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs text-slate-400">Evidence Coverage</div>
            <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums">{covPct}%</div>
            <div className="text-[11px] text-slate-500">Multi-pillar grounding</div>
          </div>
          <CoverageRing pct={covPct} />
        </div>

        <div className="p-4 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Mean Agent Latency</span>
            <Clock className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {summary?.mean_latency_ms ?? 0} <span className="text-xs font-normal text-slate-400">ms</span>
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            {summary?.total_tokens?.toLocaleString() ?? 0} tokens total
          </div>
        </div>

        <div className="p-4 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Guardrail Shield</span>
            <ShieldAlert className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {summary?.secrets_redacted_total ?? 0}{" "}
            <span className="text-slate-500 text-base">/</span>{" "}
            <span className="text-rose-300">{summary?.prompt_injections_quarantined ?? 0}</span>
          </div>
          <div className="text-[11px] text-slate-500">Secrets masked / Injections blocked</div>
        </div>
      </div>

      {/* Distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Severity Posture</h2>
            <span className="text-[11px] font-mono text-slate-400">{totalSev} total</span>
          </div>
          {/* Segmented proportion strip */}
          <div className="h-2.5 rounded-full bg-white/[0.06] overflow-hidden flex gap-0.5">
            {sevEntries.map(([sev, count]) => {
              const pct = (count / totalSev) * 100;
              if (pct <= 0) return null;
              return <div key={sev} className={`${sevColors[sev] ?? "bg-cyan-500"}`} style={{ width: `${pct}%` }} />;
            })}
          </div>
          <div className="space-y-2.5">
            {sevEntries.map(([sev, count]) => {
              const pct = Math.round((count / totalSev) * 100);
              return (
                <div key={sev} className="flex items-center justify-between text-xs">
                  <SeverityBadge severity={sev} />
                  <span className="font-mono text-slate-300 tabular-nums">
                    {count} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 rounded-xl panel-surface space-y-4">
          <h2 className="text-sm font-semibold text-white">Workflow & Human Gate Status</h2>
          <div className="space-y-2">
            {statusEntries.length ? (
              statusEntries.map(([st, count]) => (
                <div key={st} className="flex items-center justify-between p-2.5 rounded-lg panel-inset">
                  <StatusBadge status={st} />
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">{count}</span>
                </div>
              ))
            ) : (
              <div className="text-xs text-slate-500">No active incidents yet.</div>
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl panel-surface space-y-4">
          <h2 className="text-sm font-semibold text-white">Failure Class Breakdown</h2>
          <div className="space-y-2">
            {classEntries.map(([fc, count]) => (
              <div key={fc} className="flex items-center justify-between text-xs p-2.5 rounded-lg panel-inset">
                <span className="text-slate-300 truncate pr-2">{fc}</span>
                <span className="font-mono text-cyan-300 font-semibold tabular-nums">{count}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between text-[11px] text-emerald-300 font-mono">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Read-only proxy: 100%
            </span>
            <span>{summary?.connectors_connected ?? 4} live connectors</span>
          </div>
        </div>
      </div>

      {/* Active Incidents Quick Queue & Recent Agent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 p-5 rounded-xl panel-surface space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              Active Incidents & Approval Queue
            </h2>
            <button
              type="button"
              onClick={() => incidents[0] && onSelectIncident(incidents[0].incident_id, "inbox")}
              className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer font-medium"
            >
              View full inbox →
            </button>
          </div>
          <div className="space-y-2.5">
            {incidents.slice(0, 6).map((inc) => {
              const conf = inc.rca ? Math.round(inc.rca.confidence * 100) : null;
              return (
                <div
                  key={inc.incident_id}
                  className="p-3.5 rounded-xl panel-inset hover:border-cyan-400/35 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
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
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 font-mono">
                      <span>{inc.failure_class_name}</span>
                      <span>·</span>
                      <span>{inc.first_affected_component}</span>
                      {conf !== null && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-14 h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <span
                              className={`block h-full ${conf >= 55 ? "bg-emerald-400" : "bg-amber-400"}`}
                              style={{ width: `${conf}%` }}
                            />
                          </span>
                          <span className={conf >= 55 ? "text-emerald-300" : "text-amber-300"}>{conf}%</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "investigation")}
                      className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-slate-200 cursor-pointer"
                    >
                      Trace
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "approval")}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-xs text-cyan-200 flex items-center gap-1 cursor-pointer"
                    >
                      Review
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 p-5 rounded-xl panel-surface space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-400" />
            Recent Agent Execution Activity
          </h2>
          <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
            {(summary?.recent_activity ?? []).map((ev) => (
              <div
                key={ev.event_id}
                onClick={() => onSelectIncident(ev.incident_id, "investigation")}
                className="p-2.5 rounded-lg panel-inset hover:border-cyan-400/35 cursor-pointer text-xs space-y-1 transition-colors"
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
