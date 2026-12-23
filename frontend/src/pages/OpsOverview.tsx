import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Cpu,
  Eye,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { DashboardSummary, IncidentRecord } from "../types";
import type { OpsPageId } from "../components/SidebarNav";
import { SeverityBadge, StatusBadge } from "../components/EvidenceBadge";
import { IncidentDrawer, IncidentPipelineMini } from "../components/IncidentDrawer";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { PixelNumber, PixelText } from "../components/PixelText";
import { useCountUp } from "../hooks/motion";

function CoverageRing({ pct }: { pct: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, pct)) / 100) * c;
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" className="shrink-0 -rotate-90">
      <circle cx="28" cy="28" r={r} fill="none" stroke="var(--color-line)" strokeWidth="3.5" />
      <circle
        cx="28"
        cy="28"
        r={r}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="3.5"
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
  const [sevFilter, setSevFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [queueTab, setQueueTab] = useState<"ALL" | "PENDING" | "CRITICAL" | "GUARDRAIL">("ALL");
  const [peekIncident, setPeekIncident] = useState<IncidentRecord | null>(null);

  const sevEntries = Object.entries(summary?.severity_distribution ?? { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 });
  const totalSev = Math.max(1, sevEntries.reduce((acc, [, v]) => acc + v, 0));
  const statusEntries = Object.entries(summary?.status_distribution ?? {});
  const covPct = useCountUp(Math.round((summary?.mean_evidence_coverage ?? 0) * 100));

  const sevColors: Record<string, string> = {
    SEV1: "bg-rose-500",
    SEV2: "bg-amber-500",
    SEV3: "bg-accent",
    SEV4: "bg-mute-3",
  };

  // Confidence distribution buckets
  const confBuckets = useMemo(() => {
    const b = { high: 0, mod: 0, low: 0, pending: 0 };
    for (const inc of incidents) {
      if (!inc.rca) b.pending += 1;
      else if (inc.rca.confidence >= 0.75) b.high += 1;
      else if (inc.rca.confidence >= 0.5) b.mod += 1;
      else b.low += 1;
    }
    const max = Math.max(1, b.high, b.mod, b.low, b.pending);
    return [
      { key: "high", label: "High (75–100%)", count: b.high, color: "bg-accent", pct: (b.high / max) * 100 },
      { key: "mod", label: "Moderate (50–74%)", count: b.mod, color: "bg-accent", pct: (b.mod / max) * 100 },
      { key: "low", label: "Low (<50%)", count: b.low, color: "bg-mute-3", pct: (b.low / max) * 100 },
      { key: "pending", label: "Pending RCA", count: b.pending, color: "bg-faint", pct: (b.pending / max) * 100 },
    ];
  }, [incidents]);

  const filteredQueue = useMemo(() => {
    return incidents.filter((inc) => {
      if (sevFilter && inc.severity !== sevFilter) return false;
      if (statusFilter && inc.status !== statusFilter) return false;
      if (queueTab === "PENDING" && inc.status !== "PENDING_APPROVAL") return false;
      if (queueTab === "CRITICAL" && inc.severity !== "SEV1" && inc.severity !== "SEV2") return false;
      if (
        queueTab === "GUARDRAIL" &&
        inc.guardrails.secrets_redacted_count === 0 &&
        inc.guardrails.prompt_injections_detected === 0
      )
        return false;
      return true;
    });
  }, [incidents, sevFilter, statusFilter, queueTab]);

  const hasCrossFilter = Boolean(sevFilter || statusFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        page="overview"
        section="Operations"
        title="Operations Overview"
        description="Click any severity or status row below to cross-filter the live incident queue."
        actions={
          <button
            type="button"
            onClick={onOpenIngest}
            className="px-4 py-2.5 rounded-xl bg-ink hover:bg-ink-hover text-canvas font-semibold text-[13px] shadow-xs cursor-pointer transition-colors"
          >
            + Trigger New Investigation
          </button>
        }
      />

      {/* 4 Crisp KPI Cards */}
      <div className="stagger grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="stat-tile stat-tile--cyan p-5 rounded-xl panel-surface space-y-2">
          <div className="flex items-center justify-between text-[13px] font-medium text-mute-2">
            <span>Tracked Incidents</span>
            <Activity className="w-4 h-4 text-accent" />
          </div>
          <PixelNumber value={summary?.total_incidents ?? incidents.length} className="h-8 w-auto text-strong" />
          <div className="text-xs text-mute-3">
            {summary?.active_investigations ?? 0} running now · {summary?.mean_latency_ms ?? 0} ms avg
          </div>
        </div>

        <button
          type="button"
          onClick={() => setQueueTab(queueTab === "PENDING" ? "ALL" : "PENDING")}
          className="text-left stat-tile stat-tile--amber p-5 rounded-xl panel-surface space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] font-medium text-mute-2">
            <span>Pending Human Gate</span>
            <CheckSquare className="w-4 h-4 text-mute" />
          </div>
          <PixelNumber value={summary?.pending_approval ?? 0} className="h-8 w-auto text-strong" />
          <div className="text-xs text-mute-3">
            {queueTab === "PENDING" ? "Showing pending only (click to clear)" : "Click to filter queue"}
          </div>
        </button>

        <div className="stat-tile stat-tile--emerald p-5 rounded-xl panel-surface flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="text-[13px] font-medium text-mute-2">Evidence Coverage</div>
            <PixelText text={`${covPct}%`} label={`${covPct}%`} className="h-8 w-auto text-strong" />
            <div className="text-xs text-mute-3">Multi-pillar grounding</div>
          </div>
          <CoverageRing pct={covPct} />
        </div>

        <button
          type="button"
          onClick={() => setQueueTab(queueTab === "GUARDRAIL" ? "ALL" : "GUARDRAIL")}
          className="text-left stat-tile stat-tile--rose p-5 rounded-xl panel-surface space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] font-medium text-mute-2">
            <span>Guardrail Shield</span>
            <ShieldAlert className="w-4 h-4 text-mute" />
          </div>
          <div className="flex items-center gap-3">
            <PixelNumber value={summary?.secrets_redacted_total ?? 0} className="h-8 w-auto text-strong" />
            <span className="font-mono text-xl text-faint">/</span>
            <PixelNumber value={summary?.prompt_injections_quarantined ?? 0} className="h-8 w-auto text-strong" />
          </div>
          <div className="text-xs text-mute-3">
            {queueTab === "GUARDRAIL" ? "Filtered by guardrails" : "Secrets masked / Injections blocked"}
          </div>
        </button>
      </div>

      {/* Interactive Cross-Filter Analytics Row */}
      <div className="stagger grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Severity Posture (clickable filter) */}
        <div className="p-5 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Severity Posture</h2>
            {sevFilter ? (
              <button
                type="button"
                onClick={() => setSevFilter(null)}
                className="text-xs font-mono text-accent-soft inline-flex items-center gap-1 cursor-pointer"
              >
                {sevFilter} <X className="w-3 h-3" />
              </button>
            ) : (
              <span className="text-xs font-mono text-mute-2">{totalSev} total</span>
            )}
          </div>
          <div className="h-3 rounded-full bg-canvas overflow-hidden flex gap-0.5">
            {sevEntries.map(([sev, count]) => {
              const pct = (count / totalSev) * 100;
              if (pct <= 0) return null;
              const dimmed = sevFilter && sevFilter !== sev;
              return (
                <button
                  key={sev}
                  type="button"
                  title={`Filter by ${sev} (${count})`}
                  onClick={() => setSevFilter(sevFilter === sev ? null : sev)}
                  className={`${sevColors[sev] ?? "bg-accent"} cursor-pointer transition-opacity ${
                    dimmed ? "opacity-25" : "opacity-100"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              );
            })}
          </div>
          <div className="space-y-1.5">
            {sevEntries.map(([sev, count]) => {
              const pct = Math.round((count / totalSev) * 100);
              const active = sevFilter === sev;
              return (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSevFilter(active ? null : sev)}
                  className={`w-full flex items-center justify-between text-[13px] px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                    active
                      ? "bg-accent/10 border-accent"
                      : "bg-transparent border-transparent hover:bg-inset"
                  }`}
                >
                  <SeverityBadge severity={sev} />
                  <span className="font-mono text-ink-2 tabular-nums">
                    {count} ({pct}%)
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Human Gate Status (clickable filter) */}
        <div className="p-5 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Human Gate Status</h2>
            {statusFilter && (
              <button
                type="button"
                onClick={() => setStatusFilter(null)}
                className="text-xs font-mono text-accent-soft inline-flex items-center gap-1 cursor-pointer"
              >
                Clear <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="space-y-2">
            {statusEntries.length ? (
              statusEntries.map(([st, count]) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(active ? null : st)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border cursor-pointer transition-all ${
                      active
                        ? "bg-accent/10 border-accent"
                        : "panel-inset hover:border-accent/60"
                    }`}
                  >
                    <StatusBadge status={st} />
                    <span className="font-mono text-sm font-bold text-ink tabular-nums">{count}</span>
                  </button>
                );
              })
            ) : (
              <div className="text-sm text-mute-3">No active incidents yet.</div>
            )}
          </div>
        </div>

        {/* RCA Confidence Distribution */}
        <div className="p-5 rounded-xl panel-surface space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <h2 className="text-sm font-bold text-ink">Confidence Distribution</h2>
            <div className="space-y-3">
              {confBuckets.map((b) => (
                <div key={b.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-2 font-medium">{b.label}</span>
                    <span className="font-mono font-bold text-ink tabular-nums">{b.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-canvas overflow-hidden">
                    <div
                      className={`h-full rounded-full ${b.color} transition-all duration-500`}
                      style={{ width: `${Math.max(b.count > 0 ? 6 : 0, b.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="pt-3 border-t border-line flex items-center justify-between text-xs text-mute font-medium">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Read-only proxy enforced
            </span>
            <span>{summary?.connectors_connected ?? 4} live connectors</span>
          </div>
        </div>
      </div>

      {/* Active Incidents Queue & Recent Activity */}
      <div className="stagger grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 p-6 rounded-xl panel-surface space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <ShieldCheck className="w-4.5 h-4.5 text-accent" />
              Active Incidents & Approval Queue
            </h2>
            <div className="flex items-center gap-1 bg-canvas p-1 rounded-lg border border-line">
              {(
                [
                  { id: "ALL", label: "All" },
                  { id: "PENDING", label: "Pending" },
                  { id: "CRITICAL", label: "SEV1–2" },
                  { id: "GUARDRAIL", label: "Shield" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setQueueTab(t.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-all ${
                    queueTab === t.id
                      ? "bg-surface text-accent-soft border border-line-strong shadow-2xs"
                      : "text-mute-2 hover:text-ink border border-transparent"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {hasCrossFilter && (
            <div className="flex items-center gap-2 text-xs text-accent-soft bg-accent/10 border border-accent/30 px-3 py-1.5 rounded-lg">
              <span>
                Filtered by{" "}
                <strong>
                  {[sevFilter, statusFilter?.replaceAll("_", " ")].filter(Boolean).join(" · ")}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSevFilter(null);
                  setStatusFilter(null);
                }}
                className="ml-auto font-semibold hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          )}

          <div className="stagger space-y-3">
            {filteredQueue.slice(0, 7).map((inc) => {
              const conf = inc.rca ? Math.round(inc.rca.confidence * 100) : null;
              return (
                <div
                  key={inc.incident_id}
                  onClick={() => setPeekIncident(inc)}
                  className="p-4 rounded-xl panel-inset hover:border-accent transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-accent-soft">{inc.incident_id}</span>
                      <SeverityBadge severity={inc.severity} />
                      <StatusBadge status={inc.status} />
                      {inc.guardrails.prompt_injections_detected > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-inset text-mute border border-line text-xs font-medium">
                          <AlertTriangle className="w-3 h-3" />
                          Quarantined
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-ink truncate">{inc.title}</div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-mute-2 font-mono">
                      <IncidentPipelineMini status={inc.status} />
                      <span>{inc.first_affected_component}</span>
                      {conf !== null && (
                        <span className={conf >= 55 ? "text-mute font-semibold" : "text-mute font-semibold"}>
                          {conf}% conf
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setPeekIncident(inc)}
                      className="p-1.5 rounded-lg bg-surface hover:bg-canvas border border-line-strong text-mute-2 hover:text-ink cursor-pointer transition-colors"
                      title="Quick peek"
                      aria-label="Quick peek"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "investigation")}
                      className="px-3 py-1.5 rounded-lg bg-surface hover:bg-canvas border border-line-strong text-[13px] font-medium text-ink cursor-pointer transition-colors"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.incident_id, "approval")}
                      className="px-3 py-1.5 rounded-lg bg-ink hover:bg-ink-hover text-[13px] font-medium text-canvas flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      Review
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {filteredQueue.length === 0 && (
              <div className="rounded-xl panel-inset">
                <EmptyState title="No incidents match the selected filters" hint="Clear a filter to see the full queue." />
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 p-6 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <Cpu className="w-4.5 h-4.5 text-accent" />
              Recent Agent Activity
            </h2>
            <button
              type="button"
              onClick={() => incidents[0] && onSelectIncident(incidents[0].incident_id, "inbox")}
              className="text-xs text-accent-soft hover:text-accent cursor-pointer font-semibold"
            >
              View inbox →
            </button>
          </div>
          <div className="space-y-2.5 max-h-[450px] overflow-y-auto pr-1">
            {(summary?.recent_activity ?? []).map((ev) => (
              <div
                key={ev.event_id}
                onClick={() => onSelectIncident(ev.incident_id, "investigation")}
                className="p-3 rounded-xl panel-inset hover:border-accent cursor-pointer text-[13px] space-y-1 transition-colors"
              >
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-accent-soft font-semibold">
                    {ev.incident_id} · {ev.agent}
                  </span>
                  <span className="text-mute-3">{ev.timestamp.slice(11, 19)}Z</span>
                </div>
                <div className="text-ink-2 leading-snug">{ev.message}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Slide-over Quick-Peek Drawer */}
      <IncidentDrawer
        incident={peekIncident}
        onClose={() => setPeekIncident(null)}
        onNavigate={onSelectIncident}
      />
    </div>
  );
}
