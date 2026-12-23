import React, { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  FileSearch,
  FlaskConical,
  GitBranch,
  Lock,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { ConnectorConfig, DashboardSummary, LlmStatus } from "../types";
import type { ExperienceMode, OpsPageId } from "../components/SidebarNav";
import { Pipeline3D, WaveDivider, Waves } from "../components/SeaVisuals";
import { Terminal } from "lucide-react";

const CREAM = "#F0F0E1";
const WHITE = "#FFFFFF";
const d = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;

const WORKFLOW_LENSES = [
  {
    id: "detection",
    role: "Stage 01–02",
    title: "Detection & Read-Only Triage",
    color: "#4489BE",
    slug: "triage",
    headline: "Separates noise from true upstream incidents",
    summary:
      "DetectionAgent correlates cascading alerts along dependency lineage and classifies into 9 domain playbooks or generic fallback. InvestigationAgent retrieves telemetry strictly read-only while masking secrets and quarantining prompt injections.",
    kpis: [
      ["Access Scope", "READ ONLY"],
      ["Secret Masking", "Pre-LLM"],
      ["Playbooks", "10 Ready"],
    ],
    bars: [58, 72, 64, 88, 76, 94],
    inputs: "Alert payloads, pipeline logs & upstream lineage",
    outputs: "Sanitized Evidence Ledger (EV-*) & Severity justification",
  },
  {
    id: "adversarial",
    role: "Stage 03–04",
    title: "Hypotheses & Challenger",
    color: "#2C4A8F",
    slug: "challenger",
    headline: "Actively tries to disprove its own theory",
    summary:
      "HypothesisGenerator synthesizes competing causes dynamically from timestamps and topology. ChallengerAgent then stress-tests temporal precedence, healthy baselines, and downstream-vs-upstream artifacts before anything passes.",
    kpis: [
      ["Candidates", "Multi-H"],
      ["Temporal Test", "Strict"],
      ["Injection Guard", "Quarantined"],
    ],
    bars: [65, 84, 70, 92, 62, 86],
    inputs: "Ranked competing hypotheses & EV-* timestamps",
    outputs: "Falsification verdicts & contradicted candidate filter",
  },
  {
    id: "verifier",
    role: "Stage 05–06",
    title: "Verifier Loop & Causal RCA",
    color: "#4489BE",
    slug: "verifier",
    headline: "Loops back whenever telemetry has gaps",
    summary:
      "VerifierAgent audits claim grounding across 5 telemetry pillars (logs, metrics, executions, changes, lineage). Thin evidence triggers targeted deeper retrieval loops; RCAAgent rejects any uncited claim and scores confidence explicitly.",
    kpis: [
      ["Claim Grounding", "100% EV"],
      ["Uncited Claims", "Rejected"],
      ["Feedback Loops", "Up to 3"],
    ],
    bars: [48, 66, 82, 95, 90, 98],
    inputs: "Challenged claims & P0 deterministic path traces",
    outputs: "Causal Graph, confidence breakdown & counterfactual simulation",
  },
  {
    id: "gate",
    role: "Stage 07–08",
    title: "Remediation & Human Gate",
    color: "#162544",
    slug: "approval-gate",
    headline: "Minimal diff proposed. Zero auto-execution.",
    summary:
      "RemediationAgent drafts a targeted fix (code, config, infra, wait, or escalate) strictly marked applied=false. ApprovalAgent halts permanently at the human Approve / Reject / Investigate-More decision gate.",
    kpis: [
      ["Patch State", "NOT APPLIED"],
      ["Writes Allowed", "0"],
      ["Human Sign-off", "Mandatory"],
    ],
    bars: [78, 86, 92, 88, 96, 100],
    inputs: "Verified RCA, affected resources & guardrail audit",
    outputs: "One-screen Approval Summary & machine-readable JSON package",
  },
];

const CAPABILITIES = [
  {
    title: "Causal Intelligence Graph",
    icon: <GitBranch className="w-5 h-5 text-[#2C4A8F]" />,
    desc: "Interactive Dagre DAG tracing upstream root faults to downstream blast radius.",
  },
  {
    title: "Adversarial Falsification",
    icon: <ShieldAlert className="w-5 h-5 text-amber-700" />,
    desc: "ChallengerAgent tests contradictions while Verifier rejects any uncited claim.",
  },
  {
    title: "Incident Time Machine",
    icon: <Clock className="w-5 h-5 text-[#4489BE]" />,
    desc: "Chronological replay of deploys, executions, metric spikes, and alert propagation.",
  },
  {
    title: "Honest Uncertainty",
    icon: <Brain className="w-5 h-5 text-emerald-700" />,
    desc: "Explicit confidence formula, coverage metrics, and escalation when evidence is missing.",
  },
  {
    title: "Counterfactual Simulation",
    icon: <Sparkles className="w-5 h-5 text-[#2C4A8F]" />,
    desc: "Explores downstream impact without the suspected change, clearly labeled analytical.",
  },
];

const GUARDRAILS = [
  "Read-only tool & API enforcement — zero write mutations",
  "Mandatory human approval gate — zero auto-execution",
  "100% evidence grounding via EV-* citation checks",
  "Zero hard-coded incident IDs, table names, or fixed strings",
  "Untrusted input quarantine & prompt-injection detection",
  "Automated secret, token & PII masking before packaging",
  "Honest uncertainty & missing-telemetry disclosure",
  "Hard wall-clock, token, tool-call & loop budget caps",
  "Reproducible traces with seed, model version & audit log",
];

function SourceSignalDoc({ totalIncidents }: { totalIncidents: number }) {
  return (
    <div className="w-[248px] rounded-[22px] border border-[#D5E0EB] bg-white/95 p-4 shadow-[0_24px_54px_-28px_rgba(22,37,68,0.35)] backdrop-blur">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg bg-[#2C4A8F] font-mono text-[10px] font-bold text-white">
          JSON
        </span>
        <span className="text-xs font-semibold text-[#162544]">signal_bundle.json</span>
        <span className="ml-auto font-mono text-[11px] text-[#526580]">{totalIncidents} live</span>
      </div>
      <div className="relative mt-4 space-y-2 overflow-hidden">
        {[92, 78, 88, 62, 94, 70].map((w, i) => (
          <span key={i} className="block h-1.5 rounded-full bg-[#F0F0E1]" style={{ width: `${w}%` }} />
        ))}
        <span className="sea-scan absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-transparent via-[#84D8EB]/60 to-transparent" />
      </div>
    </div>
  );
}

function FloatingOutcomeCard({
  tag,
  title,
  accent,
  metricLabel,
  metricValue,
  bars,
  className = "",
}: {
  tag: string;
  title: string;
  accent: string;
  metricLabel: string;
  metricValue: string;
  bars: number[];
  className?: string;
}) {
  return (
    <div
      className={`w-[232px] rounded-2xl border border-[#D5E0EB] bg-white/95 p-4 text-left shadow-[0_24px_50px_-28px_rgba(22,37,68,0.32)] backdrop-blur ${className}`}
    >
      <div className="rounded-xl p-3 text-white" style={{ background: `linear-gradient(125deg, ${accent}, #162544)` }}>
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#84D8EB]">{tag}</div>
        <div className="mt-0.5 text-sm font-bold leading-snug">{title}</div>
      </div>
      <div className="mt-3 flex items-center justify-between rounded-lg bg-[#F7F8F0] px-3 py-2">
        <span className="text-[11px] font-medium text-[#526580]">{metricLabel}</span>
        <span className="font-mono text-xs font-bold text-[#162544]">{metricValue}</span>
      </div>
      <div className="mt-2.5 flex h-10 items-end gap-1.5 px-1">
        {bars.map((h, i) => (
          <span
            key={i}
            className="flex-1 rounded-sm"
            style={{
              height: `${h}%`,
              background: i % 2 === 0 ? accent : "#84D8EB",
              opacity: 0.85,
            }}
          />
        ))}
      </div>
    </div>
  );
}

function LensPreview({
  lens,
  summary,
  llmStatus,
  connectors,
  onOpenOps,
  onOpenTesting,
}: {
  lens: (typeof WORKFLOW_LENSES)[number];
  summary: DashboardSummary | null;
  llmStatus: LlmStatus | null;
  connectors: ConnectorConfig[];
  onOpenOps: () => void;
  onOpenTesting: () => void;
}) {
  const recentLines = (summary?.recent_activity ?? []).slice(0, 4);
  const connectedCount = connectors.filter((c) => c.status === "CONNECTED").length;
  const totalConnectors = connectors.length || 8;

  return (
    <div key={lens.id} className="sea-swap p-5 md:p-7">
      <div
        className="relative overflow-hidden rounded-2xl p-6 text-white"
        style={{ background: `linear-gradient(120deg, ${lens.color}, #162544)` }}
      >
        <p className="font-mono text-[11px] font-semibold tracking-wider text-[#84D8EB] uppercase">{lens.role}</p>
        <p className="mt-1.5 text-2xl font-bold tracking-tight md:text-3xl">{lens.headline}</p>
        <svg aria-hidden className="absolute right-0 bottom-0 h-16 w-2/3 opacity-20" viewBox="0 0 300 60" preserveAspectRatio="none">
          <path d="M0 40 C 50 20, 100 20, 150 40 S 250 60, 300 40 V60 H0 Z" fill="#FFFFFF" />
        </svg>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-[#334155]">{lens.summary}</p>

      <div className="mt-4 grid grid-cols-3 gap-3">
        {lens.kpis.map(([k, val]) => (
          <div key={k} className="rounded-xl border border-[#DCE5EE] bg-[#F7F8F0] p-3">
            <p className="text-[11px] font-medium tracking-wide text-[#526580] uppercase">{k}</p>
            <p className="mt-0.5 font-mono text-base font-bold text-[#162544]">{val}</p>
          </div>
        ))}
      </div>

      {/* Live Agent Console Output Preview */}
      <div className="mt-4 rounded-2xl border border-[#1E335A] bg-[#162544] p-4 text-left text-xs font-mono text-[#E2E8F0]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-white/10">
          <span className="inline-flex items-center gap-1.5 text-[#84D8EB] font-semibold">
            <Terminal className="w-3.5 h-3.5" />
            Live Agent Console
          </span>
          <div className="flex items-center gap-2 text-[11px]">
            <span
              className={`px-2 py-0.5 rounded-full border ${
                llmStatus?.key_configured
                  ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-200"
                  : "bg-amber-500/20 border-amber-400/40 text-amber-200"
              }`}
            >
              {llmStatus?.key_configured
                ? `LLM: ${llmStatus.model_id}`
                : `${llmStatus?.provider?.toUpperCase() ?? "LLM"} Fallback (No Key)`}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[#CBD8E6]">
              Connectors: {connectedCount}/{totalConnectors}
            </span>
          </div>
        </div>
        <div className="space-y-1.5 max-h-28 overflow-y-auto leading-relaxed">
          {recentLines.length > 0 ? (
            recentLines.map((ev, i) => (
              <div key={ev.event_id || i} className="truncate">
                <span className="text-[#84D8EB]">[{ev.agent}]</span>{" "}
                <span className="text-white/90">{ev.message}</span>
              </div>
            ))
          ) : (
            <div className="text-white/75">
              [AgentOrchestrator] Ready — awaiting abnormal signal or webhook event (read-only mode enforced).
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-[#DCE5EE] bg-[#F7F8F0] px-3.5 py-2.5">
          <span className="font-mono font-semibold uppercase text-[#526580]">Inputs: </span>
          <span className="text-[#162544]">{lens.inputs}</span>
        </div>
        <div className="rounded-xl border border-[#DCE5EE] bg-[#F7F8F0] px-3.5 py-2.5">
          <span className="font-mono font-semibold uppercase text-[#2C4A8F]">Outputs: </span>
          <span className="text-[#162544]">{lens.outputs}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D5E0EB] bg-[#F7F8F0] px-4 py-2 text-sm text-[#475569]">
        <span>Inspect live telemetry, RCA & benchmarks…</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenTesting}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#EAEAD8] border border-[#CBD8E6] px-3.5 py-1.5 text-xs font-semibold text-[#2C4A8F] cursor-pointer transition-colors"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Test & Eval
          </button>
          <button
            type="button"
            onClick={onOpenOps}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2C4A8F] hover:bg-[#162544] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer transition-colors"
          >
            Open Console <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductOverview({
  summary,
  llmStatus,
  connectors,
  onNavigate,
  onOpenIngest,
}: {
  summary: DashboardSummary | null;
  llmStatus: LlmStatus | null;
  connectors: ConnectorConfig[];
  onNavigate: (mode: ExperienceMode, page?: OpsPageId) => void;
  onOpenIngest: () => void;
}) {
  const [lensIdx, setLensIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(() => setLensIdx((x) => (x + 1) % WORKFLOW_LENSES.length), 4500);
    return () => window.clearTimeout(t);
  }, [lensIdx, paused]);

  const activeLens = WORKFLOW_LENSES[lensIdx] ?? WORKFLOW_LENSES[0];

  return (
    <div className="min-h-screen overflow-x-clip bg-[#F0F0E1] text-[#162544]">
      {/* 1. Living Sea Hero (modeled on Less SeaHero) */}
      <section className="relative isolate overflow-hidden bg-gradient-to-b from-[#E3F4F8] via-[#ECF5EB] to-[#F0F0E1] pt-16 pb-10 md:pt-24 md:pb-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-36 left-1/2 -z-10 h-[520px] w-[960px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(132,216,235,0.42),transparent)]"
        />

        <div className="mx-auto max-w-5xl px-6 text-center">
          <p
            className="sea-in inline-flex items-center gap-2 rounded-full border border-white bg-white/85 px-4 py-1.5 text-xs font-medium text-[#475569] shadow-xs backdrop-blur"
            style={d(0.05)}
          >
            <span className="relative flex size-2">
              <span className="sea-pulse absolute inset-0 rounded-full bg-[#4489BE]" />
              <span className="relative size-2 rounded-full bg-[#2C4A8F]" />
            </span>
            Read-only incident intelligence · Mandatory human gate
          </p>

          <h1
            className="sea-in mt-6 text-[clamp(44px,7.5vw,88px)] leading-[0.95] font-semibold tracking-[-0.04em] text-[#162544]"
            style={d(0.14)}
          >
            Less noise.
            <br />
            <span className="sea-grad">More clarity.</span>
          </h1>

          <p
            className="sea-in mx-auto mt-6 max-w-xl text-base leading-relaxed text-[#475569] md:text-lg"
            style={d(0.24)}
          >
            Turn raw incident signals into a grounded root cause and minimal non-applied fix — before any engineer touches production.
          </p>

          <div className="sea-in mt-8 flex flex-wrap items-center justify-center gap-3" style={d(0.34)}>
            <button
              type="button"
              onClick={() => onNavigate("agent_ops", "overview")}
              className="group inline-flex items-center gap-2 rounded-full bg-[#162544] hover:bg-[#2C4A8F] px-7 py-3.5 text-sm font-semibold text-white shadow-[0_14px_30px_-12px_rgba(22,37,68,0.55)] transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              <Terminal className="w-4 h-4 text-[#84D8EB]" />
              Open Console
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate("testing")}
              className="inline-flex items-center gap-2 rounded-full border border-[#4489BE]/40 bg-white/95 hover:bg-[#E3F4F8] px-7 py-3.5 text-sm font-semibold text-[#2C4A8F] shadow-xs backdrop-blur transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              <FlaskConical className="w-4 h-4 text-[#4489BE]" />
              Test &amp; Eval
            </button>

            <button
              type="button"
              onClick={onOpenIngest}
              className="inline-flex items-center gap-2 rounded-full border border-[#CBD8E6] bg-white/85 hover:border-[#4489BE] px-6 py-3.5 text-sm font-semibold text-[#162544] backdrop-blur transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              <span className="grid size-5 place-items-center rounded-full bg-[#4489BE] text-white">
                <Play className="w-2.5 h-2.5 fill-current" />
              </span>
              Submit Signal
            </button>
          </div>
        </div>

        {/* Animated shoreline waves */}
        <Waves
          className="bottom-0 z-0 h-[260px] sm:h-[340px] md:h-[440px]"
          layers={[
            { fill: "#84D8EB", opacity: 0.24, dur: 28, height: "94%", shape: 1 },
            { fill: "#4489BE", opacity: 0.14, dur: 22, height: "78%", reverse: true, shape: 2 },
            { fill: "#84D8EB", opacity: 0.35, dur: 17, height: "58%", shape: 0 },
            { fill: "#FFFFFF", opacity: 0.6, dur: 14, height: "38%", reverse: true, shape: 1 },
            { fill: CREAM, dur: 19, height: "20%", shape: 2 },
          ]}
        />

        {/* Floating Perspective Stage: 1 Incident Bundle -> 3 Grounded Artifacts */}
        <div className="relative z-10 mx-auto mt-12 h-[320px] max-w-5xl sm:h-[380px] md:mt-16 md:h-[430px]">
          <div className="absolute top-0 left-1/2 -ml-[450px] h-[430px] w-[900px] origin-top scale-[0.42] sm:scale-[0.72] md:scale-[0.94] lg:scale-100">
            <svg aria-hidden className="absolute inset-0 h-full w-full" viewBox="0 0 900 430" fill="none">
              {[
                "M450 112 C 375 155, 240 155, 170 198",
                "M450 112 C 450 148, 450 165, 450 190",
                "M450 112 C 525 155, 660 155, 730 198",
              ].map((pathD, i) => (
                <path
                  key={i}
                  d={pathD}
                  stroke="#4489BE"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  className="sea-flow"
                />
              ))}
            </svg>

            <div className="sea-in absolute top-0 left-1/2 -ml-[124px]" style={d(0.45)}>
              <div className="sea-float" style={{ "--fd": "7s" } as CSSProperties}>
                <SourceSignalDoc totalIncidents={summary?.total_incidents ?? 3} />
              </div>
            </div>

            <div className="sea-in absolute" style={{ left: 54, top: 194, ...d(0.6) }}>
              <div className="sea-float" style={{ "--r": "-4deg", "--fd": "6s" } as CSSProperties}>
                <FloatingOutcomeCard
                  tag="RCA Graph"
                  title="Root Cause Traced"
                  accent="#4489BE"
                  metricLabel="Telemetry Pillars"
                  metricValue="5 / 5"
                  bars={[55, 72, 84, 65, 92, 80]}
                />
              </div>
            </div>

            <div className="sea-in absolute z-10" style={{ left: 334, top: 184, ...d(0.72) }}>
              <div className="sea-float" style={{ "--r": "0deg", "--fd": "6.8s", "--fdl": "-1.2s" } as CSSProperties}>
                <FloatingOutcomeCard
                  tag="8-Agent Synthesis"
                  title="100% EV-* Grounded"
                  accent="#2C4A8F"
                  metricLabel="Claim Citations"
                  metricValue="Verified"
                  bars={[62, 78, 88, 96, 85, 100]}
                  className="scale-[1.06]"
                />
              </div>
            </div>

            <div className="sea-in absolute" style={{ left: 614, top: 194, ...d(0.84) }}>
              <div className="sea-float" style={{ "--r": "4deg", "--fd": "7.5s", "--fdl": "-2.4s" } as CSSProperties}>
                <FloatingOutcomeCard
                  tag="Remediation"
                  title="Minimal Fix Proposed"
                  accent="#4489BE"
                  metricLabel="Auto-Execution"
                  metricValue="Blocked"
                  bars={[80, 68, 76, 90, 84, 94]}
                />
              </div>
            </div>

            {/* Orbiting proof pills */}
            <div className="sea-in absolute top-[134px] left-[42px]" style={d(0.95)}>
              <div
                className="sea-float flex items-center gap-2 rounded-full border border-white bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-[#162544] shadow-md"
                style={{ "--fd": "6.5s", "--fdl": "-2s" } as CSSProperties}
              >
                <span className="size-2 rounded-full bg-emerald-600" />
                Read-Only · 0 writes
              </div>
            </div>
            <div className="sea-in absolute top-[130px] right-[38px]" style={d(1.05)}>
              <div
                className="sea-float flex items-center gap-2 rounded-full border border-white bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-[#162544] shadow-md"
                style={{ "--fd": "7.5s", "--fdl": "-3.5s" } as CSSProperties}
              >
                <Lock className="w-3.5 h-3.5 text-[#2C4A8F]" />
                {summary?.secrets_redacted_total ?? 0} masked · {summary?.playbooks_count ?? 10} playbooks
              </div>
            </div>
          </div>
        </div>
      </section>

      <WaveDivider from={CREAM} to={WHITE} />

      {/* 2. Interactive Stage Switcher (modeled on Less SeaLenses) */}
      <section className="relative overflow-hidden bg-white py-16 md:py-24">
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 -right-36 h-[480px] w-[480px] -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(132,216,235,0.28),transparent)]"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 lg:grid-cols-[0.82fr_1.18fr]">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#4489BE]">8-agent verification workflow</p>
            <h2 className="mt-3 text-[clamp(32px,4.4vw,52px)] leading-[1.05] font-semibold tracking-[-0.035em] text-[#162544]">
              One signal.
              <br />
              Checked four ways.
            </h2>

            <div
              role="tablist"
              aria-label="Workflow lens"
              className="mt-9 space-y-2"
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
            >
              {WORKFLOW_LENSES.map((l, j) => (
                <button
                  key={l.id}
                  type="button"
                  role="tab"
                  aria-selected={lensIdx === j}
                  onClick={() => {
                    setLensIdx(j);
                    setPaused(true);
                  }}
                  className={`relative flex w-full items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3.5 text-left transition-all cursor-pointer ${
                    lensIdx === j
                      ? "border-[#CBD8E6] bg-[#F0F0E1]/70 shadow-2xs"
                      : "border-transparent hover:bg-[#F7F8F0]"
                  }`}
                >
                  <span className="size-2.5 rounded-full shrink-0" style={{ background: l.color }} />
                  <span className="font-mono text-xs font-bold text-[#2C4A8F]">{l.role}</span>
                  <span className="ml-auto text-sm font-semibold text-[#162544]">{l.title}</span>
                  {lensIdx === j && !paused && (
                    <span
                      key={`prog-${lensIdx}`}
                      aria-hidden
                      className="absolute bottom-0 left-0 h-0.5 w-full origin-left"
                      style={{ background: l.color, animation: "sea-progress 4.5s linear both" }}
                    />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div
            className="min-w-0 rounded-[28px] border border-[#D5E0EB] bg-white shadow-[0_32px_80px_-38px_rgba(22,37,68,0.28)]"
            role="tabpanel"
          >
            <div className="flex items-center gap-2 border-b border-[#E2E8F0] px-5 py-3.5">
              {["#2C4A8F", "#4489BE", "#84D8EB"].map((c) => (
                <span key={c} className="size-2.5 rounded-full" style={{ background: c }} />
              ))}
              <span className="mx-auto rounded-full bg-[#F0F0E1] px-4 py-1 font-mono text-xs text-[#475569]">
                nidhan.ops/console · {activeLens.slug}
              </span>
            </div>
            <LensPreview
              lens={activeLens}
              summary={summary}
              llmStatus={llmStatus}
              connectors={connectors}
              onOpenOps={() => onNavigate("agent_ops", "investigation")}
              onOpenTesting={() => onNavigate("testing")}
            />
          </div>
        </div>
      </section>

      <WaveDivider from={WHITE} to={CREAM} />

      {/* 3. Calm Capabilities & Guardrails Summary */}
      <section className="bg-[#F0F0E1] py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div>
              <p className="text-sm font-semibold text-[#4489BE]">Under the surface</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#162544]">
                Built for proof, not guesses.
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {CAPABILITIES.map((cap) => (
                <div key={cap.title} className="p-5 rounded-2xl panel-surface space-y-2.5">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl panel-inset">{cap.icon}</div>
                    <h3 className="text-sm font-bold text-[#162544]">{cap.title}</h3>
                  </div>
                  <p className="text-[13px] text-[#475569] leading-relaxed">{cap.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div>
              <p className="text-sm font-semibold text-emerald-700">Safety guarantees</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#162544]">
                9 Non-Negotiable Guardrails
              </h2>
            </div>
            <div className="p-6 rounded-2xl panel-surface space-y-3">
              {GUARDRAILS.map((g, idx) => (
                <div key={g} className="flex items-start gap-2.5 text-[13px]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span className="text-[#334155]">
                    <span className="font-mono text-[#64748B] mr-1.5">0{idx + 1}.</span>
                    {g}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Deep Cobalt Navy Closing Pipeline3D + CTA + Footer (modeled on Less SeaCta + SeaFooter) */}
      <section className="relative isolate overflow-hidden bg-gradient-to-b from-[#2C4A8F] to-[#162544] pt-36 pb-24 text-white md:pt-44 md:pb-32">
        <Waves
          className="top-0 h-28 md:h-32"
          flip
          layers={[
            { fill: "#4489BE", opacity: 0.45, dur: 24, height: "100%", shape: 2 },
            { fill: "#84D8EB", opacity: 0.65, dur: 17, height: "78%", reverse: true, shape: 1 },
            { fill: CREAM, dur: 21, height: "54%", shape: 0 },
          ]}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-0 left-1/2 -z-10 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(132,216,235,0.22),transparent)]"
        />

        <div className="relative mx-auto max-w-3xl px-6 text-center">
          <Pipeline3D className="mx-auto mb-10 max-w-[500px]" />
          <h2 className="text-[clamp(38px,6vw,74px)] leading-[0.98] font-semibold tracking-[-0.04em]">
            Make every
            <br />
            incident <span className="text-[#84D8EB]">traceable.</span>
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-base text-[#E2E8F0]">
            Run LLM-driven agent investigations or benchmark custom bundles with zero unapproved writes.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("agent_ops", "overview")}
              className="rounded-full bg-white hover:bg-[#F0F0E1] px-7 py-3.5 text-sm font-semibold text-[#162544] transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              Open Console →
            </button>
            <button
              type="button"
              onClick={() => onNavigate("testing")}
              className="rounded-full border border-white/30 hover:bg-white/10 px-7 py-3.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              Test &amp; Eval
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-[#162544] py-9 text-white/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-5 px-6 text-sm md:flex-row">
          <div className="flex items-center gap-2.5 text-white">
            <span className="grid size-7 place-items-center rounded-lg bg-[#2C4A8F] border border-white/20">
              <FileSearch className="w-4 h-4 text-[#84D8EB]" />
            </span>
            <span className="font-bold tracking-tight">Nidhan</span>
            <span className="text-white/55 ml-1">One signal. Grounded answers. Human gate.</span>
          </div>
          <nav aria-label="Footer" className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onNavigate("agent_ops", "overview")}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Operations
            </button>
            <button
              type="button"
              onClick={() => onNavigate("testing")}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Benchmarks
            </button>
            <button
              type="button"
              onClick={onOpenIngest}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Submit Signal
            </button>
          </nav>
          <p className="text-white/50 flex items-center gap-1.5 text-xs font-mono">
            <ShieldCheck className="w-3.5 h-3.5 text-[#84D8EB]" />
            Read-Only Enforcement
          </p>
        </div>
      </footer>
    </div>
  );
}
