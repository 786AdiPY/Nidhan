import React, { useState } from "react";
import { Check, RotateCcw, ShieldCheck, X } from "lucide-react";
import { PixelNumber } from "../components/PixelText";
import { B, useStep } from "./steps";

/**
 * A step-through of one real engine run (practice bundle BUNDLE-001, rule-based
 * evaluation mode). Values are copied from that run's incident record;
 * evidence text is shortened to fit the slide.
 */
const EVIDENCE = [
  { id: "EV-001", kind: "logs", text: "dbt model fct_daily_revenue: unrecognized name currency_code" },
  { id: "EV-002", kind: "logs", text: "orders_raw written with v2 schema: currency_code → iso_currency" },
  { id: "EV-003", kind: "git diff", text: "commit a94c21f8 changes schemas/orders_v2.avsc" },
  { id: "EV-004", kind: "metadata", text: "run-dbt-8821 FAILED, 0 rows written" },
  { id: "EV-005", kind: "lineage", text: "orders_cdc_ingest → orders_raw → finance mart" },
  { id: "EV-006", kind: "metrics", text: "model error rate 100% (baseline 1%)" },
  { id: "EV-007", kind: "metrics", text: "dashboard freshness lag 98 min (baseline 15)" },
];

const HYPOTHESES = [
  { id: "H-1", text: "Upstream git change in orders_cdc_ingest broke the schema contract", before: 0, after: 0.85, verdict: "VERIFIED", note: "Survived: timing, lineage and sources align." },
  { id: "H-2", text: "Producer emitted malformed records", before: 0, after: 0.74, verdict: "SUPPORTED", note: "Survived, with less support." },
  { id: "H-3", text: "Local fault on the dashboard itself", before: 0, after: 0.12, verdict: "REFUTED", note: "It sits downstream of a failing component (EV-001)." },
];

const STAGES = ["Signal", "Evidence", "Hypotheses", "Challenge", "Verdict", "Human gate"];

const PANEL = "rounded-[26px] border border-line bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)]";

export function Replay() {
  const step = useStep();
  const [decision, setDecision] = useState<null | "approve" | "reject" | "more">(null);
  const at = Math.min(step, 5);

  return (
    <div className="absolute inset-0 flex flex-col px-[120px] pb-[92px] pt-[104px]">
      <div className="ps-rise flex items-center gap-5 font-mono text-[22px] uppercase tracking-[0.26em] text-mute">
        <span className="text-accent">05</span>
        <span className="h-px w-16 bg-line-strong" />
        Watch it investigate
        <span className="ml-auto text-[18px] tracking-[0.18em] text-faint">Replay of a real run · BUNDLE-001 · evaluation mode</span>
      </div>

      <h2 className="ps-rise mt-7 text-[62px] font-semibold tracking-[-0.035em] text-strong" style={{ "--d": 1 } as React.CSSProperties}>
        “The executive revenue dashboard is stale.”
      </h2>

      {/* stage rail */}
      <ol className="ps-rise mt-7 grid grid-cols-6 gap-3" style={{ "--d": 2 } as React.CSSProperties}>
        {STAGES.map((s, i) => (
          <li key={s}>
            <div className="h-[4px] overflow-hidden rounded-full bg-track">
              <div className="h-full bg-accent" style={{ width: i <= at ? "100%" : "0%", transition: "width .7s var(--ease-out)" }} />
            </div>
            <span className={`mt-3 block font-mono text-[18px] uppercase tracking-[0.18em] transition-colors duration-500 ${i === at ? "text-strong" : i < at ? "text-mute" : "text-faint"}`}>
              {s}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-7 grid min-h-0 flex-1 grid-cols-[640px_1fr] gap-8">
        {/* evidence ledger */}
        <div className={`${PANEL} flex flex-col p-7`}>
          <div className="flex justify-between font-mono text-[18px] uppercase tracking-[0.2em] text-mute">
            <span>Evidence ledger</span>
            <span className="tabular-nums text-faint">{step >= 1 ? "read-only" : "waiting"}</span>
          </div>
          {step < 1 && (
            <div className="my-auto space-y-4">
              {["exec_revenue_dashboard · SLA breach", "dbt_finance_orders_mart · model failed"].map((a) => (
                <div key={a} className="flex items-center gap-4 rounded-2xl border border-line px-6 py-5 text-[24px] text-strong">
                  <span className="size-[14px] rounded-full bg-rose-400 ps-ping" />
                  {a}
                </div>
              ))}
            </div>
          )}
          <ul className={`mt-4 space-y-[9px] ${step < 1 ? "hidden" : ""}`}>
            {EVIDENCE.map((e, i) => (
              <li key={e.id} className="ps-rise flex items-start gap-4 rounded-xl border border-line-soft px-4 py-[9px]" style={{ "--d": i * 1.4 } as React.CSSProperties}>
                <span className="mt-[2px] w-[78px] shrink-0 font-mono text-[18px] text-accent">{e.id}</span>
                <span className="text-[19px] leading-[1.35] text-ink-2">
                  <span className="text-faint">{e.kind} · </span>
                  {e.text}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* reasoning */}
        <div className="flex min-h-0 flex-col gap-5">
          <B at={2}>
            <div className="space-y-3">
              {HYPOTHESES.map((h) => {
                const judged = step >= 3;
                const out = judged && h.verdict === "REFUTED";
                const win = judged && h.verdict === "VERIFIED";
                return (
                  <div
                    key={h.id}
                    className={`${PANEL} px-7 py-4 transition-all duration-700 ${win ? "!border-accent" : ""} ${out ? "opacity-45" : ""}`}
                  >
                    <div className="flex items-center gap-5">
                      <span className="font-mono text-[18px] text-mute">{h.id}</span>
                      <span className={`flex-1 text-[24px] text-strong ${out ? "line-through decoration-2" : ""}`}>{h.text}</span>
                      <span className={`font-mono text-[18px] tracking-[0.14em] ${win ? "text-accent-soft" : "text-mute"}`}>
                        {judged ? `${h.verdict} ${h.after.toFixed(2)}` : "UNTESTED"}
                      </span>
                    </div>
                    <p className="mt-1 text-[18px] text-mute transition-opacity duration-500" style={{ opacity: judged ? 1 : 0 }}>
                      {h.note}
                    </p>
                  </div>
                );
              })}
            </div>
          </B>

          <div className="grid min-h-0 flex-1 grid-cols-[1fr_1fr] gap-5">
            <B at={4} className="h-full">
              {step >= 4 && (
                <div className={`${PANEL} flex h-full flex-col justify-center px-8`}>
                  <span className="font-mono text-[18px] uppercase tracking-[0.2em] text-mute">Root cause confidence</span>
                  <PixelNumber value={85} suffix="%" className="mt-4 block h-auto w-[210px] text-strong" />
                  <p className="mt-4 text-[22px] leading-[1.35] text-ink-2">
                    Schema change in <span className="font-mono text-accent-soft">orders_cdc_ingest</span>, cascading to the dashboard.
                  </p>
                </div>
              )}
            </B>
            <B at={5} className="h-full">
              <div className="flex h-full flex-col justify-center rounded-[26px] border border-accent px-8" data-noadvance>
                <span className="flex items-center gap-3 font-mono text-[18px] uppercase tracking-[0.2em] text-mute">
                  <ShieldCheck className="size-[22px] text-accent" /> Proposed · not applied
                </span>
                <p className="mt-3 text-[22px] leading-[1.35] text-ink-2">Code change: revert commit a94c21f8 or make it backward-compatible.</p>
                {decision ? (
                  <div className="mt-5 flex items-center gap-4 text-[21px] text-strong">
                    <span>
                      {decision === "approve" ? "Approved" : decision === "reject" ? "Rejected" : "More evidence requested"}
                      <span className="block font-mono text-[17px] text-mute">execution_performed = false</span>
                    </span>
                    <button type="button" aria-label="Undo decision" onClick={() => setDecision(null)} className="ml-auto grid size-[48px] cursor-pointer place-items-center rounded-full border border-line-strong text-mute hover:text-strong">
                      <RotateCcw className="size-[20px]" />
                    </button>
                  </div>
                ) : (
                  <div className="mt-5 flex gap-3">
                    <button type="button" tabIndex={step >= 5 ? 0 : -1} onClick={() => setDecision("approve")} className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-strong px-6 py-3 text-[21px] font-semibold text-canvas hover:bg-ink-hover">
                      <Check className="size-[20px]" /> Approve
                    </button>
                    <button type="button" tabIndex={step >= 5 ? 0 : -1} onClick={() => setDecision("reject")} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line-strong px-5 py-3 text-[21px] text-strong hover:border-rose-400 hover:text-rose-400">
                      <X className="size-[20px]" /> Reject
                    </button>
                    <button type="button" tabIndex={step >= 5 ? 0 : -1} onClick={() => setDecision("more")} className="cursor-pointer whitespace-nowrap rounded-full px-3 py-3 text-[21px] text-mute hover:text-strong">
                      Dig deeper
                    </button>
                  </div>
                )}
              </div>
            </B>
          </div>
        </div>
      </div>
    </div>
  );
}
