import React, { useMemo, useState } from "react";
import { AlertCircle, Clock, GitCommit, PlayCircle, ShieldAlert, TrendingUp } from "lucide-react";
import type { EvidenceItem, TimelineEvent } from "../types";
import { EvidencePill } from "./EvidenceBadge";

const EVENT_ICON: Record<TimelineEvent["event_type"], React.ReactNode> = {
  CHANGE: <GitCommit className="w-4 h-4 text-mute" />,
  ALERT: <AlertCircle className="w-4 h-4 text-mute" />,
  FAILURE: <AlertCircle className="w-4 h-4 text-mute" />,
  METRIC_ANOMALY: <TrendingUp className="w-4 h-4 text-accent" />,
  EXECUTION: <PlayCircle className="w-4 h-4 text-accent-soft" />,
  AGENT_ACTION: <Clock className="w-4 h-4 text-mute" />,
  SECURITY_FLAG: <ShieldAlert className="w-4 h-4 text-mute" />,
};

const EVENT_COLOR: Record<TimelineEvent["event_type"], string> = {
  CHANGE: "border-line bg-inset text-ink-2",
  ALERT: "border-line bg-inset text-ink-2",
  FAILURE: "border-line bg-inset text-ink-2",
  METRIC_ANOMALY: "border-accent/40 bg-accent/10 text-ink",
  EXECUTION: "border-accent/30 bg-accent/10 text-accent-soft",
  AGENT_ACTION: "border-line bg-inset text-ink-2",
  SECURITY_FLAG: "border-line bg-inset text-ink-2",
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
      <div className="p-6 text-center text-sm text-mute-2 rounded-xl panel-inset">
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
                ? "bg-accent/10 text-accent-soft border-accent/60"
                : "bg-inset text-mute border-line hover:text-ink"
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
                  ? "bg-accent/10 text-accent-soft border-accent/60"
                  : "bg-inset text-mute border-line hover:text-ink"
              }`}
            >
              {tp}
            </button>
          ))}
        </div>

        {deltaSummary && (
          <div className="px-3.5 py-1.5 rounded-lg bg-inset border border-line font-mono text-xs text-ink-2 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-mute" />
            <span>
              Propagation window ({deltaSummary.from} → {deltaSummary.to}):{" "}
              <strong>{deltaSummary.minutes >= 0 ? `+${deltaSummary.minutes}m` : `${deltaSummary.minutes}m`}</strong>
            </span>
          </div>
        )}
      </div>

      <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-line-strong">
        {filtered.map((ev, idx) => (
          <div key={`${ev.timestamp}-${idx}`} className="relative">
            <span className="absolute -left-[23px] top-4 w-4 h-4 rounded-full bg-surface border-2 border-accent flex items-center justify-center">
              <span className="w-1.5 h-1.5 rounded-full bg-accent" />
            </span>
            <div className="p-4 rounded-xl panel-inset hover:border-accent transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  {EVENT_ICON[ev.event_type]}
                  <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-medium border ${EVENT_COLOR[ev.event_type]}`}>
                    {ev.event_type}
                  </span>
                  <span className="font-mono text-xs font-bold text-ink">{ev.component}</span>
                </div>
                <div className="flex items-center gap-2">
                  {ev.evidence_id && <EvidencePill evidenceId={ev.evidence_id} evidenceMap={evidenceMap} />}
                  <span className="font-mono text-xs text-mute-2">{ev.timestamp}</span>
                </div>
              </div>
              <p className="text-[13px] text-ink-2 leading-relaxed">{ev.summary}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
