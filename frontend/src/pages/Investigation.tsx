import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  HelpCircle,
  Lock,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import { AgentWorkflowCanvas } from "../components/AgentWorkflowCanvas";
import { CausalGraphSvg } from "../components/CausalGraphSvg";
import { EvidencePill, SeverityBadge, StatusBadge } from "../components/EvidenceBadge";
import { TimeMachine } from "../components/TimeMachine";

export function Investigation({
  incident,
  onReplay,
  isStreaming,
}: {
  incident: IncidentRecord | null;
  onReplay: (id: string) => Promise<void>;
  isStreaming: boolean;
}) {
  const [subTab, setSubTab] = useState<"overview" | "causal" | "tools" | "evidence" | "hypotheses" | "timeline">(
    "overview"
  );
  const [showLiveLogs, setShowLiveLogs] = useState(false);

  const metricsData = useMemo(() => {
    if (!incident) return null;
    const evidenceCount = incident.evidence_ledger.length;
    const hypothesesCount = incident.hypotheses.length;
    const verifiedCount = incident.hypotheses.filter((h) => h.status === "VERIFIED" || h.status === "SUPPORTED").length;
    const challengedCount = incident.hypotheses.filter((h) => h.status === "CHALLENGED" || h.status === "INCONCLUSIVE").length;
    const refutedCount = incident.hypotheses.filter((h) => h.status === "REFUTED").length;
    const totalH = Math.max(1, hypothesesCount);

    const verPct = Math.round((verifiedCount / totalH) * 1000) / 10;
    const chalPct = Math.round((challengedCount / totalH) * 1000) / 10;
    const refPct = Math.round((refutedCount / totalH) * 1000) / 10;

    const circumference = 2 * Math.PI * 38; // ~238.76
    return {
      evidenceCount,
      hypothesesCount,
      verifiedCount,
      challengedCount,
      refutedCount,
      verPct,
      chalPct,
      refPct,
      donutVer: (verPct / 100) * circumference,
      donutChal: (chalPct / 100) * circumference,
      donutRef: (refPct / 100) * circumference,
      conflictsPlusInjections:
        (incident.rca?.conflicting_evidence_count ?? 0) + incident.guardrails.prompt_injections_detected,
      groundedClaims: incident.rca?.claim_checks.filter((c) => c.grounded).length ?? 0,
    };
  }, [incident]);

  if (!incident || !metricsData) {
    return (
      <div className="p-10 text-center text-sm text-slate-400 rounded-xl panel-surface">
        Select an incident from the Inbox or ingest a new signal to inspect live agent execution.
      </div>
    );
  }

  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));
  const m = incident.metrics;

  return (
    <div className="space-y-4">
      {/* Run Header (Anveshi-AI /run pattern) */}
      <div className="p-5 rounded-xl panel-surface flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-cyan-300">{incident.incident_id}</span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            {isStreaming && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 text-[11px] font-mono pulse-cyan">
                <Activity className="w-3 h-3 animate-pulse" />
                LIVE SSE STREAM
              </span>
            )}
            {incident.current_loop > 1 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/40 text-violet-200 text-[11px] font-mono">
                <RefreshCcw className="w-3 h-3" />
                Verifier ↺ Investigation · Loop {incident.current_loop}
              </span>
            )}
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight leading-snug">{incident.title}</h1>
          <p className="text-xs text-slate-400">
            {incident.failure_class_name} · First affected:{" "}
            <span className="font-mono text-slate-200">{incident.first_affected_component}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onReplay(incident.incident_id)}
          className="px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
        >
          <RefreshCcw className="w-3.5 h-3.5" />
          Replay Run (Live SSE)
        </button>
      </div>

      {/* 2D ReactFlow Agent Execution Workflow Canvas + Click-to-Inspect Agent Panel */}
      <AgentWorkflowCanvas incident={incident} isStreaming={isStreaming} />

      {/* Subline & Collapsible Live Terminal Logs (Anveshi run-subline) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-400">
        <span className="font-mono text-[11px]">
          {m
            ? `Finished in ${m.wall_clock_ms} ms · ${m.total_tokens.toLocaleString()} tokens · Seed ${m.seed} · Loop ${incident.current_loop}`
            : `Executing Loop ${incident.current_loop}...`}
        </span>
        <button
          type="button"
          onClick={() => setShowLiveLogs((s) => !s)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-300 text-[11px] font-mono cursor-pointer transition-colors"
        >
          <Terminal className="w-3.5 h-3.5 text-cyan-400" />
          {showLiveLogs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          View live logs ({incident.events.length})
        </button>
      </div>

      {showLiveLogs && (
        <div className="p-3.5 rounded-xl bg-[#050810] border border-white/[0.08] font-mono text-[11px] max-h-56 overflow-y-auto space-y-1">
          {incident.events.map((ev) => (
            <div key={ev.event_id} className="flex items-start gap-3 py-0.5 border-b border-white/[0.03] last:border-0">
              <span className="text-slate-500 shrink-0">{ev.timestamp.slice(11, 19)}Z</span>
              <span className="text-cyan-400 shrink-0">
                [L{ev.loop_number}·{ev.agent}]
              </span>
              <span
                className={
                  ev.event_type === "GUARDRAIL_ALERT"
                    ? "text-rose-300"
                    : ev.event_type === "LOOP_TRIGGERED"
                    ? "text-violet-300"
                    : "text-slate-300"
                }
              >
                {ev.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 5-Tile MetricsBar (Anveshi stat-tile pattern with top color hairline) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          {
            label: "Evidence Retrieved",
            val: metricsData.evidenceCount,
            sub: `${incident.tool_calls.length} read-only calls`,
            icon: <FileText className="w-4 h-4 text-cyan-300" />,
            accent: "stat-tile--cyan",
          },
          {
            label: "Hypotheses Tested",
            val: metricsData.hypothesesCount,
            sub: `${metricsData.verifiedCount} verified`,
            icon: <Activity className="w-4 h-4 text-emerald-300" />,
            accent: "stat-tile--emerald",
          },
          {
            label: "Grounded Claims",
            val: metricsData.groundedClaims,
            sub: `${Math.round((incident.rca?.evidence_coverage ?? 0) * 100)}% pillar coverage`,
            icon: <ShieldCheck className="w-4 h-4 text-emerald-300" />,
            accent: "stat-tile--emerald",
          },
          {
            label: "Conflicts & Injections",
            val: metricsData.conflictsPlusInjections,
            sub: `${incident.guardrails.secrets_redacted_count} secrets masked`,
            icon: <AlertTriangle className="w-4 h-4 text-amber-300" />,
            accent: "stat-tile--amber",
          },
          {
            label: "Runtime & Loops",
            val: m ? `${m.wall_clock_ms}ms` : "running",
            sub: `Loop ${incident.current_loop}/${m?.budget_max_loops ?? 3}`,
            icon: <Clock className="w-4 h-4 text-violet-300" />,
            accent: "stat-tile--violet",
          },
        ].map((tile) => (
          <div key={tile.label} className={`stat-tile ${tile.accent} p-4 rounded-xl panel-surface space-y-1.5`}>
            <div className="flex items-center justify-between">
              <span className="p-1.5 rounded-lg panel-inset">{tile.icon}</span>
              <span className="font-mono text-xl font-bold text-white tabular-nums">{tile.val}</span>
            </div>
            <div className="text-xs font-medium text-slate-200">{tile.label}</div>
            <div className="text-[11px] font-mono text-slate-500">{tile.sub}</div>
          </div>
        ))}
      </div>

      {/* Lower Split Layout (Anveshi run-lower: 1.6fr main + 1fr right sidebar) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Main Tabbed Investigation Hub */}
        <div className={`${subTab === "causal" ? "lg:col-span-12" : "lg:col-span-8"} rounded-xl panel-surface p-5 space-y-4`}>
          <div className="flex flex-wrap gap-1.5 border-b border-white/[0.08] pb-3">
            {[
              { id: "overview", label: "Synthesis Overview" },
              { id: "causal", label: "Causal Graph & RCA" },
              { id: "tools", label: `Tool Calls (${incident.tool_calls.length})` },
              { id: "evidence", label: `Evidence Ledger (${incident.evidence_ledger.length})` },
              { id: "hypotheses", label: `Hypotheses (${incident.hypotheses.length})` },
              { id: "timeline", label: `Time Machine (${incident.timeline.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as typeof subTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                  subTab === t.id
                    ? "bg-cyan-500/20 text-cyan-100 border border-cyan-400/40"
                    : "bg-white/[0.03] text-slate-400 hover:text-slate-200 border border-white/[0.06]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {subTab === "overview" && (
            <div className="space-y-4 text-xs">
              {incident.rca ? (
                <>
                  <div className="p-4 rounded-xl panel-inset space-y-1.5">
                    <div className="font-mono text-[10px] uppercase text-cyan-400">Executive Finding</div>
                    <p className="text-sm font-semibold text-white leading-relaxed">{incident.rca.summary_one_liner}</p>
                    <p className="text-slate-300 leading-relaxed pt-1">{incident.rca.root_cause_description}</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl panel-inset space-y-1">
                      <div className="font-mono text-[10px] uppercase text-slate-400">Alert Symptom</div>
                      <p className="text-slate-200 leading-relaxed">{incident.rca.symptom_description}</p>
                    </div>
                    <div className="p-3.5 rounded-xl panel-inset space-y-1">
                      <div className="font-mono text-[10px] uppercase text-amber-400">
                        Proposed Remediation (NOT APPLIED)
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {incident.remediation?.minimal_change_description}
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-slate-400">Waiting for RCAAgent synthesis...</div>
              )}

              {/* Compact Event Stream Preview */}
              <div className="space-y-2 pt-2">
                <div className="font-mono text-[10px] uppercase text-slate-400">Latest Agent Transitions</div>
                {incident.events.slice(-6).map((ev) => (
                  <div key={ev.event_id} className="p-2.5 rounded-lg panel-inset flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-white/[0.06] font-mono text-[10px] text-cyan-300 shrink-0">
                        L{ev.loop_number}·{ev.agent}
                      </span>
                      <span className="text-slate-200 truncate">{ev.message}</span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">{ev.timestamp.slice(11, 19)}Z</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "tools" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.07] text-slate-400 font-mono text-[11px]">
                    <th className="py-2.5 px-3">Call</th>
                    <th className="py-2.5 px-3">Tool</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3">Latency</th>
                    <th className="py-2.5 px-3">Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {incident.tool_calls.map((tc) => (
                    <tr key={tc.call_id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 font-mono text-cyan-300">{tc.call_id}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-100">{tc.tool_name}</td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-mono text-[10px]">
                          <Lock className="w-2.5 h-2.5" />
                          {tc.access_mode}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">{tc.latency_ms}ms</td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1">
                          {tc.evidence_ids_returned.length ? (
                            tc.evidence_ids_returned.map((eid) => (
                              <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                            ))
                          ) : (
                            <span className="text-slate-500">0</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {subTab === "evidence" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {incident.evidence_ledger.map((ev) => (
                <div
                  key={ev.evidence_id}
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    ev.prompt_injection_detected ? "bg-rose-500/10 border-rose-500/40" : "panel-inset"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                    <span className="font-mono text-[10px] text-slate-500">{ev.source_type}</span>
                  </div>
                  <div className="text-xs font-semibold text-white">{ev.title}</div>
                  <pre className="p-2 rounded bg-[#050810] border border-white/[0.06] font-mono text-[11px] text-slate-300 whitespace-pre-wrap max-h-28 overflow-y-auto">
                    {ev.content}
                  </pre>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-slate-400">
                    <span>{ev.source_ref}</span>
                    {ev.prompt_injection_detected && (
                      <span className="text-rose-300 flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" /> Quarantined
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === "hypotheses" && (
            <div className="space-y-3">
              {incident.hypotheses.map((h) => {
                const pct = Math.round(h.confidence * 100);
                return (
                  <div key={h.hypothesis_id} className="p-4 rounded-xl panel-inset space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-white/[0.06] font-mono font-bold text-cyan-300">
                          {h.hypothesis_id}
                        </span>
                        <span className="font-semibold text-white">{h.title}</span>
                      </div>
                      <span className="font-mono text-slate-200">
                        {h.status} · {pct}%
                      </span>
                    </div>
                    <p className="text-slate-300">{h.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {h.supporting_evidence_ids.map((eid) => (
                        <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                      ))}
                    </div>
                    {h.challenger_notes.map((n, i) => (
                      <div key={i} className="text-[11px] text-amber-200/90">
                        • Challenger: {n}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {subTab === "timeline" && <TimeMachine timeline={incident.timeline} evidenceMap={evidenceMap} />}

          {subTab === "causal" && (
            <div className="space-y-5">
              {!incident.rca ? (
                <div className="p-8 text-center text-xs text-slate-400 rounded-xl panel-inset">
                  Causal Graph & RCA synthesis will populate once VerifierAgent and RCAAgent complete this incident.
                </div>
              ) : (() => {
                const rca = incident.rca;
                const isUncertain = rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN";
                const confPct = Math.round(rca.confidence * 100);
                return (
                  <div className="space-y-5">
                    {/* Symptom vs Root Cause Separation */}
                    <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                      <div
                        className={`p-4 rounded-xl panel-inset border space-y-2 ${
                          isUncertain ? "border-amber-500/40" : "border-rose-500/40"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase tracking-wider border ${
                              isUncertain
                                ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                                : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                            }`}
                          >
                            1 · Underlying Root Cause
                          </span>
                          <span className="font-mono text-[11px] text-slate-300">
                            Origin: {rca.root_cause_component}
                          </span>
                        </div>
                        <p className="text-xs text-white leading-relaxed font-medium">
                          {rca.root_cause_description}
                        </p>
                      </div>

                      <div className="p-4 rounded-xl panel-inset border border-cyan-500/35 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded font-mono text-[10px] uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
                            2 · Downstream Alert Symptom
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            First alerted: {rca.first_affected_component}
                          </span>
                        </div>
                        <p className="text-xs text-slate-200 leading-relaxed">{rca.symptom_description}</p>
                      </div>
                    </div>

                    {/* Uncertainty & Explicit Confidence Formula Breakdown */}
                    <div className="p-4 rounded-xl panel-inset space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-semibold text-white">
                            Uncertainty-Aware Confidence & Coverage Breakdown
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-full border font-mono text-[10px] flex items-center gap-1 ${
                              isUncertain
                                ? "bg-amber-500/15 border-amber-500/40 text-amber-200"
                                : "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                            }`}
                          >
                            {isUncertain ? <HelpCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                            {rca.uncertainty_level.replaceAll("_", " ")}
                          </span>
                        </div>
                        {rca.escalation_recommended && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono">
                            Escalation Recommended
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-white/[0.02] border border-white/[0.06] space-y-1">
                          <div className="text-slate-400">Confidence Score</div>
                          <div className="text-lg font-bold font-mono text-white tabular-nums">{confPct}%</div>
                          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className={`h-full ${isUncertain ? "bg-amber-400" : "bg-emerald-400"}`}
                              style={{ width: `${confPct}%` }}
                            />
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-white/[0.02] border border-white/[0.06] space-y-1">
                          <div className="text-slate-400">Telemetry Pillar Coverage</div>
                          <div className="text-lg font-bold font-mono text-cyan-300 tabular-nums">
                            {Math.round(rca.evidence_coverage * 100)}%
                          </div>
                          <div className="text-[11px] text-slate-500">Logs · Metrics · Exec · Change · Lineage</div>
                        </div>
                        <div className="p-3 rounded-lg bg-white/[0.02] border border-white/[0.06] space-y-1">
                          <div className="text-slate-400">Conflicting Signals</div>
                          <div className="text-lg font-bold font-mono text-rose-300 tabular-nums">
                            {rca.conflicting_evidence_count}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {rca.missing_evidence.length} missing evidence item(s)
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-300">{rca.uncertainty_rationale}</p>

                      {rca.confidence_breakdown && (
                        <div className="p-3 rounded-lg bg-[#050810] border border-white/[0.06] text-[11px] font-mono space-y-1">
                          <div className="text-cyan-300">Formula: {rca.confidence_breakdown.formula}</div>
                          <div className="flex flex-wrap gap-3 text-slate-300">
                            <span>+0.45·H = {rca.confidence_breakdown.base_hypothesis_score}</span>
                            <span>+0.45·Cov = {rca.confidence_breakdown.evidence_coverage_term}</span>
                            <span>-0.15·Conf = -{rca.confidence_breakdown.conflict_penalty}</span>
                            <span>-0.08·Miss = -{rca.confidence_breakdown.missing_source_penalty}</span>
                            <span className="text-white font-semibold">
                              = {rca.confidence_breakdown.final_confidence}
                            </span>
                          </div>
                          {rca.confidence_breakdown.cap_applied && (
                            <div className="text-amber-300">{rca.confidence_breakdown.cap_applied}</div>
                          )}
                        </div>
                      )}

                      {rca.missing_evidence.length > 0 && (
                        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                          <div className="font-mono text-[10px] uppercase text-amber-400 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Explicitly Declared Missing Evidence
                          </div>
                          {rca.missing_evidence.map((m, idx) => (
                            <div key={idx}>• {m}</div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* P0 Dependency Trace & Causal Graph UI (P1) */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-semibold text-white">
                            P0 Dependency Trace & Causal Intelligence Graph
                          </h3>
                          <p className="text-[11px] text-slate-400">
                            Deterministic upstream/downstream P0 trace paired with interactive Dagre lineage graph.
                          </p>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          Blast radius: {rca.blast_radius_components.join(", ") || rca.first_affected_component}
                        </div>
                      </div>
                      {rca.dependency_trace && rca.dependency_trace.causal_paths.length > 0 && (
                        <div className="p-3 rounded-xl panel-inset text-[11px] font-mono space-y-1">
                          <span className="text-cyan-300 uppercase text-[10px]">P0 Traced Causal Paths:</span>
                          <div className="flex flex-wrap gap-2">
                            {rca.dependency_trace.causal_paths.map((path, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-slate-200"
                              >
                                {path.join(" → ")}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      <CausalGraphSvg nodes={rca.causal_nodes} edges={rca.causal_edges} evidenceMap={evidenceMap} />
                    </div>

                    {/* Verifier Evidence-Grounding Audit */}
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-white flex items-center gap-2">
                        <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" />
                        Verifier Evidence-Grounding Audit
                      </h3>
                      <div className="space-y-2">
                        {rca.claim_checks.map((cc, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-xl panel-inset flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-xs"
                          >
                            <div className="flex items-start gap-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[10px] border shrink-0 ${
                                  cc.grounded
                                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                                    : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                                }`}
                              >
                                {cc.verification_status}
                              </span>
                              <span className="text-slate-200 font-medium leading-relaxed">{cc.claim}</span>
                            </div>
                            <div className="flex flex-wrap gap-1 shrink-0">
                              {cc.cited_evidence_ids.map((eid) => (
                                <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Counterfactual Analysis */}
                    {rca.counterfactual && (
                      <div className="p-4 rounded-xl bg-violet-950/20 border border-violet-500/35 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-violet-100 flex items-center gap-2">
                            <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                            Counterfactual Analysis
                          </h3>
                          <span className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 font-mono text-[10px] text-violet-200">
                            ANALYTICAL SIMULATION — NOT PROOF OF CAUSATION
                          </span>
                        </div>
                        <div className="text-xs text-white font-medium">
                          {rca.counterfactual.counterfactual_question}
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">{rca.counterfactual.simulated_outcome}</p>
                        {rca.counterfactual.prevented_components.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-violet-300 font-mono">Simulated SLA-preserved nodes:</span>
                            {rca.counterfactual.prevented_components.map((c) => (
                              <span
                                key={c}
                                className="px-2 py-0.5 rounded bg-violet-500/15 border border-violet-400/30 font-mono text-violet-200"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-violet-300/80">{rca.counterfactual.disclaimer}</div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Right Side Column (Anveshi run-lower__side: Sources + Claims Verification Donut) */}
        <div className={subTab === "causal" ? "lg:col-span-12 grid grid-cols-1 md:grid-cols-2 gap-4 items-start" : "lg:col-span-4 space-y-4"}>
          {/* Card 1: Retrieved Evidence Sources */}
          <div className="p-5 rounded-xl panel-surface space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Evidence Sources ({incident.evidence_ledger.length})
              </h3>
              <button
                type="button"
                onClick={() => setSubTab("evidence")}
                className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
              >
                View all <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="space-y-2.5">
              {incident.evidence_ledger.slice(0, 4).map((ev, idx) => (
                <div key={ev.evidence_id} className="p-2.5 rounded-xl panel-inset flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-5 h-5 rounded-md bg-white/[0.06] font-mono text-[10px] text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">{ev.title}</div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">{ev.source_ref}</div>
                    </div>
                  </div>
                  <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                </div>
              ))}
            </div>
          </div>

          {/* Card 2: Hypotheses & Verification Donut SVG (Anveshi donut-svg pattern) */}
          <div className="p-5 rounded-xl panel-surface space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Verification Breakdown</h3>
              <button
                type="button"
                onClick={() => setSubTab("hypotheses")}
                className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
              >
                Details <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="flex items-center gap-5">
              <div className="relative w-24 h-24 shrink-0">
                <svg viewBox="0 0 100 100" className="w-full h-full">
                  <circle cx="50" cy="50" r="38" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="11" />
                  <circle
                    cx="50"
                    cy="50"
                    r="38"
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="11"
                    strokeDasharray={`${metricsData.donutVer} 239`}
                    strokeDashoffset="0"
                    transform="rotate(-90 50 50)"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="38"
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="11"
                    strokeDasharray={`${metricsData.donutChal} 239`}
                    strokeDashoffset={`-${metricsData.donutVer}`}
                    transform="rotate(-90 50 50)"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="38"
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="11"
                    strokeDasharray={`${metricsData.donutRef} 239`}
                    strokeDashoffset={`-${metricsData.donutVer + metricsData.donutChal}`}
                    transform="rotate(-90 50 50)"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-lg font-bold text-white tabular-nums">
                    {metricsData.hypothesesCount}
                  </span>
                  <span className="text-[9px] font-mono uppercase text-slate-400">Hypotheses</span>
                </div>
              </div>

              <ul className="flex-1 space-y-2 text-xs">
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-300">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    Verified / Supported
                  </span>
                  <span className="font-mono text-emerald-300 tabular-nums">{metricsData.verPct}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-300">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    Challenged / Thin
                  </span>
                  <span className="font-mono text-amber-300 tabular-nums">{metricsData.chalPct}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-300">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    Refuted
                  </span>
                  <span className="font-mono text-rose-300 tabular-nums">{metricsData.refPct}%</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
