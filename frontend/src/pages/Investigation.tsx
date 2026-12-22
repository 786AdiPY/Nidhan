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

    const circumference = 2 * Math.PI * 38;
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
      <div className="p-10 text-center text-sm text-[#526580] rounded-xl panel-surface">
        Select an incident from the Inbox or ingest a new signal to inspect live agent execution.
      </div>
    );
  }

  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));
  const m = incident.metrics;

  return (
    <div className="space-y-6">
      {/* Clean Investigation Header */}
      <div className="p-6 rounded-xl panel-surface flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-[#2C4A8F]">{incident.incident_id}</span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            {isStreaming && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#84D8EB]/40 border border-[#4489BE] text-[#162544] text-xs font-mono font-semibold pulse-cyan">
                <Activity className="w-3.5 h-3.5 animate-pulse" />
                LIVE SSE STREAM
              </span>
            )}
            {incident.current_loop > 1 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#2C4A8F]/10 border border-[#2C4A8F]/30 text-[#2C4A8F] text-xs font-mono font-medium">
                <RefreshCcw className="w-3.5 h-3.5" />
                Verifier ↺ Loop {incident.current_loop}
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#162544] tracking-tight leading-snug">
            {incident.title}
          </h1>
          <p className="text-sm text-[#475569]">
            {incident.failure_class_name} · First affected:{" "}
            <span className="font-mono font-semibold text-[#162544]">{incident.first_affected_component}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onReplay(incident.incident_id)}
          className="px-4 py-2 rounded-xl bg-white hover:bg-[#F7F8F0] border border-[#CBD8E6] hover:border-[#4489BE] text-[#2C4A8F] text-[13px] font-semibold flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
        >
          <RefreshCcw className="w-4 h-4" />
          Replay Run
        </button>
      </div>

      {/* Interactive 8-Agent Execution Workflow Canvas */}
      <AgentWorkflowCanvas incident={incident} isStreaming={isStreaming} />

      {/* Quiet Execution Subline & Log Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#526580]">
        <span className="font-mono">
          {m
            ? `Finished in ${m.wall_clock_ms} ms · ${m.total_tokens.toLocaleString()} tokens · Seed ${m.seed} · Loop ${incident.current_loop}`
            : `Executing Loop ${incident.current_loop}...`}
        </span>
        <button
          type="button"
          onClick={() => setShowLiveLogs((s) => !s)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#F7F8F0] border border-[#D5E0EB] text-[#162544] text-xs font-medium cursor-pointer transition-colors"
        >
          <Terminal className="w-3.5 h-3.5 text-[#4489BE]" />
          {showLiveLogs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Execution Logs ({incident.events.length})
        </button>
      </div>

      {showLiveLogs && (
        <div className="p-4 rounded-xl bg-white border border-[#D5E0EB] font-mono text-xs max-h-60 overflow-y-auto space-y-1.5 shadow-2xs">
          {incident.events.map((ev) => (
            <div key={ev.event_id} className="flex items-start gap-3 py-1 border-b border-[#EAEFF5] last:border-0">
              <span className="text-[#64748B] shrink-0">{ev.timestamp.slice(11, 19)}Z</span>
              <span className="text-[#2C4A8F] font-semibold shrink-0">
                [L{ev.loop_number}·{ev.agent}]
              </span>
              <span
                className={
                  ev.event_type === "GUARDRAIL_ALERT"
                    ? "text-rose-700 font-medium"
                    : ev.event_type === "LOOP_TRIGGERED"
                    ? "text-[#2C4A8F] font-medium"
                    : "text-[#334155]"
                }
              >
                {ev.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 5-Tile MetricsBar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {[
          {
            label: "Evidence Retrieved",
            val: metricsData.evidenceCount,
            sub: `${incident.tool_calls.length} read-only calls`,
            icon: <FileText className="w-4 h-4 text-[#4489BE]" />,
            accent: "stat-tile--cyan",
          },
          {
            label: "Hypotheses Tested",
            val: metricsData.hypothesesCount,
            sub: `${metricsData.verifiedCount} verified`,
            icon: <Activity className="w-4 h-4 text-emerald-700" />,
            accent: "stat-tile--emerald",
          },
          {
            label: "Grounded Claims",
            val: metricsData.groundedClaims,
            sub: `${Math.round((incident.rca?.evidence_coverage ?? 0) * 100)}% pillar coverage`,
            icon: <ShieldCheck className="w-4 h-4 text-emerald-700" />,
            accent: "stat-tile--emerald",
          },
          {
            label: "Conflicts & Injections",
            val: metricsData.conflictsPlusInjections,
            sub: `${incident.guardrails.secrets_redacted_count} secrets masked`,
            icon: <AlertTriangle className="w-4 h-4 text-amber-700" />,
            accent: "stat-tile--amber",
          },
          {
            label: "Runtime & Loops",
            val: m ? `${m.wall_clock_ms}ms` : "running",
            sub: `Loop ${incident.current_loop}/${m?.budget_max_loops ?? 3}`,
            icon: <Clock className="w-4 h-4 text-[#2C4A8F]" />,
            accent: "stat-tile--violet",
          },
        ].map((tile) => (
          <div key={tile.label} className={`stat-tile ${tile.accent} p-4 rounded-xl panel-surface space-y-2`}>
            <div className="flex items-center justify-between">
              <span className="p-2 rounded-lg panel-inset">{tile.icon}</span>
              <span className="font-mono text-2xl font-bold text-[#162544] tabular-nums">{tile.val}</span>
            </div>
            <div className="text-[13px] font-semibold text-[#162544]">{tile.label}</div>
            <div className="text-xs font-mono text-[#64748B]">{tile.sub}</div>
          </div>
        ))}
      </div>

      {/* Lower Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div
          className={`${subTab === "causal" ? "lg:col-span-12" : "lg:col-span-8"} rounded-xl panel-surface p-6 space-y-5`}
        >
          <div className="flex flex-wrap gap-2 border-b border-[#E2E8F0] pb-4">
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
                className={`px-3.5 py-2 rounded-xl text-[13px] font-medium cursor-pointer transition-all ${
                  subTab === t.id
                    ? "bg-[#2C4A8F] text-white shadow-2xs"
                    : "bg-[#F7F8F0] text-[#475569] hover:text-[#162544] border border-[#DCE5EE]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {subTab === "overview" && (
            <div className="space-y-5">
              {incident.rca ? (
                <>
                  <div className="p-5 rounded-xl panel-inset space-y-2">
                    <div className="font-mono text-xs uppercase font-bold text-[#2C4A8F]">Executive Finding</div>
                    <p className="text-base font-bold text-[#162544] leading-relaxed">
                      {incident.rca.summary_one_liner}
                    </p>
                    <p className="text-sm text-[#334155] leading-relaxed pt-1">
                      {incident.rca.root_cause_description}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl panel-inset space-y-1.5">
                      <div className="font-mono text-xs uppercase font-semibold text-[#526580]">Alert Symptom</div>
                      <p className="text-[13px] text-[#334155] leading-relaxed">{incident.rca.symptom_description}</p>
                    </div>
                    <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                      <div className="font-mono text-xs uppercase font-semibold text-amber-800">
                        Proposed Remediation (NOT APPLIED)
                      </div>
                      <p className="text-[13px] text-[#162544] leading-relaxed">
                        {incident.remediation?.minimal_change_description}
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-sm text-[#526580]">Waiting for RCAAgent synthesis...</div>
              )}

              <div className="space-y-2.5 pt-2">
                <div className="font-mono text-xs uppercase font-semibold text-[#526580]">Latest Agent Transitions</div>
                {incident.events.slice(-6).map((ev) => (
                  <div
                    key={ev.event_id}
                    className="px-3.5 py-2.5 rounded-xl panel-inset flex items-center justify-between gap-3 text-[13px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#DCE5EE] font-mono text-xs font-semibold text-[#2C4A8F] shrink-0">
                        L{ev.loop_number}·{ev.agent}
                      </span>
                      <span className="text-[#162544] truncate">{ev.message}</span>
                    </div>
                    <span className="font-mono text-xs text-[#64748B] shrink-0">{ev.timestamp.slice(11, 19)}Z</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "tools" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#526580] font-semibold text-xs uppercase tracking-wide">
                    <th className="py-3 px-4">Call</th>
                    <th className="py-3 px-4">Tool</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4">Latency</th>
                    <th className="py-3 px-4">Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEFF5]">
                  {incident.tool_calls.map((tc) => (
                    <tr key={tc.call_id} className="hover:bg-[#F7F8F0]">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#2C4A8F]">{tc.call_id}</td>
                      <td className="py-3 px-4 font-mono font-medium text-[#162544]">{tc.tool_name}</td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-xs">
                          <Lock className="w-3 h-3" />
                          {tc.access_mode}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#475569] tabular-nums">{tc.latency_ms}ms</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {tc.evidence_ids_returned.length ? (
                            tc.evidence_ids_returned.map((eid) => (
                              <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                            ))
                          ) : (
                            <span className="text-[#94A3B8]">0</span>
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {incident.evidence_ledger.map((ev) => (
                <div
                  key={ev.evidence_id}
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    ev.prompt_injection_detected ? "bg-rose-50 border-rose-200" : "panel-inset"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                    <span className="font-mono text-xs text-[#64748B]">{ev.source_type}</span>
                  </div>
                  <div className="text-sm font-semibold text-[#162544]">{ev.title}</div>
                  <pre className="p-3 rounded-lg bg-white border border-[#DCE5EE] font-mono text-xs text-[#334155] whitespace-pre-wrap max-h-32 overflow-y-auto leading-relaxed">
                    {ev.content}
                  </pre>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-mono text-[#526580]">
                    <span>{ev.source_ref}</span>
                    {ev.prompt_injection_detected && (
                      <span className="text-rose-700 font-semibold flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" /> Quarantined
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === "hypotheses" && (
            <div className="space-y-4">
              {incident.hypotheses.map((h) => {
                const pct = Math.round(h.confidence * 100);
                return (
                  <div key={h.hypothesis_id} className="p-5 rounded-xl panel-inset space-y-3 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#DCE5EE] font-mono font-bold text-[#2C4A8F]">
                          {h.hypothesis_id}
                        </span>
                        <span className="font-semibold text-[#162544] text-sm">{h.title}</span>
                      </div>
                      <span className="font-mono font-semibold text-[#334155]">
                        {h.status} · {pct}%
                      </span>
                    </div>
                    <p className="text-[#334155] leading-relaxed">{h.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {h.supporting_evidence_ids.map((eid) => (
                        <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                      ))}
                    </div>
                    {h.challenger_notes.map((n, i) => (
                      <div key={i} className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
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
            <div className="space-y-6">
              {!incident.rca ? (
                <div className="p-8 text-center text-sm text-[#526580] rounded-xl panel-inset">
                  Causal Graph & RCA synthesis will populate once VerifierAgent and RCAAgent complete this incident.
                </div>
              ) : (() => {
                const rca = incident.rca;
                const isUncertain = rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN";
                const confPct = Math.round(rca.confidence * 100);
                return (
                  <div className="space-y-6">
                    {/* Symptom vs Root Cause Separation */}
                    <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                      <div
                        className={`p-5 rounded-xl border space-y-2 ${
                          isUncertain ? "bg-amber-50/70 border-amber-300" : "bg-rose-50/60 border-rose-200"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-md font-mono text-xs font-bold uppercase border ${
                              isUncertain
                                ? "bg-amber-100 text-amber-900 border-amber-300"
                                : "bg-rose-100 text-rose-900 border-rose-200"
                            }`}
                          >
                            1 · Underlying Root Cause
                          </span>
                          <span className="font-mono text-xs font-semibold text-[#334155]">
                            Origin: {rca.root_cause_component}
                          </span>
                        </div>
                        <p className="text-sm text-[#162544] leading-relaxed font-medium">
                          {rca.root_cause_description}
                        </p>
                      </div>

                      <div className="p-5 rounded-xl bg-[#84D8EB]/15 border border-[#4489BE]/35 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2.5 py-0.5 rounded-md font-mono text-xs font-bold uppercase bg-white text-[#2C4A8F] border border-[#4489BE]/40">
                            2 · Downstream Alert Symptom
                          </span>
                          <span className="font-mono text-xs font-semibold text-[#475569]">
                            First alerted: {rca.first_affected_component}
                          </span>
                        </div>
                        <p className="text-sm text-[#162544] leading-relaxed">{rca.symptom_description}</p>
                      </div>
                    </div>

                    {/* Uncertainty & Confidence Formula Breakdown */}
                    <div className="p-5 rounded-xl panel-inset space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-sm font-bold text-[#162544]">
                            Confidence & Evidence Coverage Breakdown
                          </h3>
                          <span
                            className={`px-2.5 py-0.5 rounded-full border font-mono text-xs font-semibold flex items-center gap-1.5 ${
                              isUncertain
                                ? "bg-amber-100 border-amber-300 text-amber-900"
                                : "bg-emerald-50 border-emerald-200 text-emerald-800"
                            }`}
                          >
                            {isUncertain ? <HelpCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                            {rca.uncertainty_level.replaceAll("_", " ")}
                          </span>
                        </div>
                        {rca.escalation_recommended && (
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-mono font-semibold">
                            Escalation Recommended
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[13px]">
                        <div className="p-4 rounded-xl bg-white border border-[#DCE5EE] space-y-1.5">
                          <div className="text-[#526580] font-medium">Confidence Score</div>
                          <div className="text-2xl font-bold font-mono text-[#162544] tabular-nums">{confPct}%</div>
                          <div className="h-2 rounded-full bg-[#EAEAD8] overflow-hidden">
                            <div
                              className={`h-full ${isUncertain ? "bg-amber-500" : "bg-emerald-600"}`}
                              style={{ width: `${confPct}%` }}
                            />
                          </div>
                        </div>
                        <div className="p-4 rounded-xl bg-white border border-[#DCE5EE] space-y-1.5">
                          <div className="text-[#526580] font-medium">Telemetry Pillar Coverage</div>
                          <div className="text-2xl font-bold font-mono text-[#2C4A8F] tabular-nums">
                            {Math.round(rca.evidence_coverage * 100)}%
                          </div>
                          <div className="text-xs text-[#64748B]">Logs · Metrics · Exec · Change · Lineage</div>
                        </div>
                        <div className="p-4 rounded-xl bg-white border border-[#DCE5EE] space-y-1.5">
                          <div className="text-[#526580] font-medium">Conflicting Signals</div>
                          <div className="text-2xl font-bold font-mono text-rose-700 tabular-nums">
                            {rca.conflicting_evidence_count}
                          </div>
                          <div className="text-xs text-[#64748B]">
                            {rca.missing_evidence.length} missing evidence item(s)
                          </div>
                        </div>
                      </div>

                      <p className="text-[13px] text-[#334155] leading-relaxed">{rca.uncertainty_rationale}</p>

                      {rca.confidence_breakdown && (
                        <div className="p-3.5 rounded-xl bg-white border border-[#DCE5EE] text-xs font-mono space-y-1.5">
                          <div className="text-[#2C4A8F] font-semibold">Formula: {rca.confidence_breakdown.formula}</div>
                          <div className="flex flex-wrap gap-4 text-[#334155]">
                            <span>+0.45·H = {rca.confidence_breakdown.base_hypothesis_score}</span>
                            <span>+0.45·Cov = {rca.confidence_breakdown.evidence_coverage_term}</span>
                            <span>-0.15·Conf = -{rca.confidence_breakdown.conflict_penalty}</span>
                            <span>-0.08·Miss = -{rca.confidence_breakdown.missing_source_penalty}</span>
                            <span className="text-[#162544] font-bold">
                              = {rca.confidence_breakdown.final_confidence}
                            </span>
                          </div>
                          {rca.confidence_breakdown.cap_applied && (
                            <div className="text-amber-800 font-medium">{rca.confidence_breakdown.cap_applied}</div>
                          )}
                        </div>
                      )}

                      {rca.missing_evidence.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                          <div className="font-mono font-bold uppercase text-amber-800 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4" />
                            Explicitly Declared Missing Evidence
                          </div>
                          {rca.missing_evidence.map((m, idx) => (
                            <div key={idx}>• {m}</div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* P0 Dependency Trace & Causal Graph */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-[#162544]">
                            P0 Dependency Trace & Causal Intelligence Graph
                          </h3>
                          <p className="text-xs text-[#526580]">
                            Deterministic upstream/downstream lineage paired with interactive Dagre causal graph.
                          </p>
                        </div>
                        <div className="text-xs font-mono text-[#475569]">
                          Blast radius: {rca.blast_radius_components.join(", ") || rca.first_affected_component}
                        </div>
                      </div>
                      {rca.dependency_trace && rca.dependency_trace.causal_paths.length > 0 && (
                        <div className="p-3.5 rounded-xl panel-inset text-xs font-mono space-y-1.5">
                          <span className="text-[#2C4A8F] font-bold uppercase">P0 Traced Causal Paths:</span>
                          <div className="flex flex-wrap gap-2">
                            {rca.dependency_trace.causal_paths.map((path, i) => (
                              <span
                                key={i}
                                className="px-2.5 py-1 rounded-lg bg-white border border-[#DCE5EE] text-[#162544] font-medium"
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
                    <div className="space-y-3">
                      <h3 className="text-sm font-bold text-[#162544] flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-emerald-700" />
                        Verifier Evidence-Grounding Audit
                      </h3>
                      <div className="space-y-2.5">
                        {rca.claim_checks.map((cc, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl panel-inset flex flex-col md:flex-row md:items-center justify-between gap-3 text-[13px]"
                          >
                            <div className="flex items-start gap-2.5">
                              <span
                                className={`px-2 py-0.5 rounded-md font-mono text-xs font-semibold border shrink-0 ${
                                  cc.grounded
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                    : "bg-rose-50 text-rose-800 border-rose-200"
                                }`}
                              >
                                {cc.verification_status}
                              </span>
                              <span className="text-[#162544] font-medium leading-relaxed">{cc.claim}</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5 shrink-0">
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
                      <div className="p-5 rounded-xl bg-[#F4F7FC] border border-[#2C4A8F]/25 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#2C4A8F] flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-[#4489BE]" />
                            Counterfactual Analysis
                          </h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#C8D8E8] font-mono text-[11px] font-semibold text-[#2C4A8F]">
                            ANALYTICAL SIMULATION — NOT PROOF
                          </span>
                        </div>
                        <div className="text-sm text-[#162544] font-semibold">
                          {rca.counterfactual.counterfactual_question}
                        </div>
                        <p className="text-[13px] text-[#334155] leading-relaxed">
                          {rca.counterfactual.simulated_outcome}
                        </p>
                        {rca.counterfactual.prevented_components.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="text-[#2C4A8F] font-mono font-semibold">Simulated SLA-preserved nodes:</span>
                            {rca.counterfactual.prevented_components.map((c) => (
                              <span
                                key={c}
                                className="px-2 py-0.5 rounded-md bg-white border border-[#C8D8E8] font-mono text-[#162544]"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="text-xs font-mono text-[#526580]">{rca.counterfactual.disclaimer}</div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Right Side Column */}
        <div
          className={
            subTab === "causal"
              ? "lg:col-span-12 grid grid-cols-1 md:grid-cols-2 gap-5 items-start"
              : "lg:col-span-4 space-y-5"
          }
        >
          {/* Card 1: Retrieved Evidence Sources */}
          <div className="p-5 rounded-xl panel-surface space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#162544]">
                Evidence Sources ({incident.evidence_ledger.length})
              </h3>
              <button
                type="button"
                onClick={() => setSubTab("evidence")}
                className="text-xs font-semibold text-[#2C4A8F] hover:text-[#4489BE] flex items-center gap-1 cursor-pointer"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {incident.evidence_ledger.slice(0, 4).map((ev, idx) => (
                <div key={ev.evidence_id} className="p-3 rounded-xl panel-inset flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-md bg-white border border-[#DCE5EE] font-mono text-xs font-semibold text-[#2C4A8F] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[#162544] truncate">{ev.title}</div>
                      <div className="text-xs font-mono text-[#64748B] truncate">{ev.source_ref}</div>
                    </div>
                  </div>
                  <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                </div>
              ))}
            </div>
          </div>

          {/* Card 2: Verification Breakdown Donut SVG */}
          <div className="p-5 rounded-xl panel-surface space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#162544]">Verification Breakdown</h3>
              <button
                type="button"
                onClick={() => setSubTab("hypotheses")}
                className="text-xs font-semibold text-[#2C4A8F] hover:text-[#4489BE] flex items-center gap-1 cursor-pointer"
              >
                Details <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-5">
              <div className="relative w-24 h-24 shrink-0">
                <svg viewBox="0 0 100 100" className="w-full h-full">
                  <circle cx="50" cy="50" r="38" fill="none" stroke="#EAEFF5" strokeWidth="11" />
                  <circle
                    cx="50"
                    cy="50"
                    r="38"
                    fill="none"
                    stroke="#059669"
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
                    stroke="#D97706"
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
                    stroke="#DC2626"
                    strokeWidth="11"
                    strokeDasharray={`${metricsData.donutRef} 239`}
                    strokeDashoffset={`-${metricsData.donutVer + metricsData.donutChal}`}
                    transform="rotate(-90 50 50)"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-lg font-bold text-[#162544] tabular-nums">
                    {metricsData.hypothesesCount}
                  </span>
                  <span className="text-[10px] font-mono uppercase text-[#64748B]">Hypotheses</span>
                </div>
              </div>

              <ul className="flex-1 space-y-2 text-[13px]">
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-[#334155]">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                    Verified / Supported
                  </span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">{metricsData.verPct}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-[#334155]">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    Challenged / Thin
                  </span>
                  <span className="font-mono font-semibold text-amber-700 tabular-nums">{metricsData.chalPct}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-[#334155]">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                    Refuted
                  </span>
                  <span className="font-mono font-semibold text-rose-700 tabular-nums">{metricsData.refPct}%</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
