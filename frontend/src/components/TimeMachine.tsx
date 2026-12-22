import React from "react";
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
  if (!timeline.length) {
    return (
      <div className="p-6 text-center text-sm text-slate-400 border border-slate-800 rounded-xl bg-[#0B111D]">
        Timeline events will appear once InvestigationAgent retrieves timestamped telemetry.
      </div>
    );
  }

  return (
    <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-slate-800">
      {timeline.map((ev, idx) => (
        <div key={`${ev.timestamp}-${idx}`} className="relative">
          <span className="absolute -left-[22px] top-3 w-4 h-4 rounded-full bg-[#090D16] border border-slate-700 flex items-center justify-center">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
          </span>
          <div className="p-3.5 rounded-xl bg-[#0B111D] border border-slate-800/90 hover:border-slate-700 transition-colors">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                {EVENT_ICON[ev.event_type]}
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${EVENT_COLOR[ev.event_type]}`}>
                  {ev.event_type}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-200">{ev.component}</span>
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
  );
}
