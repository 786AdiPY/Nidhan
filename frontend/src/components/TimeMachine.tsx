import React, { useMemo, useState } from "react";
import { AlertCircle, Clock, GitCommit, PlayCircle, ShieldAlert, TrendingUp } from "lucide-react";
import type { EvidenceItem, TimelineEvent } from "../types";
import { EvidencePill } from "./EvidenceBadge";

const EVENT_ICON: Record<TimelineEvent["event_type"], React.ReactNode> = {
  CHANGE: <GitCommit className="w-4 h-4 text-amber-700" />,
  ALERT: <AlertCircle className="w-4 h-4 text-rose-700" />,
  FAILURE: <AlertCircle className="w-4 h-4 text-rose-700" />,
  METRIC_ANOMALY: <TrendingUp className="w-4 h-4 text-[#4489BE]" />,
  EXECUTION: <PlayCircle className="w-4 h-4 text-[#2C4A8F]" />,
  AGENT_ACTION: <Clock className="w-4 h-4 text-emerald-700" />,
  SECURITY_FLAG: <ShieldAlert className="w-4 h-4 text-rose-700" />,
};

const EVENT_COLOR: Record<TimelineEvent["event_type"], string> = {
  CHANGE: "border-amber-200 bg-amber-50 text-amber-900",
  ALERT: "border-rose-200 bg-rose-50 text-rose-900",
  FAILURE: "border-rose-200 bg-rose-50 text-rose-900",
  METRIC_ANOMALY: "border-[#4489BE]/40 bg-[#84D8EB]/25 text-[#162544]",
  EXECUTION: "border-[#2C4A8F]/30 bg-[#2C4A8F]/10 text-[#2C4A8F]",
  AGENT_ACTION: "border-emerald-200 bg-emerald-50 text-emerald-900",
  SECURITY_FLAG: "border-rose-300 bg-rose-50 text-rose-900",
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
      <div className="p-6 text-center text-sm text-[#526580] rounded-xl panel-inset">
        Timeline events will appear once InvestigationAgent retrieves timestamped telemetry.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter("ALL")}
            className={`px-3 py-1 rounded-lg font-mono text-xs font-medium cursor-pointer border transition-colors ${
              filter === "ALL"
                ? "bg-[#2C4A8F] text-white border-[#2C4A8F]"
                : "bg-[#F7F8F0] text-[#475569] border-[#D5E0EB] hover:text-[#162544]"
            }`}
          >
            ALL ({timeline.length})
          </button>
          {typesPresent.map((tp) => (
            <button
              key={tp}
              type="button"
              onClick={() => setFilter(tp)}
              className={`px-3 py-1 rounded-lg font-mono text-xs font-medium cursor-pointer border transition-colors ${
                filter === tp
                  ? "bg-[#2C4A8F] text-white border-[#2C4A8F]"
                  : "bg-[#F7F8F0] text-[#475569] border-[#D5E0EB] hover:text-[#162544]"
              }`}
            >
              {tp}
            </button>
          ))}
        </div>

        {deltaSummary && (
          <div className="px-3.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 font-mono text-xs text-amber-900 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-amber-700" />
            <span>
              Propagation window ({deltaSummary.from} → {deltaSummary.to}):{" "}
              <strong>{deltaSummary.minutes >= 0 ? `+${deltaSummary.minutes}m` : `${deltaSummary.minutes}m`}</strong>
            </span>
          </div>
        )}
      </div>

      <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-[#CBD8E6]">
        {filtered.map((ev, idx) => (
          <div key={`${ev.timestamp}-${idx}`} className="relative">
            <span className="absolute -left-[23px] top-4 w-4 h-4 rounded-full bg-white border-2 border-[#4489BE] flex items-center justify-center">
              <span className="w-1.5 h-1.5 rounded-full bg-[#2C4A8F]" />
            </span>
            <div className="p-4 rounded-xl panel-inset hover:border-[#4489BE] transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  {EVENT_ICON[ev.event_type]}
                  <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-medium border ${EVENT_COLOR[ev.event_type]}`}>
                    {ev.event_type}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#162544]">{ev.component}</span>
                </div>
                <div className="flex items-center gap-2">
                  {ev.evidence_id && <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />}
                  <span className="font-mono text-xs text-[#526580]">{ev.timestamp}</span>
                </div>
              </div>
              <p className="text-[13px] text-[#334155] leading-relaxed">{ev.summary}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
