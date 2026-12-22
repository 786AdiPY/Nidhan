import React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Cpu,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { DashboardSummary, IncidentRecord } from "../types";
import type { OpsPageId } from "../components/SidebarNav";
import { SeverityBadge, StatusBadge } from "../components/EvidenceBadge";

function CoverageRing({ pct }: { pct: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, pct)) / 100) * c;
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" className="shrink-0 -rotate-90">
      <circle cx="26" cy="26" r={r} fill="none" stroke="#E2E8F0" strokeWidth="4.5" />
      <circle
        cx="26"
        cy="26"
        r={r}
        fill="none"
        stroke="#4489BE"
        strokeWidth="4.5"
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
    SEV1: "bg-rose-600",
    SEV2: "bg-amber-500",
    SEV3: "bg-[#4489BE]",
    SEV4: "bg-[#64748B]",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#162544] tracking-tight">Operations Overview</h1>
          <p className="text-sm text-[#475569] mt-1">
            Active incidents, evidence coverage, guardrail telemetry, and recent agent runs.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenIngest}
          className="px-4 py-2.5 rounded-xl bg-[#2C4A8F] hover:bg-[#223B75] text-white font-semibold text-[13px] shadow-xs cursor-pointer transition-colors"
        >
          + Trigger New Investigation
        </button>
      </div>

      {/* 4 Spacious KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="stat-tile stat-tile--cyan p-5 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#526580]">
            <span>Tracked Incidents</span>
            <Activity className="w-4 h-4 text-[#4489BE]" />
          </div>
          <div className="text-3xl font-bold font-mono text-[#162544] tabular-nums">
            {summary?.total_incidents ?? incidents.length}
          </div>
          <div className="text-xs text-[#64748B]">
            {summary?.active_investigations ?? 0} running now · {summary?.mean_latency_ms ?? 0} ms avg
          </div>
        </div>

        <div className="stat-tile stat-tile--amber p-5 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#526580]">
            <span>Pending Human Gate</span>
            <CheckSquare className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-3xl font-bold font-mono text-amber-700 tabular-nums">
            {summary?.pending_approval ?? 0}
          </div>
          <div className="text-xs text-[#64748B]">Awaiting engineer review</div>
        </div>

        <div className="stat-tile stat-tile--emerald p-5 rounded-xl panel-surface flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="text-[13px] font-medium text-[#526580]">Evidence Coverage</div>
            <div className="text-3xl font-bold font-mono text-[#2C4A8F] tabular-nums">{covPct}%</div>
            <div className="text-xs text-[#64748B]">Multi-pillar grounding</div>
          </div>
          <CoverageRing pct={covPct} />
        </div>

        <div className="stat-tile stat-tile--rose p-5 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-[13px] font-medium text-[#526580]">
            <span>Guardrail Shield</span>
            <ShieldAlert className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-3xl font-bold font-mono text-[#162544] tabular-nums">
            {summary?.secrets_redacted_total ?? 0}{" "}
            <span className="text-[#94A3B8] text-xl">/</span>{" "}
            <span className="text-rose-700">{summary?.prompt_injections_quarantined ?? 0}</span>
          </div>
          <div className="text-xs text-[#64748B]">Secrets masked / Injections blocked</div>
        </div>
      </div>

      {/* Distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="p-5 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#162544]">Severity Posture</h2>
            <span className="text-xs font-mono text-[#526580]">{totalSev} total</span>
          </div>
          <div className="h-2.5 rounded-full bg-[#F0F0E1] overflow-hidden flex gap-0.5">
            {sevEntries.map(([sev, count]) => {
              const pct = (count / totalSev) * 100;
              if (pct <= 0) return null;
              return <div key={sev} className={`${sevColors[sev] ?? "bg-[#4489BE]"}`} style={{ width: `${pct}%` }} />;
            })}
          </div>
          <div className="space-y-2.5">
            {sevEntries.map(([sev, count]) => {
              const pct = Math.round((count / totalSev) * 100);
              return (
                <div key={sev} className="flex items-center justify-between text-[13px]">
                  <SeverityBadge severity={sev} />
                  <span className="font-mono text-[#334155] tabular-nums">
                    {count} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 rounded-xl panel-surface space-y-4">
          <h2 className="text-sm font-bold text-[#162544]">Human Gate Status</h2>
          <div className="space-y-2.5">
            {statusEntries.length ? (
              statusEntries.map(([st, count]) => (
                <div key={st} className="flex items-center justify-between px-3.5 py-2.5 rounded-xl panel-inset">
                  <StatusBadge status={st} />
                  <span className="font-mono text-sm font-bold text-[#162544] tabular-nums">{count}</span>
                </div>
              ))
            ) : (
              <div className="text-sm text-[#64748B]">No active incidents yet.</div>
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl panel-surface space-y-4">
          <h2 className="text-sm font-bold text-[#162544]">Failure Domains</h2>
          <div className="space-y-2.5">
            {classEntries.map(([fc, count]) => (
              <div key={fc} className="flex items-center justify-between text-[13px] px-3.5 py-2.5 rounded-xl panel-inset">
                <span className="text-[#334155] truncate pr-2">{fc}</span>
                <span className="font-mono text-[#2C4A8F] font-bold tabular-nums">{count}</span>
              </div>
            ))}
          </div>
          <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-emerald-700 font-medium">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Read-only proxy enforced
            </span>
            <span>{summary?.connectors_connected ?? 4} live connectors</span>
          </div>
        </div>
      </div>

      {/* Active Incidents Queue & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 p-6 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#162544] flex items-center gap-2">
              <ShieldCheck className="w-4.5 h-4.5 text-[#4489BE]" />
              Active Incidents & Approval Queue
            </h2>
            <button
              type="button"
              onClick={() => incidents[0] && onSelectIncident(incidents[0].incident_id, "inbox")}
              className="text-[13px] text-[#2C4A8F] hover:text-[#4489BE] cursor-pointer font-semibold"
            >
              View inbox →
            </button>
          </div>
          <div className="space-y-3">
            {incidents.slice(0, 6).map((inc) => {
              const conf = inc.rca ? Math.round(inc.rca.confidence * 100) : null;
              return (
                <div
                  key={inc.incident_id}
                  className="p-4 rounded-xl panel-inset hover:border-[#4489BE] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#2C4A8F]">{inc.incident_id}</span>
                      <SeverityBadge severity={inc.severity} />
                      <StatusBadge status={inc.status} />
                      {inc.guardrails.prompt_injections_detected > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-xs font-medium">
                          <AlertTriangle className="w-3 h-3" />
                          Quarantined
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-[#162544] truncate">{inc.title}</div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#526580] font-mono">
                      <span>{inc.failure_class_name}</span>
                      <span>·</span>
                      <span>{inc.first_affected_component}</span>
                      {conf !== null && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-14 h-1.5 rounded-full bg-[#DCE5EE] overflow-hidden">
                            <span
                              className={`block h-full ${conf >= 55 ? "bg-emerald-600" : "bg-amber-500"}`}
                              style={{ width: `${conf}%` }}
                            />
                          </span>
                          <span className={conf >= 55 ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"}>
                            {conf}%
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "investigation")}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#F0F0E1] border border-[#CBD8E6] text-[13px] font-medium text-[#162544] cursor-pointer transition-colors"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "approval")}
                      className="px-3 py-1.5 rounded-lg bg-[#2C4A8F] hover:bg-[#223B75] text-[13px] font-medium text-white flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      Review
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 p-6 rounded-xl panel-surface space-y-4">
          <h2 className="text-base font-bold text-[#162544] flex items-center gap-2">
            <Cpu className="w-4.5 h-4.5 text-[#4489BE]" />
            Recent Agent Activity
          </h2>
          <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
            {(summary?.recent_activity ?? []).map((ev) => (
              <div
                key={ev.event_id}
                onClick={() => onSelectIncident(ev.incident_id, "investigation")}
                className="p-3 rounded-xl panel-inset hover:border-[#4489BE] cursor-pointer text-[13px] space-y-1 transition-colors"
              >
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-[#2C4A8F] font-semibold">
                    {ev.incident_id} · {ev.agent}
                  </span>
                  <span className="text-[#64748B]">{ev.timestamp.slice(11, 19)}Z</span>
                </div>
                <div className="text-[#334155] leading-snug">{ev.message}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
