import React from "react";
import { PixelText } from "./PixelText";
import { Reveal, useInView } from "./Fx";
import { useCountUp } from "../hooks/motion";

interface Stat {
  value: number;
  suffix?: string;
  label: string;
  note: string;
}

function StatCell({ stat, seen, index }: { stat: Stat; seen: boolean; index: number }) {
  const v = useCountUp(seen ? stat.value : 0, 900);
  return (
    <div className={`relative px-6 py-9 sm:px-8 ${index === 0 ? "lg:pl-0" : ""} ${index > 0 ? "lg:border-l" : ""} ${index % 2 === 1 ? "border-l" : ""} ${index > 1 ? "border-t lg:border-t-0" : ""} border-line`}>
      <dt className="eyebrow">{stat.label}</dt>
      <dd className="mt-5 text-strong">
        <PixelText text={`${v}${stat.suffix ?? ""}`} className="h-10 w-auto sm:h-12" label={`${stat.value}${stat.suffix ?? ""}`} />
      </dd>
      <dd className="mt-4 text-[13px] leading-snug text-mute-2">{stat.note}</dd>
    </div>
  );
}

/** Hairline stat grid under the hero; pixel numerals count up when scrolled into view. */
export function ProofStrip({ incidents, coveragePct }: { incidents: number; coveragePct: number }) {
  const [ref, seen] = useInView<HTMLDListElement>("0px 0px -8% 0px");

  const stats: Stat[] = [
    { value: 8, label: "Specialised agents", note: "Detect · investigate · challenge · verify" },
    { value: incidents, label: "Incidents investigated", note: "Live from this workspace" },
    { value: coveragePct, suffix: "%", label: "Mean evidence coverage", note: "Every claim cites its evidence" },
    { value: 0, label: "Changes applied unapproved", note: "A human gate precedes any action" },
  ];

  return (
    <div className="relative z-20 mx-auto max-w-[1500px] px-6 sm:px-10">
      <Reveal>
        <dl ref={ref} className="grid grid-cols-2 border-y border-line lg:grid-cols-4">
          {stats.map((s, i) => (
            <StatCell key={s.label} stat={s} seen={seen} index={i} />
          ))}
        </dl>
      </Reveal>
    </div>
  );
}
