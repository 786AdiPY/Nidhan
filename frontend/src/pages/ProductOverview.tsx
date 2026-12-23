import React, { useEffect, useState, type CSSProperties } from "react";
import {
  Activity,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  Database,
  FlaskConical,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  Play,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ConnectorConfig, DashboardSummary, LlmStatus } from "../types";
import type { ExperienceMode, OpsPageId } from "../components/SidebarNav";
import { Pipeline3D } from "../components/SeaVisuals";
import nirnayLogo from "../assets/nirnay-logo.png";

const d = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;

const REAL_PROBLEM_BULLETS = [
  "Finding the relevant logs.",
  "Connecting events across services.",
  "Identifying what changed.",
  "Tracing upstream and downstream dependencies.",
  "Establishing the actual root cause.",
  "Deciding whether a proposed fix is safe.",
];

const WORKSPACE_ITEMS: Array<{
  title: string;
  desc: string;
  page: OpsPageId;
  icon: React.ReactNode;
}> = [
  {
    title: "Incident Intelligence",
    desc: "A unified view of alerts, affected services, severity and investigation status.",
    page: "inbox",
    icon: <Activity className="w-5 h-5 text-[#2C4A8F]" />,
  },
  {
    title: "Investigation",
    desc: "Correlated telemetry, execution history, system changes and evidence gathered across connected services.",
    page: "investigation",
    icon: <Search className="w-5 h-5 text-[#4489BE]" />,
  },
  {
    title: "Root Cause Analysis",
    desc: "Trace the failure chain, distinguish symptoms from causes and understand downstream impact.",
    page: "investigation",
    icon: <GitBranch className="w-5 h-5 text-[#2C4A8F]" />,
  },
  {
    title: "Remediation Proposals",
    desc: "Turn findings into proposed changes with validation steps, risks and rollback guidance.",
    page: "remediation",
    icon: <Wrench className="w-5 h-5 text-[#4489BE]" />,
  },
  {
    title: "Approval & Control",
    desc: "Keep consequential operations under engineering authority. Review proposed changes through a mandatory human-approval gate.",
    page: "approval",
    icon: <ShieldCheck className="w-5 h-5 text-emerald-700" />,
  },
];

const WORKFLOW_LENSES = [
  {
    id: "signal",
    role: "01 / SIGNAL",
    title: "Signal arrives and is correlated.",
    color: "#4489BE",
    slug: "01-signal",
    headline: "Signal arrives and is correlated.",
    summary:
      "NIRNAY turns incident investigation into a structured, evidence-driven workflow from the moment an abnormal alert enters the workspace.",
    kpis: [
      ["Ingestion", "Real-Time"],
      ["Boundary", "READ ONLY"],
      ["Correlation", "Automatic"],
    ],
    inputs: "Incident alerts, timestamps & execution metadata",
    outputs: "Scoped operational signal record",
  },
  {
    id: "triage",
    role: "02 / TRIAGE",
    title: "Severity, domain & scope identified.",
    color: "#2C4A8F",
    slug: "02-triage",
    headline: "Severity, failure domain and affected components are identified.",
    summary:
      "Detection boundaries classify the operational incident across data pipelines, access, schema contracts, or downstream service dependencies.",
    kpis: [
      ["Classification", "Domain-Aware"],
      ["Scope", "Pinned"],
      ["Impact", "Assessed"],
    ],
    inputs: "Alert payloads, pipeline metadata & service topology",
    outputs: "Prioritised failure domain & affected scope",
  },
  {
    id: "investigation",
    role: "03 / INVESTIGATION",
    title: "Agents inspect dependencies & evidence.",
    color: "#4489BE",
    slug: "03-investigation",
    headline: "Specialized agents inspect dependencies and evidence.",
    summary:
      "Investigation, Challenger, and Verifier agents retrieve logs, execution history and recent changes under strict read-only masking and budgets.",
    kpis: [
      ["Agents", "Specialized"],
      ["Masking", "Pre-LLM"],
      ["Access", "READ ONLY"],
    ],
    inputs: "Logs, metrics, traces & upstream config changes",
    outputs: "Verified operational evidence ledger (EV-*)",
  },
  {
    id: "analysis",
    role: "04 / ANALYSIS",
    title: "Structured RCA & confidence.",
    color: "#2C4A8F",
    slug: "04-analysis",
    headline: "Structured RCA and confidence are established.",
    summary:
      "Evidence before recommendations: symptoms are separated from originating root causes, backed by causal chains and explicit confidence scoring.",
    kpis: [
      ["Root Cause", "Cited EV-*"],
      ["Confidence", "Explicit"],
      ["Chain", "Causal DAG"],
    ],
    inputs: "Verified evidence & dependency lineage",
    outputs: "Structured root-cause assessment & blast radius",
  },
  {
    id: "remediation",
    role: "05 / REMEDIATION",
    title: "Minimal proposed change prepared.",
    color: "#4489BE",
    slug: "05-remediation",
    headline: "A minimal proposed change is prepared.",
    summary:
      "Targeted remediation changes are drafted with validation steps, impact notes and rollback guidance — without applying mutations automatically.",
    kpis: [
      ["Patch State", "NON-APPLIED"],
      ["Rollback", "Included"],
      ["Mutations", "0"],
    ],
    inputs: "Established RCA & affected resource files",
    outputs: "Minimal proposed change & verification checks",
  },
  {
    id: "approval",
    role: "06 / APPROVAL",
    title: "Mandatory human review.",
    color: "#162544",
    slug: "06-approval",
    headline: "Mandatory human review and authorization.",
    summary:
      "Investigation is autonomous. Execution remains under human control via mandatory reviewable approval packages and traceable audit records.",
    kpis: [
      ["Execution", "Gated"],
      ["Decisions", "Auditable"],
      ["Authority", "Human Sign-off"],
    ],
    inputs: "Verified RCA & non-applied remediation proposal",
    outputs: "Reviewable approval package for human gate",
  },
];

const SPECIALIZED_AGENTS = [
  {
    role: "Detection Agent",
    icon: <Activity className="w-5 h-5 text-[#2C4A8F]" />,
    desc: "Correlates abnormal signals, identifies incident boundaries and classifies failures.",
  },
  {
    role: "Investigation Agent",
    icon: <Search className="w-5 h-5 text-[#4489BE]" />,
    desc: "Retrieves relevant evidence across logs, metrics, traces and infrastructure history.",
  },
  {
    role: "Challenger & Verifier Agents",
    icon: <ShieldAlert className="w-5 h-5 text-amber-700" />,
    desc: "Challenge suspected root causes, search for contradictory evidence and validate findings before diagnosis.",
  },
  {
    role: "RCA Agent",
    icon: <Brain className="w-5 h-5 text-[#2C4A8F]" />,
    desc: "Builds the causal chain, identifies affected components and establishes diagnostic confidence.",
  },
  {
    role: "Remediation Agent",
    icon: <Wrench className="w-5 h-5 text-[#4489BE]" />,
    desc: "Prepares minimal, evidence-backed changes with impact, validation and rollback guidance.",
  },
  {
    role: "Approval Agent",
    icon: <ShieldCheck className="w-5 h-5 text-emerald-700" />,
    desc: "Structures investigation results and proposed changes into a reviewable approval package.",
  },
];

const GOVERNANCE_ITEMS = [
  {
    title: "Evidence before recommendations.",
    desc: "Every proposed diagnosis is backed by traceable evidence.",
    icon: <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />,
  },
  {
    title: "Read-only by design.",
    desc: "Agents inspect connected systems without modifying production resources.",
    icon: <Lock className="w-4 h-4 text-[#2C4A8F] shrink-0 mt-0.5" />,
  },
  {
    title: "Approval before execution.",
    desc: "No proposed remediation is applied automatically.",
    icon: <ShieldCheck className="w-4 h-4 text-[#4489BE] shrink-0 mt-0.5" />,
  },
  {
    title: "Bounded investigation.",
    desc: "Controlled tool access, execution budgets and investigation limits.",
    icon: <Clock className="w-4 h-4 text-[#2C4A8F] shrink-0 mt-0.5" />,
  },
  {
    title: "Traceable decisions.",
    desc: "Agent activity, evidence retrieval and human decisions remain auditable.",
    icon: <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />,
  },
];

const FAILURE_DOMAINS = [
  {
    title: "DATA & TRANSFORMATIONS",
    desc: "SQL, pipeline failures, transformations, broken models and unexpected data conditions.",
    icon: <Database className="w-5 h-5 text-[#2C4A8F]" />,
  },
  {
    title: "IDENTITY & ACCESS",
    desc: "Authentication errors, permission changes, connectivity and access misconfigurations.",
    icon: <KeyRound className="w-5 h-5 text-[#4489BE]" />,
  },
  {
    title: "SCHEMA & CONTRACTS",
    desc: "Schema evolution, contract violations, unexpected source changes and data incompatibilities.",
    icon: <Layers className="w-5 h-5 text-[#2C4A8F]" />,
  },
  {
    title: "INFRASTRUCTURE & DEPENDENCIES",
    desc: "Service degradation, cloud failures, API rate limits and cascading operational issues.",
    icon: <Server className="w-5 h-5 text-[#4489BE]" />,
  },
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
        <p className="mt-1.5 text-xl font-bold tracking-tight md:text-2xl leading-snug">{lens.headline}</p>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-[#334155]">{lens.summary}</p>

      <div className="mt-4 grid grid-cols-3 gap-3">
        {lens.kpis.map(([k, val]) => (
          <div key={k} className="rounded-xl border border-[#DCE5EE] bg-[#F7F8F0] p-3">
            <p className="text-[11px] font-medium tracking-wide text-[#526580] uppercase">{k}</p>
            <p className="mt-0.5 font-mono text-sm md:text-base font-bold text-[#162544]">{val}</p>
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
              [AgentOrchestrator] Ready — awaiting operational signal (read-only boundary active).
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
        <span>Inspect live telemetry, RCA &amp; evaluation runs…</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenTesting}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#EAEAD8] border border-[#CBD8E6] px-3.5 py-1.5 text-xs font-semibold text-[#2C4A8F] cursor-pointer transition-colors"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Test and Eval
          </button>
          <button
            type="button"
            onClick={onOpenOps}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2C4A8F] hover:bg-[#162544] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer transition-colors"
          >
            Console <ArrowRight className="w-3.5 h-3.5" />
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
      {/* 1. Living Sea Hero (4774dbb centered hero + Floating Perspective Stage, no waves) */}
      <section className="relative isolate overflow-hidden bg-gradient-to-b from-[#E3F4F8] via-[#ECF5EB] to-white pt-14 pb-16 md:pt-20 md:pb-20">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-36 left-1/2 -z-10 h-[520px] w-[960px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(132,216,235,0.42),transparent)]"
        />

        <div className="mx-auto max-w-5xl px-6 text-center">
          <h1
            className="sea-in text-[clamp(36px,5.4vw,66px)] leading-[1.02] font-semibold tracking-[-0.04em] text-[#162544]"
            style={d(0.08)}
          >
            An incident is an event.
            <br />
            <span className="sea-grad">Understanding it is the work.</span>
          </h1>

          <div
            className="sea-in mx-auto mt-6 max-w-2xl space-y-2.5 text-base leading-relaxed text-[#475569] md:text-lg"
            style={d(0.24)}
          >
            <p>Turn fragmented signals into clear root causes and actionable decisions.</p>
            <p className="pt-0.5 font-semibold text-[#162544]">
              Investigate the cause. Control the response.
            </p>
          </div>

          <div className="sea-in mt-8 flex flex-wrap items-center justify-center gap-3" style={d(0.34)}>
            <button
              type="button"
              onClick={() => onNavigate("agent_ops", "overview")}
              className="group inline-flex items-center gap-2 rounded-full bg-[#162544] hover:bg-[#2C4A8F] px-7 py-3.5 text-sm font-semibold text-white shadow-[0_14px_30px_-12px_rgba(22,37,68,0.55)] transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              <Terminal className="w-4 h-4 text-[#84D8EB]" />
              Console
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

          <p className="sea-in mt-4 text-xs italic tracking-wide text-[#526580]" style={d(0.4)}>
            Read-only by design · Approval before execution
          </p>
        </div>

        {/* Floating Perspective Stage: 1 Incident Bundle -> 3 Specialised Agent Outcomes */}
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
                  tag="RCA AGENT"
                  title="Origin Identified"
                  accent="#4489BE"
                  metricLabel="Telemetry Trail"
                  metricValue="Cited"
                  bars={[55, 72, 84, 65, 92, 80]}
                />
              </div>
            </div>

            <div className="sea-in absolute z-10" style={{ left: 334, top: 184, ...d(0.72) }}>
              <div className="sea-float" style={{ "--r": "0deg", "--fd": "6.8s", "--fdl": "-1.2s" } as CSSProperties}>
                <FloatingOutcomeCard
                  tag="REMEDIATION AGENT"
                  title="Targeted Fix Proposed"
                  accent="#2C4A8F"
                  metricLabel="Applied State"
                  metricValue="Blocked"
                  bars={[62, 78, 88, 96, 85, 100]}
                  className="scale-[1.06]"
                />
              </div>
            </div>

            <div className="sea-in absolute" style={{ left: 614, top: 194, ...d(0.84) }}>
              <div className="sea-float" style={{ "--r": "4deg", "--fd": "7.5s", "--fdl": "-2.4s" } as CSSProperties}>
                <FloatingOutcomeCard
                  tag="APPROVAL AGENT"
                  title="Reviewable Package"
                  accent="#4489BE"
                  metricLabel="Human Gate"
                  metricValue="Mandatory"
                  bars={[80, 68, 76, 90, 84, 94]}
                />
              </div>
            </div>

            {/* Orbiting governance proof pills */}
            <div className="sea-in absolute top-[134px] left-[42px]" style={d(0.95)}>
              <div
                className="sea-float flex items-center gap-2 rounded-full border border-white bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-[#162544] shadow-md"
                style={{ "--fd": "6.5s", "--fdl": "-2s" } as CSSProperties}
              >
                <span className="size-2 rounded-full bg-emerald-600" />
                Read-only by design
              </div>
            </div>
            <div className="sea-in absolute top-[130px] right-[38px]" style={d(1.05)}>
              <div
                className="sea-float flex items-center gap-2 rounded-full border border-white bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-[#162544] shadow-md"
                style={{ "--fd": "7.5s", "--fdl": "-3.5s" } as CSSProperties}
              >
                <Lock className="w-3.5 h-3.5 text-[#2C4A8F]" />
                Approval before execution
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. THE REAL PROBLEM */}
      <section className="bg-white py-16 md:py-20 border-t border-[#DCE5EE]">
        <div className="mx-auto max-w-6xl px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-4">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#4489BE]">
              THE REAL PROBLEM
            </p>
            <h2 className="text-3xl md:text-4xl font-semibold tracking-tight leading-tight text-[#162544]">
              We&apos;ve automated monitoring. We haven&apos;t automated understanding.
            </h2>
            <p className="text-base text-[#475569] leading-relaxed">
              Modern infrastructure produces more telemetry than ever. Yet when something breaks, engineers are still
              left connecting fragmented signals, searching across tools and manually reconstructing what happened.
            </p>
            <div className="p-5 rounded-2xl bg-[#F7F8F0] border border-[#DCE5EE] space-y-1.5 text-sm text-[#334155]">
              <p>Hours can disappear between the first alert and a meaningful explanation.</p>
              <p>The missing piece isn&apos;t another monitoring dashboard.</p>
              <p className="font-semibold text-[#162544]">
                It&apos;s an investigation layer that connects the evidence.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <p className="text-sm font-semibold text-[#2C4A8F]">
              What an incident demands, but the tools rarely deliver.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {REAL_PROBLEM_BULLETS.map((item, idx) => (
                <div
                  key={item}
                  className="p-4 rounded-2xl panel-surface flex items-start gap-3 transition-all hover:-translate-y-0.5"
                >
                  <span className="font-mono text-xs font-bold text-[#4489BE] mt-0.5 shrink-0">0{idx + 1} —</span>
                  <span className="text-sm font-medium text-[#162544]">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Interactive Process Switcher (4774dbb SeaLenses layout & animations) */}
      <section className="relative overflow-hidden bg-[#F0F0E1] py-16 md:py-24 border-t border-[#DCE5EE]">
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 -right-36 h-[480px] w-[480px] -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(132,216,235,0.28),transparent)]"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 lg:grid-cols-[0.82fr_1.18fr]">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#4489BE]">
              THE INVESTIGATION PROCESS
            </p>
            <h2 className="mt-3 text-[clamp(30px,4.2vw,48px)] leading-[1.06] font-semibold tracking-[-0.035em] text-[#162544]">
              From the first signal
              <br />
              to the final decision.
            </h2>
            <p className="mt-3 text-sm md:text-base text-[#475569]">
              NIRNAY turns incident investigation into a structured, evidence-driven workflow.
            </p>

            <div
              role="tablist"
              aria-label="Investigation process steps"
              className="mt-7 space-y-2"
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
                  className={`relative flex w-full items-center gap-3 overflow-hidden rounded-xl border px-4 py-3 text-left transition-all cursor-pointer ${
                    lensIdx === j
                      ? "border-[#CBD8E6] bg-white shadow-2xs"
                      : "border-transparent bg-white/50 hover:bg-white/85"
                  }`}
                >
                  <span className="size-2.5 rounded-full shrink-0" style={{ background: l.color }} />
                  <span className="font-mono text-xs font-bold text-[#2C4A8F] shrink-0">{l.role}</span>
                  <span className="ml-auto text-sm font-semibold text-[#162544] truncate">{l.title}</span>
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

            <p className="mt-4 text-xs italic text-[#526580]">
              Investigation is autonomous. Execution remains under human control.
            </p>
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
                nirnay.ops/console · {activeLens.slug}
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

      {/* 4. THE NIRNAY INTERFACE */}
      <section className="bg-white py-16 md:py-20 border-t border-[#DCE5EE]">
        <div className="mx-auto max-w-6xl px-6 space-y-8">
          <div className="max-w-3xl space-y-2.5">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#2C4A8F]">
              THE NIRNAY INTERFACE
            </p>
            <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-[#162544]">
              One incident. One investigation. A complete operational picture.
            </h2>
            <p className="text-base text-[#475569]">
              NIRNAY organizes incident intelligence around the work engineers actually need to do.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {WORKSPACE_ITEMS.map((card) => (
              <button
                key={card.title}
                type="button"
                onClick={() => onNavigate("agent_ops", card.page)}
                className="text-left p-6 rounded-2xl panel-surface hover:border-[#4489BE] hover:-translate-y-0.5 transition-all space-y-3 cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <div className="p-2.5 rounded-xl panel-inset">{card.icon}</div>
                  <ArrowRight className="w-4 h-4 text-[#64748B] group-hover:text-[#2C4A8F] group-hover:translate-x-0.5 transition-all" />
                </div>
                <h3 className="text-base font-bold text-[#162544]">{card.title}</h3>
                <p className="text-sm text-[#475569] leading-relaxed">{card.desc}</p>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 5. SPECIALIZED AGENTS & OPERATIONAL GOVERNANCE (4774dbb 2-column grid) */}
      <section className="bg-[#F0F0E1] py-16 md:py-20 border-t border-[#DCE5EE]">
        <div className="mx-auto max-w-6xl px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#2C4A8F]">
                SPECIALIZED AGENTS. DISTINCT RESPONSIBILITIES.
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#162544]">
                Every agent has a job. Every finding has a purpose.
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {SPECIALIZED_AGENTS.map((ag) => (
                <div key={ag.role} className="p-5 rounded-2xl panel-surface space-y-2">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl panel-inset">{ag.icon}</div>
                    <h3 className="text-sm font-bold text-[#162544]">{ag.role}</h3>
                  </div>
                  <p className="text-[13px] text-[#475569] leading-relaxed">{ag.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-700">
                OPERATIONAL GOVERNANCE
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#162544]">
                Autonomous investigation. Human-authorised action.
              </h2>
              <p className="mt-2 text-sm text-[#475569] leading-relaxed">
                Operational autonomy should not become uncontrolled infrastructure access. NIRNAY investigates without
                taking ownership away from engineers.
              </p>
            </div>

            <div className="p-6 rounded-2xl panel-surface space-y-4">
              {GOVERNANCE_ITEMS.map((g) => (
                <div key={g.title} className="flex items-start gap-2.5 text-[13px]">
                  {g.icon}
                  <div>
                    <p className="font-bold text-[#162544]">{g.title}</p>
                    <p className="text-[#475569] leading-relaxed">{g.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. FAILURE DOMAINS & OUR PRINCIPLE */}
      <section className="bg-white py-16 md:py-20 border-t border-[#DCE5EE]">
        <div className="mx-auto max-w-6xl px-6 space-y-14">
          <div className="space-y-6">
            <div className="space-y-2">
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#4489BE]">
                FAILURE DOMAINS
              </p>
              <h2 className="text-3xl font-semibold tracking-tight text-[#162544]">
                Because failures don&apos;t respect system boundaries.
              </h2>
              <p className="text-sm md:text-base text-[#475569]">
                NIRNAY investigates incidents across the layers of modern data infrastructure.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {FAILURE_DOMAINS.map((fd) => (
                <div key={fd.title} className="p-5 rounded-2xl panel-surface space-y-2.5">
                  <div className="p-2 rounded-xl panel-inset w-fit">{fd.icon}</div>
                  <h3 className="font-mono text-xs font-bold tracking-wider text-[#2C4A8F]">{fd.title}</h3>
                  <p className="text-[13px] text-[#475569] leading-relaxed">{fd.desc}</p>
                </div>
              ))}
            </div>

            <p className="text-xs italic text-[#526580]">
              Across AWS · Microsoft Azure · Google Cloud and modern data platforms.
            </p>
          </div>

          <div className="mx-auto max-w-3xl text-center space-y-3 pt-4 border-t border-[#EAEFF5]">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#2C4A8F]">
              OUR PRINCIPLE
            </p>
            <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-[#162544]">
              Better investigations lead to better decisions.
            </h2>
            <p className="text-base text-[#475569] leading-relaxed">
              We believe engineers should spend less time reconstructing what happened and more time deciding what
              should happen next.
            </p>
            <p className="text-base text-[#475569] leading-relaxed">
              NIRNAY brings together the evidence, investigation and reasoning needed to make that possible.
            </p>
            <div className="pt-1 space-y-0.5 text-base">
              <p className="text-[#526580]">Not another layer of alerts.</p>
              <p className="font-semibold text-[#162544]">A better way to investigate what matters.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Deep Cobalt Navy Closing Pipeline3D + CTA + Footer (4774dbb SeaCta + SeaFooter) */}
      <section className="relative isolate overflow-hidden bg-gradient-to-b from-[#2C4A8F] to-[#162544] pt-20 pb-24 text-white md:pt-24 md:pb-24">
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-0 left-1/2 -z-10 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(132,216,235,0.22),transparent)]"
        />

        <div className="relative mx-auto max-w-4xl px-6 text-center">
          <Pipeline3D className="mx-auto mb-10 max-w-[500px]" />
          <h2 className="text-[clamp(34px,5vw,60px)] leading-[1.02] font-semibold tracking-[-0.04em]">
            The next incident is inevitable.
            <br />
            <span className="text-[#84D8EB]">The investigation doesn&apos;t have to be manual.</span>
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-base text-[#E2E8F0]">
            NIRNAY. From operational signals to informed decisions.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("agent_ops", "overview")}
              className="rounded-full bg-white hover:bg-[#F0F0E1] px-7 py-3.5 text-sm font-semibold text-[#162544] transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              Console
            </button>
            <button
              type="button"
              onClick={() => onNavigate("testing")}
              className="rounded-full border border-white/30 hover:bg-white/10 px-7 py-3.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              Test and Eval
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-[#162544] py-9 text-white/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-5 px-6 text-sm md:flex-row">
          <div className="flex items-center gap-2.5 text-white">
            <span className="grid size-8 place-items-center rounded-lg bg-white p-1 shadow-xs">
              <img src={nirnayLogo} alt="NIRNAY" className="w-full h-full object-contain" />
            </span>
            <span className="font-bold tracking-tight">NIRNAY</span>
            <span className="italic text-white/60 ml-1">From operational signals to informed decisions.</span>
          </div>
          <nav aria-label="Footer" className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onNavigate("agent_ops", "overview")}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Console
            </button>
            <button
              type="button"
              onClick={() => onNavigate("testing")}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Test and Eval
            </button>
            <button
              type="button"
              onClick={onOpenIngest}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Submit Signal
            </button>
          </nav>
          <p className="text-white/60 flex items-center gap-1.5 text-xs font-mono">
            <ShieldCheck className="w-3.5 h-3.5 text-[#84D8EB]" />
            Read-only by design · Human-authorised action
          </p>
        </div>
      </footer>
    </div>
  );
}
