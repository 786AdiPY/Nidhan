import React, { useMemo, useState } from "react";
import { AlertCircle, Clock, GitCommit, PlayCircle, ShieldAlert, TrendingUp } from "lucide-react";
import type { EvidenceItem, TimelineEvent } from "../types";
import { EvidencePill } from "./EvidenceBadge";

const EVENT_ICON: Record<TimelineEvent["event_type"], React.ReactNode> = {
  CHANGE: <GitCommit className="w-4 h-4 text-amber-400" />,
  ALERT: <AlertCircle className="w-4 h-4 text-rose-400" />,
  FAILURE: <AlertCircle className="w-4 h-4 text-rose-400" />,
  METRIC_ANOMALY: <TrendingUp className="w-4 h-4 text-cyan-400" />,
  EXECUTION: <PlayCircle className="w-4 h-4 text-indigo-400" />,
  AGENT_ACTION: <Clock className="w-4 h-4 text-emerald-400" />,
  SECURITY_FLAG: <ShieldAlert className="w-4 h-4 text-rose-400" />,
};

const EVENT_COLOR: Record<TimelineEvent["event_type"], string> = {
  CHANGE: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  ALERT: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  FAILURE: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  METRIC_ANOMALY: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  EXECUTION: "border-indigo-500/40 bg-indigo-500/10 text-indigo-300",
  AGENT_ACTION: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  SECURITY_FLAG: "border-rose-500/50 bg-rose-500/15 text-rose-200",
};

export function TimeMachine({
  timeline,
  evidenceMap,
}: {
  timeline: TimelineEvent[];
  evidenceMap: Record<string, EvidenceItem>;
}) {
  const [filter, setFilter] = useState<string>("ALL");

  const typesPresent = useMemo(() => Array.from(new Set(timeline.map((t) => t.event_type))), [timeline]);

  const filtered = useMemo(
    () => (filter === "ALL" ? timeline : timeline.filter((t) => t.event_type === filter)),
    [timeline, filter]
  );

  const deltaSummary = useMemo(() => {
    const firstChange = timeline.find((t) => t.event_type === "CHANGE");
    const lastAlert = [...timeline].reverse().find((t) => t.event_type === "ALERT");
    if (!firstChange || !lastAlert) return null;
    const t0 = Date.parse(firstChange.timestamp);
    const t1 = Date.parse(lastAlert.timestamp);
    if (Number.isNaN(t0) || Number.isNaN(t1)) return null;
    const mins = Math.round((t1 - t0) / 60000);
    return {
      from: firstChange.component,
      to: lastAlert.component,
      minutes: mins,
    };
  }, [timeline]);

  if (!timeline.length) {
    return (
      <div className="p-6 text-center text-sm text-slate-400 rounded-xl panel-inset">
        Timeline events will appear once InvestigationAgent retrieves timestamped telemetry.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilter("ALL")}
            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] cursor-pointer border ${
              filter === "ALL"
                ? "bg-cyan-500/15 text-cyan-200 border-cyan-400/40"
                : "bg-white/[0.03] text-slate-400 border-white/[0.06] hover:text-slate-200"
            }`}
          >
            ALL ({timeline.length})
          </button>
          {typesPresent.map((tp) => (
            <button
              key={tp}
              type="button"
              onClick={() => setFilter(tp)}
              className={`px-2.5 py-1 rounded-lg font-mono text-[11px] cursor-pointer border ${
                filter === tp
                  ? "bg-cyan-500/15 text-cyan-200 border-cyan-400/40"
                  : "bg-white/[0.03] text-slate-400 border-white/[0.06] hover:text-slate-200"
              }`}
            >
              {tp}
            </button>
          ))}
        </div>

        {deltaSummary && (
          <div className="px-3 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 font-mono text-[11px] text-amber-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>
              Propagation window ({deltaSummary.from} → {deltaSummary.to}):{" "}
              <strong>{deltaSummary.minutes >= 0 ? `+${deltaSummary.minutes}m` : `${deltaSummary.minutes}m`}</strong>
            </span>
          </div>
        )}
      </div>

      <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-gradient-to-b before:from-amber-500/40 before:via-cyan-500/40 before:to-rose-500/40">
        {filtered.map((ev, idx) => (
          <div key={`${ev.timestamp}-${idx}`} className="relative">
            <span className="absolute -left-[22px] top-3.5 w-4 h-4 rounded-full bg-[#060911] border border-white/20 flex items-center justify-center">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
            </span>
            <div className="p-3.5 rounded-xl panel-inset hover:border-white/15 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  {EVENT_ICON[ev.event_type]}
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${EVENT_COLOR[ev.event_type]}`}>
                    {ev.event_type}
                  </span>
                  <span className="font-mono text-xs font-semibold text-white">{ev.component}</span>
                </div>
                <div className="flex items-center gap-2">
                  {ev.evidence_id && <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />}
                  <span className="font-mono text-[11px] text-slate-400">{ev.timestamp}</span>
                </div>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{ev.summary}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
