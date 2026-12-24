import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, Loader2, Lock, MinusCircle, ShieldAlert, XCircle } from "lucide-react";
import type { AgentEvent, IncidentRecord } from "../types";
import { EvidencePill } from "./EvidenceBadge";
import { describeTokens, formatDuration, hypothesisBucket, isTerminal, locatorOf, runStateLabel } from "../lib/report";

/** Level 01 agents, in workflow order. Remediation/Approval are Level 02 and intentionally not tracked here. */
const AGENTS: Array<{ key: string; label: string; role: string }> = [
  { key: "DetectionAgent", label: "Detection", role: "Correlate abnormal signals" },
  { key: "InvestigationAgent", label: "Investigation", role: "Retrieve evidence (read-only tools)" },
  { key: "HypothesisGenerator", label: "Hypotheses", role: "Generate & rank root causes" },
  { key: "ChallengerAgent", label: "Challenger", role: "Seek counter-evidence" },
  { key: "VerifierAgent", label: "Verifier", role: "Check claims against evidence" },
  { key: "RCAAgent", label: "Diagnosis", role: "Synthesize final diagnosis" },
];

type AgentState = "completed" | "running" | "pending" | "skipped";

function agentStates(inc: IncidentRecord): Record<string, AgentState> {
  const terminal = isTerminal(inc.status);
  const seen = new Set(inc.events.map((e) => e.agent));
  const out: Record<string, AgentState> = {};
  for (const a of AGENTS) {
    if (!terminal && inc.current_agent === a.key) out[a.key] = "running";
    else if (seen.has(a.key)) out[a.key] = "completed";
    else out[a.key] = terminal ? "skipped" : "pending";
  }
  return out;
}

const EVENT_TONE: Record<string, string> = {
  ERROR: "text-rose-400",
  GUARDRAIL_ALERT: "text-amber-500",
  LOOP_TRIGGERED: "text-accent-soft",
};

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="p-4 rounded-xl panel-surface min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-mute-3">{label}</div>
      <div className="mt-1.5 font-mono text-xl font-semibold text-strong tabular-nums truncate">{value}</div>
      {note && <div className="mt-1 text-[11px] leading-snug text-mute-2">{note}</div>}
    </div>
  );
}

function argSummary(args: Record<string, unknown>): string {
  const s = Object.entries(args)
    .filter(([, v]) => v !== "" && v !== null && v !== undefined)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(" ");
  return s.length > 90 ? `${s.slice(0, 89)}…` : s;
}

export function LiveExecution({
  incident,
  live,
  compact = false,
}: {
  incident: IncidentRecord;
  /** True while the SSE stream is attached. */
  live: boolean;
  compact?: boolean;
}) {
  const terminal = isTerminal(incident.status);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<"activity" | "tools" | "evidence" | "hypotheses">("activity");

  useEffect(() => {
    if (terminal) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [terminal]);

  const states = useMemo(() => agentStates(incident), [incident]);
  const evidenceMap = useMemo(
    () => Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e])),
    [incident.evidence_ledger]
  );
  const m = incident.metrics;
  const tokens = describeTokens(m);
  const startMs = Date.parse(incident.created_at);
  const runtime = m && terminal ? m.wall_clock_ms : Number.isFinite(startMs) ? Math.max(0, now - startMs) : NaN;
  const activeAgent = AGENTS.find((a) => states[a.key] === "running");
  const events: AgentEvent[] = incident.events;

  const tabs = [
    { id: "activity", label: "Activity", count: events.length },
    { id: "tools", label: "Tool calls", count: incident.tool_calls.length },
    { id: "evidence", label: "Evidence", count: incident.evidence_ledger.length },
    { id: "hypotheses", label: "Hypotheses", count: incident.hypotheses.length },
  ] as const;

  return (
    <div className="space-y-5">
      {/* Status strip */}
      <div className="p-4 rounded-xl panel-surface flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2.5">
          {incident.status === "FAILED" ? (
            <XCircle className="w-5 h-5 text-rose-400" />
          ) : terminal ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          ) : (
            <Loader2 className="w-5 h-5 text-accent animate-spin" />
          )}
          <div>
            <div className="text-sm font-semibold text-ink">{runStateLabel(incident.status)}</div>
            <div className="text-xs text-mute-2">
              {terminal
                ? "Investigation finished"
                : activeAgent
                ? `Active agent: ${activeAgent.label}`
                : "Preparing next stage…"}
              {incident.current_loop > 1 && ` · verification loop ${incident.current_loop}`}
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs font-mono text-mute-2">
          <Lock className="w-3.5 h-3.5" />
          read-only
          {live && (
            <span className="ml-2 inline-flex items-center gap-1.5 text-accent-soft">
              <span className="size-1.5 rounded-full bg-accent animate-pulse" />
              streaming
            </span>
          )}
        </div>
      </div>

      {/* Agent progress */}
      <ol className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {AGENTS.map((a, i) => {
          const st = states[a.key];
          return (
            <li
              key={a.key}
              className={`p-3.5 rounded-xl border transition-colors ${
                st === "running" ? "border-accent/60 bg-accent/5" : "border-line panel-inset"
              } ${st === "skipped" ? "opacity-60" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-mute-3">0{i + 1}</span>
                {st === "completed" && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                {st === "running" && <Loader2 className="w-4 h-4 text-accent animate-spin" />}
                {st === "pending" && <Circle className="w-4 h-4 text-mute-3" />}
                {st === "skipped" && <MinusCircle className="w-4 h-4 text-mute-3" />}
              </div>
              <div className="mt-2 text-[13px] font-semibold text-ink">{a.label}</div>
              <div className="text-[11px] leading-snug text-mute-2">{a.role}</div>
              <div className="mt-1.5 text-[10px] font-mono uppercase tracking-wider text-mute-3">
                {st === "skipped" ? "not needed" : st}
              </div>
            </li>
          );
        })}
      </ol>

      {/* Honest metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Runtime" value={formatDuration(runtime)} note={terminal ? "Measured wall clock" : "Elapsed so far"} />
        <Stat label="LLM tokens" value={tokens.value} note={tokens.note} />
        <Stat label="Tool calls" value={incident.tool_calls.length} note="Counted from the trace" />
        <Stat label="Evidence" value={incident.evidence_ledger.length} note="Items in the ledger" />
        <Stat label="Hypotheses" value={incident.hypotheses.length} note={`${incident.hypotheses.filter((h) => hypothesisBucket(h.status) === "supported").length} supported`} />
      </div>

      {/* Detail tabs */}
      <div className="rounded-xl panel-surface">
        <div className="flex flex-wrap gap-1 p-2 border-b border-line">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[13px] font-medium cursor-pointer transition-colors ${
                tab === t.id ? "bg-ink text-canvas" : "text-mute hover:text-ink hover:bg-hover"
              }`}
            >
              {t.label} <span className="font-mono text-[11px] opacity-70">{t.count}</span>
            </button>
          ))}
        </div>

        <div className={`p-4 overflow-y-auto ${compact ? "max-h-72" : "max-h-[28rem]"}`} aria-live={tab === "activity" ? "polite" : undefined}>
          {tab === "activity" &&
            (events.length === 0 ? (
              <p className="text-sm text-mute-2">Waiting for the first backend event…</p>
            ) : (
              <ul className="space-y-0.5 font-mono text-xs">
                {events.map((ev) => (
                  <li key={ev.event_id} className="flex items-start gap-3 py-1.5 border-b border-line-soft last:border-0">
                    <span className="text-mute-3 shrink-0 tabular-nums">{ev.timestamp.slice(11, 19)}</span>
                    <span className="text-accent-soft font-semibold shrink-0 w-32 truncate">{ev.agent}</span>
                    <span className="shrink-0 w-28 truncate text-mute-3">{ev.event_type}</span>
                    <span className={EVENT_TONE[ev.event_type] ?? "text-ink-2"}>{ev.message}</span>
                  </li>
                ))}
              </ul>
            ))}

          {tab === "tools" &&
            (incident.tool_calls.length === 0 ? (
              <p className="text-sm text-mute-2">No tool calls yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="text-mute-2 text-[11px] uppercase tracking-wide">
                      <th className="py-2 pr-4">Time</th>
                      <th className="py-2 pr-4">Agent</th>
                      <th className="py-2 pr-4">Tool</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Latency</th>
                      <th className="py-2">Returned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {incident.tool_calls.map((tc) => (
                      <tr key={tc.call_id} className="align-top">
                        <td className="py-2.5 pr-4 font-mono text-xs text-mute-3 tabular-nums">{tc.timestamp.slice(11, 19)}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-mute">{tc.agent}</td>
                        <td className="py-2.5 pr-4">
                          <div className="font-mono font-medium text-ink">{tc.tool_name}</div>
                          <div className="font-mono text-[11px] text-mute-3 break-all">{argSummary(tc.arguments)}</div>
                          {tc.summary && <div className="mt-0.5 text-xs text-mute-2">{tc.summary}</div>}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`font-mono text-xs font-semibold ${
                              tc.status === "SUCCESS" ? "text-emerald-500" : tc.status === "EMPTY" ? "text-mute-2" : "text-rose-400"
                            }`}
                          >
                            {tc.status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-mute tabular-nums">{Math.round(tc.latency_ms)} ms</td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {tc.evidence_ids_returned.length ? (
                              tc.evidence_ids_returned.map((id) => <EvidencePill key={id} evidenceId={id} evidenceMap={evidenceMap} />)
                            ) : (
                              <span className="text-faint">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {tab === "evidence" &&
            (incident.evidence_ledger.length === 0 ? (
              <p className="text-sm text-mute-2">No evidence retrieved yet.</p>
            ) : (
              <ul className="space-y-2">
                {incident.evidence_ledger.map((ev) => (
                  <li key={ev.evidence_id} className="p-3 rounded-lg panel-inset flex flex-wrap items-start gap-x-4 gap-y-1.5">
                    <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-ink">{ev.title}</div>
                      <div className="font-mono text-[11px] text-mute-3 break-all">
                        {ev.source_type} · {ev.source_ref} · {locatorOf(ev)}
                      </div>
                    </div>
                    {ev.prompt_injection_detected && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-500 font-medium">
                        <ShieldAlert className="w-3.5 h-3.5" /> treated as data, quarantined
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ))}

          {tab === "hypotheses" &&
            (incident.hypotheses.length === 0 ? (
              <p className="text-sm text-mute-2">No hypotheses generated yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {incident.hypotheses.map((h) => (
                  <li key={h.hypothesis_id} className="p-3.5 rounded-lg panel-inset space-y-1.5 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-bold text-accent-soft">{h.hypothesis_id}</span>
                        <span className="font-semibold text-ink">{h.title}</span>
                      </div>
                      <span className="font-mono text-xs text-ink-2">
                        {h.status} · {Math.round(h.confidence * 100)}%
                      </span>
                    </div>
                    {[...h.challenger_notes.map((n) => ["Challenge", n]), ...h.verifier_notes.map((n) => ["Verified", n])].map(([k, n], i) => (
                      <div key={i} className="text-xs text-mute">
                        <span className="font-semibold text-mute-2">{k}:</span> {n}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            ))}
        </div>
      </div>
    </div>
  );
}
