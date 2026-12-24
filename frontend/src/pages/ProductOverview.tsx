import React, { useEffect, useState, type CSSProperties } from "react";
import { Activity, ArrowRight, ArrowUp, Brain, CheckCircle2, Clock, Database, FlaskConical, GitBranch, KeyRound, Layers, Lock, Search, Server, ShieldAlert, ShieldCheck, Terminal, Wrench, Presentation } from "lucide-react";
import type { ConnectorConfig, DashboardSummary, LlmStatus } from "../types";
import type { ExperienceMode, OpsPageId } from "../components/SidebarNav";
import { NoirScene, NoirWaves } from "../components/NoirScene";
import { PixelText } from "../components/PixelText";
import { SignalField } from "../components/SignalField";
import { ProofStrip } from "../components/ProofStrip";
import { KineticWords, Magnetic, Reveal, spotlightMove, usePointerVars } from "../components/Fx";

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
    icon: <Activity className="w-5 h-5 text-accent-soft" />,
  },
  {
    title: "Investigation",
    desc: "Correlated telemetry, execution history, system changes and evidence gathered across connected services.",
    page: "investigation",
    icon: <Search className="w-5 h-5 text-accent" />,
  },
  {
    title: "Root Cause Analysis",
    desc: "Trace the failure chain, distinguish symptoms from causes and understand downstream impact.",
    page: "investigation",
    icon: <GitBranch className="w-5 h-5 text-accent-soft" />,
  },
  {
    title: "Remediation Proposals",
    desc: "Turn findings into proposed changes with validation steps, risks and rollback guidance.",
    page: "remediation",
    icon: <Wrench className="w-5 h-5 text-accent" />,
  },
  {
    title: "Approval & Control",
    desc: "Keep consequential operations under engineering authority. Review proposed changes through a mandatory human-approval gate.",
    page: "approval",
    icon: <ShieldCheck className="w-5 h-5 text-emerald-400" />,
  },
];

const WORKFLOW_LENSES = [
  {
    id: "signal",
    role: "01 / SIGNAL",
    title: "Signal arrives and is correlated.",
    color: "var(--color-accent)",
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
    color: "var(--color-accent-soft)",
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
    color: "var(--color-accent)",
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
    color: "var(--color-accent-soft)",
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
    color: "var(--color-accent)",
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
    color: "var(--color-ink)",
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
    icon: <Activity className="w-5 h-5 text-accent-soft" />,
    desc: "Correlates abnormal signals, identifies incident boundaries and classifies failures.",
  },
  {
    role: "Investigation Agent",
    icon: <Search className="w-5 h-5 text-accent" />,
    desc: "Retrieves relevant evidence across logs, metrics, traces and infrastructure history.",
  },
  {
    role: "Challenger & Verifier Agents",
    icon: <ShieldAlert className="w-5 h-5 text-amber-400" />,
    desc: "Challenge suspected root causes, search for contradictory evidence and validate findings before diagnosis.",
  },
  {
    role: "RCA Agent",
    icon: <Brain className="w-5 h-5 text-accent-soft" />,
    desc: "Builds the causal chain, identifies affected components and establishes diagnostic confidence.",
  },
  {
    role: "Remediation Agent",
    icon: <Wrench className="w-5 h-5 text-accent" />,
    desc: "Prepares minimal, evidence-backed changes with impact, validation and rollback guidance.",
  },
  {
    role: "Approval Agent",
    icon: <ShieldCheck className="w-5 h-5 text-emerald-400" />,
    desc: "Structures investigation results and proposed changes into a reviewable approval package.",
  },
];

const GOVERNANCE_ITEMS = [
  {
    title: "Evidence before recommendations.",
    desc: "Every proposed diagnosis is backed by traceable evidence.",
    icon: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />,
  },
  {
    title: "Read-only by design.",
    desc: "Agents inspect connected systems without modifying production resources.",
    icon: <Lock className="w-4 h-4 text-accent-soft shrink-0 mt-0.5" />,
  },
  {
    title: "Approval before execution.",
    desc: "No proposed remediation is applied automatically.",
    icon: <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />,
  },
  {
    title: "Bounded investigation.",
    desc: "Controlled tool access, execution budgets and investigation limits.",
    icon: <Clock className="w-4 h-4 text-accent-soft shrink-0 mt-0.5" />,
  },
  {
    title: "Traceable decisions.",
    desc: "Agent activity, evidence retrieval and human decisions remain auditable.",
    icon: <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />,
  },
];

const FAILURE_DOMAINS = [
  {
    title: "DATA & TRANSFORMATIONS",
    desc: "SQL, pipeline failures, transformations, broken models and unexpected data conditions.",
    icon: <Database className="w-5 h-5 text-accent-soft" />,
  },
  {
    title: "IDENTITY & ACCESS",
    desc: "Authentication errors, permission changes, connectivity and access misconfigurations.",
    icon: <KeyRound className="w-5 h-5 text-accent" />,
  },
  {
    title: "SCHEMA & CONTRACTS",
    desc: "Schema evolution, contract violations, unexpected source changes and data incompatibilities.",
    icon: <Layers className="w-5 h-5 text-accent-soft" />,
  },
  {
    title: "INFRASTRUCTURE & DEPENDENCIES",
    desc: "Service degradation, cloud failures, API rate limits and cascading operational issues.",
    icon: <Server className="w-5 h-5 text-accent" />,
  },
];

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
      <div className="relative overflow-hidden rounded-2xl border border-line bg-canvas p-6">
        <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent to-transparent" />
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <p className="eyebrow !text-accent-soft">{lens.role}</p>
            <p className="mt-2.5 text-xl font-medium leading-snug tracking-tight text-strong md:text-2xl">{lens.headline}</p>
          </div>
          <PixelText
            text={String(WORKFLOW_LENSES.findIndex((l) => l.id === lens.id) + 1).padStart(2, "0")}
            className="h-9 w-auto shrink-0 text-line-strong"
          />
        </div>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-ink-2">{lens.summary}</p>

      <div className="mt-4 grid grid-cols-3 gap-3">
        {lens.kpis.map(([k, val]) => (
          <div key={k} className="rounded-xl border border-line bg-inset p-3">
            <p className="text-[11px] font-medium tracking-wide text-mute-2 uppercase">{k}</p>
            <p className="mt-0.5 font-mono text-sm md:text-base font-bold text-ink">{val}</p>
          </div>
        ))}
      </div>

      {/* Live Agent Console Output Preview */}
      <div className="mt-4 rounded-2xl border border-line bg-canvas p-4 text-left text-xs font-mono text-ink-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-strong/10">
          <span className="inline-flex items-center gap-1.5 text-accent-2 font-semibold">
            <Terminal className="w-3.5 h-3.5" />
            Live Agent Console
          </span>
          <div className="flex items-center gap-2 text-[11px]">
            <span
              className={`px-2 py-0.5 rounded-full border ${
                llmStatus?.key_configured
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                  : "bg-amber-500/10 border-amber-500/30 text-amber-300"
              }`}
            >
              {llmStatus?.key_configured
                ? `LLM: ${llmStatus.model_id}`
                : `${llmStatus?.provider?.toUpperCase() ?? "LLM"} Fallback (No Key)`}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-strong/10 border border-strong/15 text-faint">
              Connectors: {connectedCount}/{totalConnectors}
            </span>
          </div>
        </div>
        <div className="space-y-1.5 max-h-28 overflow-y-auto leading-relaxed">
          {recentLines.length > 0 ? (
            recentLines.map((ev, i) => (
              <div key={ev.event_id || i} className="truncate">
                <span className="text-accent-2">[{ev.agent}]</span>{" "}
                <span className="text-strong/90">{ev.message}</span>
              </div>
            ))
          ) : (
            <div className="text-strong/75">
              [AgentOrchestrator] Ready — awaiting operational signal (read-only boundary active).
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-line bg-inset px-3.5 py-2.5">
          <span className="font-mono font-semibold uppercase text-mute-2">Inputs: </span>
          <span className="text-ink">{lens.inputs}</span>
        </div>
        <div className="rounded-xl border border-line bg-inset px-3.5 py-2.5">
          <span className="font-mono font-semibold uppercase text-accent-soft">Outputs: </span>
          <span className="text-ink">{lens.outputs}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-inset px-4 py-2 text-sm text-mute">
        <span>Inspect live telemetry, RCA &amp; evaluation runs…</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenTesting}
            className="inline-flex items-center gap-1.5 rounded-full bg-surface hover:bg-hover border border-line-strong px-3.5 py-1.5 text-xs font-semibold text-accent-soft cursor-pointer transition-colors"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Test and Eval
          </button>
          <button
            type="button"
            onClick={onOpenOps}
            className="inline-flex items-center gap-1.5 rounded-full bg-strong hover:bg-ink-hover px-4 py-1.5 text-xs font-semibold text-canvas cursor-pointer transition-colors"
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
  onOpenPitch,
}: {
  summary: DashboardSummary | null;
  llmStatus: LlmStatus | null;
  connectors: ConnectorConfig[];
  onNavigate: (mode: ExperienceMode, page?: OpsPageId) => void;
  onOpenIngest: () => void;
  onOpenPitch: () => void;
}) {
  const [lensIdx, setLensIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(() => setLensIdx((x) => (x + 1) % WORKFLOW_LENSES.length), 4500);
    return () => window.clearTimeout(t);
  }, [lensIdx, paused]);

  const activeLens = WORKFLOW_LENSES[lensIdx] ?? WORKFLOW_LENSES[0];
  const heroPointer = usePointerVars<HTMLElement>();

  return (
    <div className="min-h-screen overflow-x-clip bg-canvas text-ink" onPointerMove={spotlightMove}>
      {/* 1. HERO — pixel wordmark, statement row, line-art scene */}
      <section
        ref={heroPointer.ref}
        onPointerMove={heroPointer.onPointerMove}
        onPointerLeave={heroPointer.onPointerLeave}
        className="grain relative isolate overflow-hidden bg-canvas"
      >
        <div aria-hidden className="aurora">
          <b className="a1"><i /></b>
          <b className="a2"><i /></b>
        </div>
        <div
          aria-hidden
          className="absolute inset-0 -z-[5] opacity-60 [mask-image:linear-gradient(to_bottom,black_0%,black_45%,transparent_75%)]"
        >
          <SignalField />
        </div>

        <div className="mx-auto max-w-[1500px] px-6 pt-8 sm:px-10 md:pt-12">
          <h1 className="sr-only">NIRNAY. An incident is an event. Understanding it is the work.</h1>
          <PixelText text="NIRNAY" animate scan className="block h-auto w-full text-strong" />

          <div className="mt-8 border-t border-line md:mt-10" />

          <div className="grid items-end gap-8 py-8 md:py-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="eyebrow sea-in" style={d(0.1)}>
                <span className="mr-2 inline-block size-1.5 rounded-full bg-accent align-middle" />
                Agentic incident intelligence
              </p>
              <p className="mt-5 text-[clamp(28px,3.6vw,52px)] font-medium leading-[1.06] tracking-[-0.035em] text-strong">
                <KineticWords text="An incident is an event." />
                <br />
                <span className="text-mute-3">
                  <KineticWords text="Understanding it is the work." start={5} />
                </span>
              </p>
              <p className="sea-in mt-5 max-w-xl text-[15px] leading-relaxed text-mute" style={d(0.7)}>
                Turn fragmented signals into clear root causes and actionable decisions. Investigate the cause.
                Control the response.
              </p>
            </div>

            <div className="sea-in flex flex-col gap-4 lg:col-span-5 lg:items-end" style={d(0.8)}>
              <div className="flex flex-wrap gap-2 lg:justify-end">
                {["Read-only by design", "Approval before execution"].map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] text-mute"
                  >
                    <span className="size-1.5 rounded-full bg-emerald-400" />
                    {t}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                <Magnetic>
                  <button
                    type="button"
                    onClick={() => onNavigate("agent_ops", "overview")}
                    className="group inline-flex h-12 items-center gap-3 rounded-full bg-strong pl-6 pr-1.5 text-sm font-semibold text-canvas transition-colors hover:bg-ink-hover cursor-pointer"
                  >
                    Open Console
                    <span className="grid size-9 place-items-center rounded-full bg-canvas text-strong transition-transform group-hover:translate-x-0.5">
                      <ArrowRight className="size-4" />
                    </span>
                  </button>
                </Magnetic>
                <Magnetic>
                  <button
                    type="button"
                    onClick={onOpenPitch}
                    className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-transparent px-5 text-sm font-medium text-strong transition-colors hover:border-accent hover:text-accent-soft cursor-pointer"
                  >
                    <Presentation className="size-4 text-accent" />
                    Watch the pitch
                  </button>
                </Magnetic>
                <Magnetic>
                  <button
                    type="button"
                    onClick={() => onNavigate("agent_ops", "investigation")}
                    className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-transparent px-5 text-sm font-medium text-strong transition-colors hover:border-accent hover:text-accent-soft cursor-pointer"
                  >
                    <FlaskConical className="size-4 text-accent" />
                    Test &amp; Eval
                  </button>
                </Magnetic>
              </div>
            </div>
          </div>
        </div>

        <div className="relative mx-auto max-w-[1600px] overflow-hidden">
          <div className="tilt-stage">
            <NoirScene className="block h-auto w-full min-w-[960px] md:min-w-0" />
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent to-canvas" />
        </div>
      </section>

      <ProofStrip
        incidents={summary?.total_incidents ?? 0}
        coveragePct={Math.round((summary?.mean_evidence_coverage ?? 0) * 100)}
      />

      {/* 2. THE REAL PROBLEM */}
      <section className="sect guides bg-canvas py-20 md:py-28 border-t border-line">
        <div className="mx-auto max-w-[1500px] px-6 sm:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-4">
            <p className="eyebrow"><span className="mr-3 text-accent">02</span>THE REAL PROBLEM</p>
            <h2 className="text-[clamp(30px,4vw,54px)] font-medium tracking-[-0.04em] leading-[1.04] text-strong">
              We&apos;ve automated monitoring. We haven&apos;t automated understanding.
            </h2>
            <p className="text-base text-mute leading-relaxed">
              Modern infrastructure produces more telemetry than ever. Yet when something breaks, engineers are still
              left connecting fragmented signals, searching across tools and manually reconstructing what happened.
            </p>
            <div className="p-5 rounded-2xl bg-inset border border-line space-y-1.5 text-sm text-ink-2">
              <p>Hours can disappear between the first alert and a meaningful explanation.</p>
              <p>The missing piece isn&apos;t another monitoring dashboard.</p>
              <p className="font-semibold text-ink">
                It&apos;s an investigation layer that connects the evidence.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <p className="text-sm font-semibold text-accent-soft">
              What an incident demands, but the tools rarely deliver.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {REAL_PROBLEM_BULLETS.map((item, idx) => (
                <Reveal key={item} delay={idx * 70} className="h-full">
                  <div className="spot h-full p-4 rounded-2xl panel-surface flex items-start gap-3 transition-all hover:-translate-y-0.5">
                    <span className="font-mono text-xs font-bold text-accent mt-0.5 shrink-0">0{idx + 1} —</span>
                    <span className="text-sm font-medium text-ink">{item}</span>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Interactive Process Switcher (4774dbb SeaLenses layout & animations) */}
      <section className="sect guides overflow-hidden bg-canvas py-20 md:py-28 border-t border-line">
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 -right-36 h-[480px] w-[480px] -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(79,148,255,0.10),transparent)]"
        />
        <div className="relative mx-auto grid max-w-[1500px] items-center gap-12 px-6 sm:px-10 lg:grid-cols-[0.82fr_1.18fr]">
          <div className="min-w-0">
            <p className="eyebrow"><span className="mr-3 text-accent">03</span>THE INVESTIGATION PROCESS</p>
            <h2 className="mt-3 text-[clamp(30px,4vw,54px)] font-medium tracking-[-0.04em] leading-[1.04] text-strong">
              From the first signal
              <br />
              to the final decision.
            </h2>
            <p className="mt-3 text-sm md:text-base text-mute">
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
                      ? "border-line-strong bg-surface shadow-2xs"
                      : "border-transparent bg-transparent hover:bg-strong/[0.04]"
                  }`}
                >
                  <span className={`size-2 rounded-full shrink-0 transition-colors ${lensIdx === j ? "bg-accent shadow-[0_0_10px_2px_rgba(79,148,255,0.6)]" : "bg-line-strong"}`} />
                  <span className="font-mono text-xs font-bold text-accent-soft shrink-0">{l.role}</span>
                  <span className="ml-auto text-sm font-semibold text-ink truncate">{l.title}</span>
                  {lensIdx === j && !paused && (
                    <span
                      key={`prog-${lensIdx}`}
                      aria-hidden
                      className="absolute bottom-0 left-0 h-0.5 w-full origin-left"
                      style={{ background: "var(--color-accent)", animation: "sea-progress 4.5s linear both" }}
                    />
                  )}
                </button>
              ))}
            </div>

            <p className="mt-4 text-xs italic text-mute-2">
              Investigation is autonomous. Execution remains under human control.
            </p>
          </div>

          <div
            className="min-w-0 overflow-hidden rounded-[28px] border border-line bg-surface shadow-[0_40px_100px_-40px_rgba(79,148,255,0.25)]"
            role="tabpanel"
          >
            <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
              {[0, 1, 2].map((c) => (
                <span key={c} className="size-2.5 rounded-full bg-line-strong" />
              ))}
              <span className="mx-auto rounded-full bg-canvas px-4 py-1 font-mono text-xs text-mute">
                nirnay.ops/console · {activeLens.slug}
              </span>
            </div>
            <LensPreview
              lens={activeLens}
              summary={summary}
              llmStatus={llmStatus}
              connectors={connectors}
              onOpenOps={() => onNavigate("agent_ops", "investigation")}
              onOpenTesting={() => onNavigate("agent_ops", "investigation")}
            />
          </div>
        </div>
      </section>

      {/* 4. THE NIRNAY INTERFACE */}
      <section className="sect guides bg-canvas py-20 md:py-28 border-t border-line">
        <div className="mx-auto max-w-[1500px] px-6 sm:px-10 space-y-8">
          <div className="max-w-3xl space-y-2.5">
            <p className="eyebrow"><span className="mr-3 text-accent">04</span>THE NIRNAY INTERFACE</p>
            <h2 className="text-[clamp(30px,4vw,54px)] font-medium tracking-[-0.04em] leading-[1.04] text-strong">
              One incident. One investigation. A complete operational picture.
            </h2>
            <p className="text-base text-mute">
              NIRNAY organizes incident intelligence around the work engineers actually need to do.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {WORKSPACE_ITEMS.map((card, idx) => (
              <Reveal key={card.title} delay={idx * 80} className="h-full">
              <button
                type="button"
                onClick={() => onNavigate("agent_ops", card.page)}
                className="spot h-full w-full text-left p-6 rounded-2xl panel-surface hover:border-accent hover:-translate-y-0.5 transition-all space-y-3 cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <div className="p-2.5 rounded-xl panel-inset">{card.icon}</div>
                  <ArrowRight className="w-4 h-4 text-mute-3 group-hover:text-accent-soft group-hover:translate-x-0.5 transition-all" />
                </div>
                <h3 className="text-base font-bold text-ink">{card.title}</h3>
                <p className="text-sm text-mute leading-relaxed">{card.desc}</p>
              </button>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 5. SPECIALIZED AGENTS & OPERATIONAL GOVERNANCE (4774dbb 2-column grid) */}
      <section className="sect guides bg-canvas py-20 md:py-28 border-t border-line">
        <div className="mx-auto max-w-[1500px] px-6 sm:px-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div>
              <p className="eyebrow"><span className="mr-3 text-accent">05</span>SPECIALIZED AGENTS. DISTINCT RESPONSIBILITIES.</p>
              <h2 className="mt-3 text-[clamp(28px,3.2vw,44px)] font-medium tracking-[-0.035em] leading-[1.06] text-strong">
                Every agent has a job. Every finding has a purpose.
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {SPECIALIZED_AGENTS.map((ag, idx) => (
                <Reveal key={ag.role} delay={idx * 70} className="h-full">
                  <div className="spot h-full p-5 rounded-2xl panel-surface space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl panel-inset">{ag.icon}</div>
                      <h3 className="text-sm font-bold text-ink">{ag.role}</h3>
                    </div>
                    <p className="text-[13px] text-mute leading-relaxed">{ag.desc}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div>
              <p className="eyebrow"><span className="mr-3 text-accent">06</span>OPERATIONAL GOVERNANCE</p>
              <h2 className="mt-3 text-[clamp(28px,3.2vw,44px)] font-medium tracking-[-0.035em] leading-[1.06] text-strong">
                Autonomous investigation. Human-authorised action.
              </h2>
              <p className="mt-2 text-sm text-mute leading-relaxed">
                Operational autonomy should not become uncontrolled infrastructure access. NIRNAY investigates without
                taking ownership away from engineers.
              </p>
            </div>

            <div className="p-6 rounded-2xl panel-surface space-y-4">
              {GOVERNANCE_ITEMS.map((g) => (
                <div key={g.title} className="flex items-start gap-2.5 text-[13px]">
                  {g.icon}
                  <div>
                    <p className="font-bold text-ink">{g.title}</p>
                    <p className="text-mute leading-relaxed">{g.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. FAILURE DOMAINS & OUR PRINCIPLE */}
      <section className="sect guides bg-canvas py-20 md:py-28 border-t border-line">
        <div className="mx-auto max-w-[1500px] px-6 sm:px-10 space-y-14">
          <div className="space-y-6">
            <div className="space-y-2">
              <p className="eyebrow"><span className="mr-3 text-accent">07</span>FAILURE DOMAINS</p>
              <h2 className="text-3xl font-semibold tracking-tight text-ink">
                Because failures don&apos;t respect system boundaries.
              </h2>
              <p className="text-sm md:text-base text-mute">
                NIRNAY investigates incidents across the layers of modern data infrastructure.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {FAILURE_DOMAINS.map((fd, idx) => (
                <Reveal key={fd.title} delay={idx * 80} className="h-full">
                  <div className="spot h-full p-5 rounded-2xl panel-surface space-y-2.5">
                    <div className="p-2 rounded-xl panel-inset w-fit">{fd.icon}</div>
                    <h3 className="font-mono text-xs font-bold tracking-wider text-accent-soft">{fd.title}</h3>
                    <p className="text-[13px] text-mute leading-relaxed">{fd.desc}</p>
                  </div>
                </Reveal>
              ))}
            </div>

            <p className="text-xs italic text-mute-2">
              Across AWS · Microsoft Azure · Google Cloud and modern data platforms.
            </p>
          </div>

          <div className="mx-auto max-w-3xl text-center space-y-3 pt-4 border-t border-line-soft">
            <p className="eyebrow"><span className="mr-3 text-accent">08</span>OUR PRINCIPLE</p>
            <h2 className="text-[clamp(30px,4vw,54px)] font-medium tracking-[-0.04em] leading-[1.04] text-strong">
              Better investigations lead to better decisions.
            </h2>
            <p className="text-base text-mute leading-relaxed">
              We believe engineers should spend less time reconstructing what happened and more time deciding what
              should happen next.
            </p>
            <p className="text-base text-mute leading-relaxed">
              NIRNAY brings together the evidence, investigation and reasoning needed to make that possible.
            </p>
            <div className="pt-1 space-y-0.5 text-base">
              <p className="text-mute-2">Not another layer of alerts.</p>
              <p className="font-semibold text-ink">A better way to investigate what matters.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. CLOSING — statement, CTA, ghost wordmark footer */}
      <section className="grain relative isolate overflow-hidden border-t border-line bg-canvas pt-24 md:pt-32">
        <div aria-hidden className="aurora">
          <b className="a1" style={{ top: "20%", left: "-4%" }}><i /></b>
          <b className="a2" style={{ top: "26%" }}><i /></b>
        </div>
        <div
          aria-hidden
          className="absolute inset-0 -z-[5] opacity-70 [mask-image:linear-gradient(to_bottom,transparent_0%,black_30%,black_70%,transparent_100%)]"
        >
          <SignalField />
        </div>

        <Reveal className="relative mx-auto max-w-5xl px-6 text-center">
          <p className="eyebrow">
            <span className="mr-2 inline-block size-1.5 rounded-full bg-accent align-middle" />
            Ready when the next one fires
          </p>
          <h2 className="mt-6 text-[clamp(36px,6vw,84px)] font-medium leading-[1] tracking-[-0.045em] text-strong">
            The next incident is inevitable.
            <br />
            <span className="text-mute-3">The investigation doesn&apos;t have to be manual.</span>
          </h2>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
            <Magnetic>
              <button
                type="button"
                onClick={() => onNavigate("agent_ops", "overview")}
                className="group inline-flex h-12 items-center gap-3 rounded-full bg-strong pl-6 pr-1.5 text-sm font-semibold text-canvas transition-colors hover:bg-ink-hover cursor-pointer"
              >
                Open Console
                <span className="grid size-9 place-items-center rounded-full bg-canvas text-strong transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" />
                </span>
              </button>
            </Magnetic>
            <Magnetic>
              <button
                type="button"
                onClick={onOpenPitch}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong px-6 text-sm font-medium text-strong transition-colors hover:border-accent hover:text-accent-soft cursor-pointer"
              >
                <Presentation className="size-4 text-accent" />
                Watch the pitch
              </button>
            </Magnetic>
            <Magnetic>
              <button
                type="button"
                onClick={() => onNavigate("agent_ops", "investigation")}
                className="inline-flex h-12 items-center rounded-full border border-line-strong px-6 text-sm font-medium text-strong transition-colors hover:border-accent hover:text-accent-soft cursor-pointer"
              >
                Test &amp; Eval
              </button>
            </Magnetic>
          </div>
        </Reveal>

        {/* footer */}
        <footer className="relative mx-auto mt-24 max-w-[1500px] px-6 sm:px-10 md:mt-32">
          <PixelText text="NIRNAY" className="block h-auto w-full text-ghost" />
          <div className="mt-8 border-t border-line" />
          <div className="flex flex-col items-start justify-between gap-6 py-7 text-sm text-mute-2 md:flex-row md:items-center">
            <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-7 gap-y-3">
              <span>© 2027 NIRNAY</span>
              <button type="button" onClick={() => onNavigate("agent_ops", "overview")} className="transition-colors hover:text-strong cursor-pointer">Console</button>
              <button type="button" onClick={() => onNavigate("agent_ops", "investigation")} className="transition-colors hover:text-strong cursor-pointer">Test &amp; Eval</button>
              <button type="button" onClick={onOpenPitch} className="transition-colors hover:text-strong cursor-pointer">Pitch</button>
              <button type="button" onClick={onOpenIngest} className="transition-colors hover:text-strong cursor-pointer">Submit Signal</button>
            </nav>
            <div className="flex flex-wrap items-center gap-3">
              <span className="hidden text-mute-3 lg:inline">From operational signals to informed decisions</span>
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px]">
                <ShieldCheck className="size-3.5 text-accent" />
                Human-authorised action
              </span>
              <button
                type="button"
                aria-label="Back to top"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                className="grid size-12 place-items-center rounded-full bg-strong text-canvas transition-colors hover:bg-ink-hover cursor-pointer"
              >
                <ArrowUp className="size-5" />
              </button>
            </div>
          </div>
        </footer>
        <NoirWaves className="block h-auto w-full" />
      </section>
    </div>
  );
}
