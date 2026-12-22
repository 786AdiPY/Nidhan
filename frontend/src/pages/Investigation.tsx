import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Lock,
  RefreshCcw,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import { EvidencePill, SeverityBadge, StatusBadge } from "../components/EvidenceBadge";
import { TimeMachine } from "../components/TimeMachine";

const STAGE_LIST = [
  "DetectionAgent",
  "InvestigationAgent",
  "HypothesisGenerator",
  "ChallengerAgent",
  "VerifierAgent",
  "RCAAgent",
  "RemediationAgent",
  "ApprovalAgent",
];

export function Investigation({
  incident,
  onReplay,
  isStreaming,
}: {
  incident: IncidentRecord | null;
  onReplay: (id: string) => Promise<void>;
  isStreaming: boolean;
}) {
  const [subTab, setSubTab] = useState<"events" | "tools" | "evidence" | "hypotheses" | "timeline">("events");
  const [eventFilter, setEventFilter] = useState<string>("ALL");

  const filteredEvents = useMemo(() => {
    if (!incident) return [];
    if (eventFilter === "ALL") return incident.events;
    if (eventFilter === "STAGES") return incident.events.filter((e) => e.event_type.startsWith("STAGE"));
    if (eventFilter === "TOOLS") return incident.events.filter((e) => e.event_type === "TOOL_CALL");
    if (eventFilter === "EVIDENCE") return incident.events.filter((e) => e.event_type === "EVIDENCE_FOUND");
    if (eventFilter === "GUARDRAILS") return incident.events.filter((e) => e.event_type === "GUARDRAIL_ALERT" || e.event_type === "LOOP_TRIGGERED");
    return incident.events;
  }, [incident, eventFilter]);

  if (!incident) {
    return (
      <div className="p-10 text-center text-sm text-slate-400 rounded-xl panel-surface">
        Select an incident from the Inbox or ingest a new signal to inspect live execution.
      </div>
    );
  }

  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));
  const activeIdx = STAGE_LIST.indexOf(incident.current_agent);
  const m = incident.metrics;

  return (
    <div className="space-y-5">
      {/* Header + Live Run Bar */}
      <div className="p-5 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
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
          <h1 className="text-lg font-bold text-white tracking-tight">{incident.title}</h1>
          <p className="text-xs text-slate-400">{incident.severity_justification || incident.failure_class_name}</p>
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

      {/* Budget Meters Strip */}
      {m && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              label: "Wall-Clock Latency",
              value: `${m.wall_clock_ms} ms`,
              cap: `cap ${m.budget_max_seconds}s`,
              pct: Math.min(100, Math.max(4, (m.wall_clock_ms / (m.budget_max_seconds * 1000)) * 100)),
              color: "bg-cyan-400",
            },
            {
              label: "Token Usage",
              value: m.total_tokens.toLocaleString(),
              cap: `cap ${m.budget_max_tokens.toLocaleString()}`,
              pct: Math.min(100, (m.total_tokens / m.budget_max_tokens) * 100),
              color: "bg-indigo-400",
            },
            {
              label: "Read-Only Tool Calls",
              value: `${m.tool_calls_count} calls`,
              cap: `cap ${m.budget_max_tool_calls}`,
              pct: Math.min(100, (m.tool_calls_count / m.budget_max_tool_calls) * 100),
              color: "bg-emerald-400",
            },
            {
              label: "Investigation Loops",
              value: `Loop ${m.investigation_loops}`,
              cap: `max ${m.budget_max_loops}`,
              pct: Math.min(100, (m.investigation_loops / m.budget_max_loops) * 100),
              color: m.investigation_loops > 1 ? "bg-violet-400" : "bg-cyan-400",
            },
          ].map((b) => (
            <div key={b.label} className="p-3 rounded-xl panel-surface space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>{b.label}</span>
                <span className="font-mono text-[10px] text-slate-500">{b.cap}</span>
              </div>
              <div className="font-mono text-sm font-bold text-white tabular-nums">{b.value}</div>
              <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div className={`h-full rounded-full ${b.color}`} style={{ width: `${b.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 8-Stage Execution Stepper */}
      <div className="p-4 rounded-xl panel-surface">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {STAGE_LIST.map((stage, idx) => {
            const completed =
              incident.status === "PENDING_APPROVAL" ||
              incident.status === "APPROVED" ||
              incident.status === "REJECTED" ||
              idx < activeIdx;
            const current = stage === incident.current_agent && !completed;
            return (
              <div
                key={stage}
                className={`p-2.5 rounded-xl border text-[11px] font-mono transition-all ${
                  current
                    ? "bg-cyan-500/15 border-cyan-400 text-cyan-100 shadow-sm shadow-cyan-500/15"
                    : completed
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "panel-inset text-slate-500"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px]">0{idx + 1}</span>
                  {completed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : current ? (
                    <Cpu className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                  ) : null}
                </div>
                <div className="truncate font-semibold">{stage.replace("Agent", "")}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/[0.07] pb-2.5">
        {[
          { id: "events", label: `Live Event Feed (${incident.events.length})` },
          { id: "tools", label: `Tool Calls (${incident.tool_calls.length})` },
          { id: "evidence", label: `Evidence Ledger (${incident.evidence_ledger.length})` },
          { id: "hypotheses", label: `Hypotheses & Loops (${incident.hypotheses.length})` },
          { id: "timeline", label: `Incident Time Machine (${incident.timeline.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
              subTab === t.id
                ? "bg-cyan-500/20 text-cyan-100 border border-cyan-400/40"
                : "bg-white/[0.03] text-slate-400 hover:text-slate-200 border border-white/[0.06]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Sub-tab content */}
      {subTab === "events" && (
        <div className="rounded-xl panel-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {["ALL", "STAGES", "TOOLS", "EVIDENCE", "GUARDRAILS"].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setEventFilter(f)}
                className={`px-2.5 py-1 rounded-md font-mono text-[10px] cursor-pointer border ${
                  eventFilter === f
                    ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/40"
                    : "bg-white/[0.03] text-slate-400 border-white/[0.06]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
            {filteredEvents.map((ev) => (
              <div
                key={ev.event_id}
                className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  ev.event_type === "LOOP_TRIGGERED"
                    ? "bg-violet-500/10 border-violet-500/40"
                    : ev.event_type === "GUARDRAIL_ALERT"
                    ? "bg-rose-500/10 border-rose-500/40"
                    : "panel-inset"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <span className="px-2 py-0.5 rounded bg-white/[0.06] font-mono text-[10px] text-cyan-300 shrink-0">
                    L{ev.loop_number} · {ev.agent}
                  </span>
                  <div>
                    <span className="font-mono text-[10px] text-slate-400 mr-2">[{ev.event_type}]</span>
                    <span className="text-slate-200">{ev.message}</span>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">{ev.timestamp}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "tools" && (
        <div className="rounded-xl panel-surface overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#080C16] text-slate-400 font-mono text-[11px]">
                <th className="py-3 px-4">Call ID</th>
                <th className="py-3 px-4">Tool</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Latency</th>
                <th className="py-3 px-4">Evidence Returned</th>
                <th className="py-3 px-4">Safety</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {incident.tool_calls.map((tc) => (
                <tr key={tc.call_id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-4 font-mono text-cyan-300">{tc.call_id}</td>
                  <td className="py-3 px-4 font-mono text-slate-100 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-slate-500" />
                    {tc.tool_name}
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-mono text-[10px]">
                      <Lock className="w-2.5 h-2.5" />
                      {tc.access_mode}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-300">{tc.status}</td>
                  <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">{tc.latency_ms} ms</td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap gap-1">
                      {tc.evidence_ids_returned.length ? (
                        tc.evidence_ids_returned.map((eid) => (
                          <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                        ))
                      ) : (
                        <span className="text-slate-500">0 items</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[10px]">
                    {tc.redactions_applied > 0 && (
                      <span className="text-amber-300 mr-2">{tc.redactions_applied} redacted</span>
                    )}
                    {tc.injection_flags > 0 && (
                      <span className="text-rose-300">{tc.injection_flags} injection(s)</span>
                    )}
                    {tc.redactions_applied === 0 && tc.injection_flags === 0 && (
                      <span className="text-slate-500">clean</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "evidence" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {incident.evidence_ledger.map((ev) => (
            <div
              key={ev.evidence_id}
              className={`p-4 rounded-xl border space-y-2 ${
                ev.prompt_injection_detected ? "bg-rose-500/10 border-rose-500/40" : "panel-surface"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                  <span className="font-mono text-[11px] text-slate-400">{ev.source_type}</span>
                </div>
                <span className="font-mono text-[10px] text-slate-500">{ev.timestamp}</span>
              </div>
              <div className="text-sm font-semibold text-white">{ev.title}</div>
              <pre className="p-2.5 rounded-lg panel-inset font-mono text-[11px] text-slate-300 whitespace-pre-wrap max-h-36 overflow-y-auto">
                {ev.content}
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                <span>Ref: {ev.source_ref}</span>
                <div className="flex items-center gap-2">
                  {ev.redacted_count > 0 && (
                    <span className="text-amber-300 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> {ev.redacted_count} secret(s) masked
                    </span>
                  )}
                  {ev.prompt_injection_detected && (
                    <span className="text-rose-300 flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" /> Injection quarantined
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === "hypotheses" && (
        <div className="space-y-3.5">
          {incident.hypotheses.map((h) => {
            const pct = Math.round(h.confidence * 100);
            return (
              <div key={h.hypothesis_id} className="p-5 rounded-xl panel-surface space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded bg-white/[0.06] font-mono text-xs font-bold text-cyan-300">
                      {h.hypothesis_id}
                    </span>
                    <h3 className="text-sm font-semibold text-white">{h.title}</h3>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-xs">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        h.status === "VERIFIED" || h.status === "SUPPORTED"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                          : h.status === "REFUTED"
                          ? "bg-rose-500/15 text-rose-300 border-rose-500/40"
                          : "bg-amber-500/15 text-amber-300 border-amber-500/40"
                      }`}
                    >
                      {h.status}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <span
                          className={`block h-full ${h.status === "REFUTED" ? "bg-rose-400" : "bg-cyan-400"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="text-slate-200 tabular-nums">{pct}%</span>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-300">{h.description}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg panel-inset space-y-1.5">
                    <div className="text-[10px] font-mono uppercase text-emerald-400">Supporting Evidence</div>
                    <div className="flex flex-wrap gap-1">
                      {h.supporting_evidence_ids.length ? (
                        h.supporting_evidence_ids.map((eid) => (
                          <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                        ))
                      ) : (
                        <span className="text-slate-500">None retrieved</span>
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg panel-inset space-y-1.5">
                    <div className="text-[10px] font-mono uppercase text-rose-400">Contradicting Evidence</div>
                    <div className="flex flex-wrap gap-1">
                      {h.contradicting_evidence_ids.length ? (
                        h.contradicting_evidence_ids.map((eid) => (
                          <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                        ))
                      ) : (
                        <span className="text-slate-500">No direct contradictions found</span>
                      )}
                    </div>
                  </div>
                </div>
                {h.challenger_notes.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-500/8 border border-amber-500/25 text-xs text-amber-200 space-y-1">
                    <div className="font-mono text-[10px] uppercase text-amber-400 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      Challenger Agent Notes
                    </div>
                    {h.challenger_notes.map((n, i) => (
                      <div key={i}>• {n}</div>
                    ))}
                  </div>
                )}
                {h.verifier_notes.length > 0 && (
                  <div className="p-3 rounded-lg bg-cyan-500/8 border border-cyan-500/25 text-xs text-cyan-200 space-y-1">
                    <div className="font-mono text-[10px] uppercase text-cyan-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Verifier Agent Audit
                    </div>
                    {h.verifier_notes.map((n, i) => (
                      <div key={i}>• {n}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {subTab === "timeline" && <TimeMachine timeline={incident.timeline} evidenceMap={evidenceMap} />}
    </div>
  );
}
