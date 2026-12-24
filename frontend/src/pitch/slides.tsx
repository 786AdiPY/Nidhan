import React from "react";
import {
  ArrowRight,
  Check,
  Cloud,
  Eye,
  FileSearch,
  FileText,
  GitBranch,
  Hourglass,
  KeyRound,
  Layers,
  Plug,
  Quote,
  Repeat,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  UserCheck,
  Users,
  Activity,
  Database,
  Settings2,
} from "lucide-react";
import { PixelNumber, PixelText } from "../components/PixelText";
import type { Look } from "./gpu";
import { ParticleWordmark } from "./Particles";
import { Replay } from "./replay";
import { B, R, useStep } from "./steps";

export interface DeckActions {
  onClose: () => void;
  onOpenConsole: () => void;
  onRunInvestigation: () => void;
}

export interface SlideDef {
  id: string;
  title: string;
  notes: string;
  /** Number of build steps after the slide first appears (0 = static). */
  steps: number;
  look: Look;
  render: () => React.ReactNode;
}

/* ------------------------------------------------------------------ */
/* Shared pieces (all sizes are in the 1920 × 1080 design space)       */
/* ------------------------------------------------------------------ */
const CARD =
  "rounded-[28px] border border-line bg-[color-mix(in_srgb,var(--color-surface)_90%,transparent)] shadow-[var(--panel-highlight)]";

function Frame({ n, label, children }: { n: string; label: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col px-[120px] pb-[104px] pt-[112px]">
      <R d={0}>
        <div className="flex items-center gap-5 font-mono text-[22px] uppercase tracking-[0.26em] text-mute">
          <span className="text-accent">{n}</span>
          <span className="h-px w-16 bg-line-strong" />
          {label}
        </div>
      </R>
      {children}
    </div>
  );
}

function H({ children, size = 92 }: { children: React.ReactNode; size?: number }) {
  return (
    <R d={1}>
      <h2 className="mt-10 max-w-[1680px] font-semibold text-strong" style={{ fontSize: size, lineHeight: 1.03, letterSpacing: "-0.035em" }}>
        {children}
      </h2>
    </R>
  );
}

function Lead({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <R d={2}>
      <p className={`mt-8 max-w-[1300px] text-[34px] leading-[1.45] text-mute ${className}`}>{children}</p>
    </R>
  );
}

const Mono = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <span className={`font-mono tracking-[0.04em] ${className}`}>{children}</span>
);

function Dot({ tone }: { tone: "alert" | "ok" | "accent" | "mute" }) {
  const c = { alert: "bg-rose-400", ok: "bg-emerald-400", accent: "bg-accent", mute: "bg-mute-3" }[tone];
  return <span className={`inline-block size-[14px] rounded-full ${c}`} />;
}

/* ------------------------------------------------------------------ */
/* 01 — Title                                                          */
/* ------------------------------------------------------------------ */
function Title() {
  return (
    <div className="absolute inset-0 flex flex-col justify-between px-[120px] pb-[96px] pt-[120px]">
      <R d={0}>
        <div className="flex items-center gap-5 font-mono text-[22px] uppercase tracking-[0.26em] text-mute">
          <span className="text-accent">01</span>
          <span className="h-px w-16 bg-line-strong" />
          Product pitch
        </div>
      </R>
      <div>
        <ParticleWordmark />
        <R d={5}>
          <p className="mt-16 max-w-[1500px] text-[60px] font-medium leading-[1.12] tracking-[-0.03em] text-strong">
            Incident intelligence for data platforms.
          </p>
        </R>
        <R d={6}>
          <p className="mt-6 max-w-[1300px] text-[32px] leading-[1.45] text-mute">
            It traces an alert back to its root cause, cites the evidence, proposes the fix — and stops for a human to decide.
          </p>
        </R>
      </div>
      <R d={8}>
        <div className="flex items-center gap-4">
          {["Read-only", "Evidence-grounded", "Human-approved"].map((t) => (
            <span key={t} className="inline-flex items-center gap-3 rounded-full border border-line-strong px-7 py-3.5 text-[24px] text-ink-2">
              <Dot tone="accent" />
              {t}
            </span>
          ))}
        </div>
      </R>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 02 — Problem                                                        */
/* ------------------------------------------------------------------ */
const CHAIN = [
  { name: "Source DB", sub: "orders" },
  { name: "CDC ingest", sub: "schema changed here" },
  { name: "Transform", sub: "SQL models" },
  { name: "Revenue mart", sub: "aggregates" },
  { name: "Exec dashboard", sub: "what people see" },
];
const NODE_W = 280;
const NODE_GAP = 70;

function Problem() {
  const step = useStep();
  const evidence = [
    { icon: FileText, label: "Logs" },
    { icon: Activity, label: "Metrics" },
    { icon: Database, label: "Pipeline metadata" },
    { icon: GitBranch, label: "Git diffs" },
    { icon: Settings2, label: "Config history" },
    { icon: Cloud, label: "Cloud & IAM events" },
  ];
  const cx = (i: number) => i * (NODE_W + NODE_GAP) + NODE_W / 2;
  return (
    <Frame n="02" label="The problem">
      <H>The alert fires where the fault isn’t.</H>
      <Lead>On a modern data platform, a fault upstream surfaces as a stale dashboard or an SLA breach several hops away.</Lead>

      <R d={3}>
        <div className="relative mt-[60px]" style={{ width: 5 * NODE_W + 4 * NODE_GAP, height: 250 }}>
          {CHAIN.map((n, i) => {
            const fault = i === 1;
            const alert = i === 4;
            return (
              <React.Fragment key={n.name}>
                <div
                  className={`absolute top-0 flex h-[138px] flex-col justify-center rounded-[24px] border px-7 transition-colors duration-500 ${CARD} ${
                    fault ? "ps-fault" : ""
                  }`}
                  style={{ left: i * (NODE_W + NODE_GAP), width: NODE_W }}
                  data-fault={fault && step >= 2 ? "true" : "false"}
                >
                  <span className="text-[30px] font-semibold tracking-tight text-strong">{n.name}</span>
                  <span className="mt-1 text-[22px] text-mute">{n.sub}</span>
                  {alert && (
                    <B at={1} className="absolute -right-3 -top-3">
                      <span className="grid size-[34px] place-items-center rounded-full bg-rose-400 text-[20px] font-bold text-canvas ps-ping">!</span>
                    </B>
                  )}
                </div>
                {i < CHAIN.length - 1 && (
                  <svg className="absolute top-[69px]" style={{ left: i * (NODE_W + NODE_GAP) + NODE_W, width: NODE_GAP, height: 2, overflow: "visible" }} aria-hidden="true">
                    <line x1="8" y1="1" x2={NODE_GAP - 8} y2="1" stroke="var(--color-mute-3)" strokeWidth="2" />
                    <path d={`M${NODE_GAP - 16} -7 L${NODE_GAP - 6} 1 L${NODE_GAP - 16} 9`} fill="none" stroke="var(--color-mute-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <line x1="8" y1="1" x2={NODE_GAP - 8} y2="1" stroke="var(--color-accent)" strokeWidth="2.5" className="ps-flow" strokeDasharray="6 24" />
                  </svg>
                )}
              </React.Fragment>
            );
          })}

          <B at={1} className="absolute top-[166px]" style={{ left: cx(4) - 170, width: 340 }}>
            <span className="inline-flex items-center gap-3 rounded-full border border-line-strong bg-canvas px-6 py-3 text-[24px] text-strong">
              <Dot tone="alert" /> Alert: dashboard stale
            </span>
          </B>
          <B at={2} className="absolute top-[166px]" style={{ left: cx(1) - 200, width: 400 }}>
            <span className="inline-flex items-center gap-3 rounded-full border border-accent bg-canvas px-6 py-3 text-[24px] text-strong">
              <Dot tone="accent" /> Root cause: schema change
            </span>
          </B>
          <B at={2} className="absolute top-[236px]" style={{ left: cx(1), width: cx(4) - cx(1) }}>
            <div className="relative h-px w-full border-t-2 border-dashed border-line-strong">
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-canvas px-5 font-mono text-[20px] uppercase tracking-[0.2em] text-mute">
                3 hops apart
              </span>
            </div>
          </B>
        </div>
      </R>

      <B at={3} className="mt-auto">
        <div className="flex flex-col gap-7">
          <p className="text-[30px] leading-[1.35] text-mute">
            The proof is spread across six systems — and on-call stitches it together by hand.
          </p>
          <div className="flex flex-wrap gap-3.5">
            {evidence.map((e) => (
              <span key={e.label} className="inline-flex items-center gap-3 rounded-full border border-line px-6 py-3 text-[24px] text-ink-2">
                <e.icon className="size-[24px] text-accent" />
                {e.label}
              </span>
            ))}
          </div>
        </div>
      </B>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 03 — Product                                                        */
/* ------------------------------------------------------------------ */
function Product() {
  const cols = [
    { icon: Search, title: "Investigate", body: "Correlates the alerts, then sweeps logs, metrics, lineage, git, config and cloud status with 14 read-only tools." },
    { icon: Quote, title: "Prove", body: "Every finding becomes a numbered, hashed evidence item. Structured claims without a citation are rejected." },
    { icon: UserCheck, title: "Hand off", body: "One screen: root cause, blast radius, proposed fix, risks and rollback — then a mandatory human decision." },
  ];
  return (
    <Frame n="03" label="The product">
      <H size={104}>
        NIRNAY investigates.
        <br />
        <span className="text-accent-soft">You decide.</span>
      </H>
      <div className="mt-auto grid grid-cols-3 gap-8">
        {cols.map((c, i) => (
          <B key={c.title} at={i + 1} className={`${CARD} p-12`}>
            <c.icon className="size-[52px] text-accent" strokeWidth={1.5} />
            <h3 className="mt-9 text-[48px] font-semibold tracking-[-0.025em] text-strong">{c.title}</h3>
            <p className="mt-5 text-[28px] leading-[1.45] text-mute">{c.body}</p>
          </B>
        ))}
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 04 — Workflow                                                       */
/* ------------------------------------------------------------------ */
const AGENTS = [
  { name: "Detection", body: "Correlates alerts, rates severity, exits early on false alarms." },
  { name: "Investigation", body: "Runs read-only tools; logs every artifact as EV-###." },
  { name: "Hypothesis", body: "Proposes 2–3 competing causes, each tied to evidence." },
  { name: "Challenger", body: "Tries to disprove each one: timing, baselines, lineage." },
  { name: "Verifier", body: "Scores coverage and conflicts; loops back if the case is thin." },
  { name: "Root cause", body: "Separates symptom from cause; rejects uncited claims." },
  { name: "Remediation", body: "Proposes the minimal fix. Never applies it." },
  { name: "Approval", body: "Halts at a human gate: approve, reject, or dig deeper." },
];

function Workflow() {
  return (
    <Frame n="04" label="How it works">
      <H>Eight agent stages, one case file.</H>
      <div className="mt-auto">
        <div className="grid grid-cols-4 gap-x-9 gap-y-8">
          {AGENTS.map((a, i) => (
            <B key={a.name} at={Math.floor(i / 2) + 1} className="relative">
              <div className={`${CARD} h-[270px] p-8`}>
                <div className="flex items-center justify-between">
                  <Mono className="text-[22px] text-accent">{String(i + 1).padStart(2, "0")}</Mono>
                  {a.name === "Verifier" && (
                    <span className="inline-flex items-center gap-2 font-mono text-[18px] uppercase tracking-[0.16em] text-mute">
                      <Repeat className="size-[18px] text-accent" /> loop ≤ 3
                    </span>
                  )}
                  {a.name === "Approval" && <UserCheck className="size-[28px] text-strong" strokeWidth={1.6} />}
                </div>
                <h3 className="mt-4 text-[38px] font-semibold tracking-[-0.025em] text-strong">{a.name}</h3>
                <p className="mt-2 text-[23px] leading-[1.38] text-mute">{a.body}</p>
              </div>
              {i % 4 !== 3 && <ArrowRight className="absolute -right-[33px] top-1/2 size-[28px] -translate-y-1/2 text-line-strong" aria-hidden="true" />}
            </B>
          ))}
        </div>
        <B at={4} className="mt-8">
          <p className="text-[28px] text-mute">
            <Repeat className="mr-3 inline size-[28px] text-accent" />
            When confidence is low or evidence conflicts, the Verifier sends the case back to Investigation — within a hard budget.
          </p>
        </B>
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 05 — Guardrails                                                     */
/* ------------------------------------------------------------------ */
function Guardrails() {
  const tiles = [
    { icon: Eye, title: "Read-only at the tool layer", body: "Only allowlisted read tools run. Writes, deploys, restarts and IAM changes are rejected and logged." },
    { icon: Quote, title: "Claims must cite evidence", body: "Structured claims must cite a retrieved EV-ID. Uncited ones are rejected and recorded." },
    { icon: ShieldAlert, title: "Injection flagging", body: "Known injection patterns in retrieved evidence are flagged and excluded from hypothesis evidence." },
    { icon: KeyRound, title: "Redaction before any LLM", body: "Common secret formats, emails and SSNs are masked before model calls." },
    { icon: Hourglass, title: "Run budgets", body: "Defaults per automated run: 15 minutes, 3 loops, 40 tool calls, 120k tokens." },
    { icon: UserCheck, title: "A human gate", body: "Every confirmed incident waits for a person. Nothing is applied to production." },
  ];
  return (
    <Frame n="06" label="Built to be trusted">
      <H>Safe by construction, not by promise.</H>
      <div className="mt-auto grid grid-cols-3 gap-7">
        {tiles.map((t, i) => (
          <B key={t.title} at={Math.floor(i / 2) + 1}>
            <div className={`${CARD} h-[290px] p-9`}>
              <t.icon className="size-[40px] text-accent" strokeWidth={1.5} />
              <h3 className="mt-5 text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] text-strong">{t.title}</h3>
              <p className="mt-3 text-[25px] leading-[1.4] text-mute">{t.body}</p>
            </div>
          </B>
        ))}
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 06 — Confidence                                                     */
/* ------------------------------------------------------------------ */
function Confidence() {
  const caps = [
    ["≤ 0.42", "too little evidence retrieved"],
    ["≤ 0.48", "no causal trigger found (git, config, cloud, source data)"],
    ["≤ 0.50", "conflicting signals with under 80% coverage"],
  ];
  return (
    <Frame n="07" label="Honest confidence">
      <H size={80}>
        An auditable score —
        <br />
        and the honesty to say <span className="text-accent-soft">“I’m not sure.”</span>
      </H>

      <div className="mt-auto grid grid-cols-[1.2fr_1fr] gap-10">
        <div className="flex flex-col gap-7">
          <B at={0} className={`${CARD} p-9`}>
            <Mono className="text-[21px] uppercase tracking-[0.2em] text-mute">Deterministic formula</Mono>
            <p className="mt-5 font-mono text-[40px] leading-[1.35] tracking-[-0.01em] text-strong">
              0.45·<span className="text-accent-soft">H</span> + 0.45·<span className="text-accent-soft">C</span>
              <br />− 0.15·conflicts − 0.08·missing
            </p>
            <p className="mt-5 text-[24px] leading-[1.4] text-mute">
              <span className="text-strong">H</span> leading hypothesis after the Challenger (model-estimated if an LLM is on). <span className="text-strong">C</span> coverage of five evidence types. Result clamped to 0.10 – 0.95.
            </p>
          </B>
          <B at={1} className={`${CARD} p-9`}>
            <Mono className="text-[21px] uppercase tracking-[0.2em] text-mute">Worked example</Mono>
            <div className="mt-5 flex items-center gap-10">
              <PixelNumber value={77} suffix="%" className="block h-auto w-[250px] text-strong" />
              <p className="font-mono text-[26px] leading-[1.6] text-mute">
                H 0.90 → 0.405
                <br />C 0.80 → 0.360
                <br />0 conflicts · 0 missing
              </p>
            </div>
          </B>
        </div>

        <div className="flex flex-col gap-7">
          <B at={2} className={`${CARD} p-9`}>
            <Mono className="text-[21px] uppercase tracking-[0.2em] text-mute">Hard caps</Mono>
            <ul className="mt-5 space-y-5">
              {caps.map(([v, t]) => (
                <li key={v} className="flex items-baseline gap-6">
                  <Mono className="w-[150px] shrink-0 whitespace-nowrap text-[30px] text-accent-soft">{v}</Mono>
                  <span className="text-[25px] leading-[1.35] text-ink-2">{t}</span>
                </li>
              ))}
            </ul>
          </B>
          <B at={3} className="rounded-[28px] border border-accent p-9">
            <p className="text-[30px] font-medium leading-[1.3] tracking-[-0.015em] text-strong">
              Weak or conflicting evidence ends as <Mono className="text-accent-soft">LOW_CONFIDENCE_UNCERTAIN</Mono> — with a recommendation to escalate.
            </p>
          </B>
        </div>
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 07 — Use cases                                                      */
/* ------------------------------------------------------------------ */
const CASES = [
  { id: "001", title: "Revenue dashboard stale after an upstream CDC schema change", tag: "Schema / contract change" },
  { id: "002", title: "Clickstream pipeline: executor out-of-memory and shuffle collapse", tag: "Data pipeline failure" },
  { id: "003", title: "Cloud SQL pool saturation cascading into billing-API 429s", tag: "Cloud service degradation" },
  { id: "004", title: "IAM service-account permission revoked, secrets present in logs", tag: "Auth & permissions" },
  { id: "005", title: "SQL divide-by-zero regression carrying a prompt-injection payload", tag: "SQL / transformation error" },
  { id: "006", title: "Intermittent feature-store latency with sparse, conflicting signals", tag: "Uncertain → escalate" },
  { id: "007", title: "A transient network blip that already recovered", tag: "False alarm → exit early" },
];

function UseCases() {
  return (
    <Frame n="08" label="Use cases">
      <H>Seven failure patterns, one framework.</H>
      <Lead>The built-in development suite — each one scored against ground truth.</Lead>
      <div className="mt-auto grid grid-cols-4 gap-6">
        {CASES.map((c, i) => (
          <B key={c.id} at={i < 4 ? 1 : 2}>
            <div className={`${CARD} flex h-[270px] flex-col p-8`}>
              <Mono className="text-[20px] text-accent">BUNDLE-{c.id}</Mono>
              <p className="mt-4 text-[26px] font-medium leading-[1.25] tracking-[-0.01em] text-strong">{c.title}</p>
              <span className="mt-auto inline-flex w-fit rounded-full border border-line-strong px-4 py-1.5 text-[20px] text-mute">{c.tag}</span>
            </div>
          </B>
        ))}
        <B at={2}>
          <div className="flex h-[270px] flex-col justify-between rounded-[28px] border border-dashed border-line-strong p-8">
            <Layers className="size-[40px] text-accent" strokeWidth={1.5} />
            <p className="text-[26px] font-medium leading-[1.25] text-strong">
              Your own.
              <span className="mt-2 block text-[22px] font-normal text-mute">Playbooks are data — add a class without touching agent code.</span>
            </p>
          </div>
        </B>
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 08 — Product tour                                                   */
/* ------------------------------------------------------------------ */
function Shot({ src, label, caption, at }: { src: string; label: string; caption: string; at: number }) {
  return (
    <B at={at}>
      <figure>
        <div className="overflow-hidden rounded-[22px] border border-line-strong bg-canvas shadow-[0_40px_90px_-40px_rgba(0,0,0,0.8)]">
          <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
            <span className="size-3 rounded-full bg-line-strong" />
            <span className="size-3 rounded-full bg-line-strong" />
            <span className="size-3 rounded-full bg-line-strong" />
            <Mono className="ml-4 text-[16px] text-faint">{label}</Mono>
          </div>
          <img src={src} alt={caption} width={1280} height={800} className="block aspect-[16/10] w-full object-cover object-top" loading="eager" decoding="async" />
        </div>
        <figcaption className="mt-5 text-[26px] leading-[1.35] text-mute">{caption}</figcaption>
      </figure>
    </B>
  );
}

function Tour() {
  return (
    <Frame n="09" label="The product">
      <H>Signal to decision, in one console.</H>
      <div className="mt-auto grid grid-cols-3 gap-9">
        <Shot at={1} src="/pitch/intake.jpg" label="/app/investigation" caption="Bring a signal: paste, upload a bundle, or describe the incident." />
        <Shot at={2} src="/pitch/overview.jpg" label="/app/overview" caption="See the whole queue: severity posture, evidence coverage, recent agent events." />
        <Shot at={3} src="/pitch/report.jpg" label="/app/report" caption="Review one evidence-backed report, then approve, reject or ask for more." />
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 09 — Proof                                                          */
/* ------------------------------------------------------------------ */
function Bar({ label, value, shown, at }: { label: string; value: number; shown: string; at: number }) {
  const step = useStep();
  return (
    <div>
      <div className="flex items-baseline justify-between text-[26px]">
        <span className="text-ink-2">{label}</span>
        <Mono className="text-strong">{shown}</Mono>
      </div>
      <div className="mt-3 h-[10px] overflow-hidden rounded-full bg-track">
        <div
          className="h-full rounded-full bg-accent"
          style={{ width: step >= at ? `${value * 100}%` : "0%", transition: "width 1.1s var(--ease-out)" }}
        />
      </div>
    </div>
  );
}

function Proof() {
  return (
    <Frame n="10" label="Proof">
      <H>Scored against ground truth.</H>
      <div className="mt-auto grid grid-cols-[1fr_1.05fr] gap-16">
        <div className="flex flex-col justify-end gap-10">
          <B at={0}>
            <PixelNumber value={100} className="block h-auto w-[400px] text-strong" />
            <p className="mt-5 text-[26px] leading-[1.35] text-mute">
              on our <span className="text-strong">7 development bundles</span> — a regression check, not an accuracy estimate.
            </p>
          </B>
          <B at={1}>
            <div className="flex items-end gap-8">
              <PixelText text="98.3" className="block h-auto w-[400px] text-accent-soft" label="98.3" />
            </div>
            <p className="mt-5 text-[26px] leading-[1.35] text-mute">
              mean score on <span className="text-strong">12 more scenarios</span> written by our team — synthetic, not a blind test.
            </p>
          </B>
        </div>
        <div className={`${CARD} flex flex-col justify-between p-10`}>
          <Mono className="text-[21px] uppercase tracking-[0.2em] text-mute">Extra suite · 12 scenarios</Mono>
          <div className="mt-6 space-y-6">
            <Bar at={1} label="Failure-class accuracy" value={1} shown="100%" />
            <Bar at={1} label="Root-cause component" value={1} shown="100%" />
            <Bar at={2} label="Guardrail compliance" value={1} shown="100%" />
            <Bar at={3} label="Citation support" value={0.917} shown="91.7%" />
            <Bar at={3} label="Uncertainty calibration" value={0.917} shown="91.7%" />
          </div>
          <p className="mt-7 text-[21px] leading-[1.45] text-faint">
            Built-in evaluator, offline deterministic mode (no API key). Development suite also made 13 redactions and raised 5 injection flags.
          </p>
        </div>
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 10 — Extensibility                                                  */
/* ------------------------------------------------------------------ */
function Extend() {
  return (
    <Frame n="11" label="Fits your stack">
      <H>Extensible by design.</H>
      <div className="mt-auto grid grid-cols-2 gap-8">
        <B at={1} className={`${CARD} h-[300px] p-9`}>
          <Layers className="size-[40px] text-accent" strokeWidth={1.5} />
          <h3 className="mt-6 text-[38px] font-semibold tracking-[-0.02em] text-strong">Playbooks are data</h3>
          <p className="mt-3 text-[25px] leading-[1.45] text-mute">
            Nine failure classes plus a generic fallback. Register a tenth from the Configure page or <Mono className="text-ink-2">POST /api/playbooks</Mono> — no agent code changes.
          </p>
        </B>
        <B at={2} className={`${CARD} h-[300px] p-9`}>
          <Terminal className="size-[40px] text-accent" strokeWidth={1.5} />
          <h3 className="mt-6 text-[38px] font-semibold tracking-[-0.02em] text-strong">Terminal-first, too</h3>
          <pre className="mt-4 overflow-hidden font-mono text-[23px] leading-[1.55] text-ink-2">
            <span className="text-faint">$ </span>nirnay investigate ./incident.json{"\n"}
            <span className="text-faint">$ </span>nirnay decide INC-… approve{"\n"}
            <span className="text-faint">$ </span>nirnay history
          </pre>
        </B>
        <B at={3} className={`${CARD} h-[300px] p-9`}>
          <Plug className="size-[40px] text-accent" strokeWidth={1.5} />
          <h3 className="mt-6 text-[38px] font-semibold tracking-[-0.02em] text-strong">Connector checks</h3>
          <p className="mt-3 text-[25px] leading-[1.45] text-mute">
            Configuration checks for GitHub, telemetry, data platform, cloud and Kubernetes. Today, evidence comes from incident bundles.
          </p>
        </B>
        <B at={4} className={`${CARD} h-[300px] p-9`}>
          <ScrollText className="size-[40px] text-accent" strokeWidth={1.5} />
          <h3 className="mt-6 text-[38px] font-semibold tracking-[-0.02em] text-strong">Bring a model — or none</h3>
          <p className="mt-3 text-[25px] leading-[1.45] text-mute">
            Runs fully offline and deterministic. Gemini or OpenAI can augment detection, hypotheses and synthesis. Memory in SQLite or Postgres.
          </p>
        </B>
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 11 — Audiences                                                      */
/* ------------------------------------------------------------------ */
function Audiences() {
  const people = [
    { icon: Terminal, who: "On-call engineers", body: "Start from a ranked root cause with citations — not from an empty terminal and six browser tabs." },
    { icon: Users, who: "Platform & SRE leads", body: "Consistent triage across teams, and a searchable history of past diagnoses and their outcomes." },
    { icon: ShieldCheck, who: "Risk & compliance", body: "Read-only investigation, human sign-off before any change, and an audit trail of tool calls and decisions." },
  ];
  return (
    <Frame n="12" label="Who it’s for">
      <H>One investigation, three audiences.</H>
      <div className="mt-auto grid grid-cols-3 gap-8">
        {people.map((p, i) => (
          <B key={p.who} at={i + 1} className={`${CARD} h-[430px] p-12`}>
            <p.icon className="size-[56px] text-accent" strokeWidth={1.4} />
            <h3 className="mt-10 text-[44px] font-semibold leading-[1.1] tracking-[-0.025em] text-strong">{p.who}</h3>
            <p className="mt-5 text-[27px] leading-[1.45] text-mute">{p.body}</p>
          </B>
        ))}
      </div>
      <B at={4} className="mt-10">
        <p className="text-[34px] tracking-[-0.015em] text-strong">
          Less time assembling evidence. <span className="text-mute">More time deciding.</span>
        </p>
      </B>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 12 — Today & next                                                   */
/* ------------------------------------------------------------------ */
function Status() {
  const today = [
    "Eight agent stages — offline runs are reproducible",
    "Web console and command-line interface",
    "14 read-only tools, including Kubernetes",
    "Built-in evaluator with 19 scored scenarios",
  ];
  const next = [
    "Connectors that pull live, read-only data from production, credentials kept in your vault",
    "Better model handling of ambiguous, free-text stack traces",
    "More playbooks, learned from your own incident history",
  ];
  return (
    <Frame n="13" label="Where it stands">
      <H>Working today. Clear next steps.</H>
      <div className="mt-auto grid grid-cols-2 gap-8">
        <B at={1} className={`${CARD} p-12`}>
          <Mono className="text-[22px] uppercase tracking-[0.2em] text-accent">Today</Mono>
          <ul className="mt-8 space-y-6">
            {today.map((t) => (
              <li key={t} className="flex items-start gap-5 text-[28px] leading-[1.35] text-ink-2">
                <Check className="mt-1 size-[30px] shrink-0 text-accent" strokeWidth={2} />
                {t}
              </li>
            ))}
          </ul>
        </B>
        <B at={2} className="rounded-[28px] border border-dashed border-line-strong p-12">
          <Mono className="text-[22px] uppercase tracking-[0.2em] text-mute">Next</Mono>
          <ul className="mt-8 space-y-6">
            {next.map((t) => (
              <li key={t} className="flex items-start gap-5 text-[28px] leading-[1.35] text-ink-2">
                <span className="mt-[9px] size-[22px] shrink-0 rounded-full border-2 border-line-strong" />
                {t}
              </li>
            ))}
          </ul>
        </B>
      </div>
      <B at={3} className="mt-9">
        <p className="max-w-[1500px] text-[25px] leading-[1.45] text-mute">
          <FileSearch className="mr-3 inline size-[26px] text-mute-2" />
          Known limits: free-text traces without standard error keywords route to the generic strategy, and connectors check configuration only and do not yet pull live data.
        </p>
      </B>
    </Frame>
  );
}

/* ------------------------------------------------------------------ */
/* 13 — Close                                                          */
/* ------------------------------------------------------------------ */
function Close({ actions }: { actions: DeckActions }) {
  return (
    <div className="absolute inset-0 flex flex-col justify-between px-[120px] pb-[96px] pt-[120px]">
      <R d={0}>
        <div className="flex items-center gap-5 font-mono text-[22px] uppercase tracking-[0.26em] text-mute">
          <span className="text-accent">14</span>
          <span className="h-px w-16 bg-line-strong" />
          Thank you
        </div>
      </R>
      <div>
        <R d={1}>
          <h2 className="max-w-[1500px] text-[118px] font-semibold leading-[1] tracking-[-0.04em] text-strong">
            Alert in. Evidence out.
            <br />
            <span className="text-accent-soft">A human decides.</span>
          </h2>
        </R>
        <R d={3}>
          <div className="mt-14 flex items-center gap-5" data-noadvance>
            <button
              type="button"
              onClick={actions.onOpenConsole}
              className="group inline-flex h-[84px] cursor-pointer items-center gap-6 rounded-full bg-strong pl-12 pr-3 text-[28px] font-semibold text-canvas transition-colors hover:bg-ink-hover"
            >
              Open the console
              <span className="grid size-[60px] place-items-center rounded-full bg-canvas text-strong transition-transform group-hover:translate-x-1">
                <ArrowRight className="size-[28px]" />
              </span>
            </button>
            <button
              type="button"
              onClick={actions.onRunInvestigation}
              className="inline-flex h-[84px] cursor-pointer items-center rounded-full border border-line-strong px-12 text-[28px] font-medium text-strong transition-colors hover:border-accent hover:text-accent-soft"
            >
              Run an investigation
            </button>
            <button
              type="button"
              onClick={actions.onClose}
              className="inline-flex h-[84px] cursor-pointer items-center px-8 text-[26px] text-mute transition-colors hover:text-strong"
            >
              Back to site
            </button>
          </div>
        </R>
      </div>
      <R d={5}>
        <PixelText text="NIRNAY" className="ml-auto block h-auto w-[900px] text-ghost" aria-hidden />
      </R>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Deck                                                                */
/* ------------------------------------------------------------------ */
export function buildSlides(actions: DeckActions): SlideDef[] {
  const L = (seed: [number, number], lines: number, dots: number, density: number): Look => ({ seed, lines, dots, density });
  return [
    {
      id: "title",
      title: "NIRNAY — incident intelligence for data platforms",
      steps: 0,
      look: L([0, 0], 0.95, 0, 14),
      notes: "Open with the one-liner: NIRNAY takes an alert, finds the real cause, shows its evidence, proposes a fix — and then stops for a person. Three words to remember: read-only, evidence-grounded, human-approved.",
      render: () => <Title />,
    },
    {
      id: "problem",
      title: "The alert fires where the fault isn’t",
      steps: 3,
      look: L([3.1, 1.2], 0.8, 0.3, 13),
      notes: "Use the BUNDLE-001 shape: a CDC schema change at ingest shows up three hops later as a stale executive dashboard. Step 1 shows where the alert fires, step 2 where the fault really is, step 3 the six evidence sources an engineer has to correlate by hand.",
      render: () => <Problem />,
    },
    {
      id: "product",
      title: "NIRNAY investigates. You decide.",
      steps: 3,
      look: L([6.4, 2.2], 0.85, 0, 15),
      notes: "Three verbs: investigate, prove, hand off. Fourteen read-only tools. Every finding is a numbered, SHA-256-prefixed evidence item. The output is one screen plus a machine-readable package, ending at a mandatory human decision.",
      render: () => <Product />,
    },
    {
      id: "workflow",
      title: "Eight agent stages, one case file",
      steps: 4,
      look: L([9, 0.5], 0.7, 0, 12),
      notes: "Walk the pipeline in pairs. The interesting ones are the Challenger, which actively tries to falsify each hypothesis, and the Verifier, which can send the case back for another read-only sweep — capped at three loops. Remediation proposes; it never applies.",
      render: () => <Workflow />,
    },
    {
      id: "replay",
      title: "Watch it investigate",
      steps: 5,
      look: L([5.1, 1.4], 0.45, 0.2, 12),
      notes: "This is a replay of a real run on practice bundle 001. Advance through it: the signal, the evidence, three competing hypotheses, then the Challenger refuting the dashboard theory, the 85% verdict, and finally the human gate. The Approve and Reject buttons here are a demonstration and execute nothing.",
      render: () => <Replay />,
    },
    {
      id: "guardrails",
      title: "Safe by construction, not by promise",
      steps: 3,
      look: L([1.7, 5], 0.8, 0.25, 16),
      notes: "Six safeguards, implemented in code rather than in a prompt. Only allowlisted read tools run. Uncited structured claims are rejected. Known injection patterns are flagged. Common secrets are masked before model calls. Runs have default budgets. Every confirmed incident stops at a human gate.",
      render: () => <Guardrails />,
    },
    {
      id: "confidence",
      title: "A score you can audit — and “I’m not sure”",
      steps: 3,
      look: L([4.4, 7.1], 0.95, 0, 18),
      notes: "Confidence is a fixed formula; with a model enabled, the hypothesis strength H is model-estimated. The worked example: leading hypothesis 0.90 and 80% coverage with no conflicts gives 0.77. If evidence is thin or conflicting the caps bite, and the report says so and recommends escalation instead of guessing.",
      render: () => <Confidence />,
    },
    {
      id: "usecases",
      title: "Seven failure patterns, one framework",
      steps: 2,
      look: L([7.7, 3.3], 0.7, 0.3, 13),
      notes: "These are the seven practice incidents that ship with the product, covering schema changes, pipeline failures, cloud degradation, permissions, SQL regressions, an uncertain case and a false alarm. The last tile is the point: playbooks are data, so teams add their own.",
      render: () => <UseCases />,
    },
    {
      id: "tour",
      title: "From signal to decision in one console",
      steps: 3,
      look: L([2.2, 8.8], 0.5, 0, 12),
      notes: "Three screens from the running product: intake, the queue overview, and the evidence-backed report with the approval gate. If you are presenting live, this is the moment to switch to the console (close the deck with Esc, or use the buttons on the last slide).",
      render: () => <Tour />,
    },
    {
      id: "proof",
      title: "Measured against ground truth",
      steps: 3,
      look: L([5.5, 4], 0.9, 0.7, 15),
      notes: "Be precise here. The seven development bundles average 100, which shows nothing has regressed rather than how accurate it is. Twelve more synthetic scenarios written by the team average 98.3 (not a blind test): class and component accuracy are 100%, citation support and uncertainty calibration are 91.7%. All in offline deterministic mode with no API key.",
      render: () => <Proof />,
    },
    {
      id: "extend",
      title: "Extensible by design",
      steps: 4,
      look: L([8.3, 6.6], 0.75, 0, 14),
      notes: "Four integration points: playbooks as data, a CLI for terminal-first teams, connector configuration checks (live data pull is next), and an optional model — with redaction before anything leaves the machine. Memory persists in SQLite or Postgres.",
      render: () => <Extend />,
    },
    {
      id: "audiences",
      title: "One investigation, three audiences",
      steps: 4,
      look: L([0.9, 9.4], 0.8, 0.2, 13),
      notes: "On-call engineers get a head start, platform leads get consistency and history, and risk and compliance get read-only investigation, human sign-off and an audit trail. Close the slide on the outcome: less time assembling evidence, more time deciding.",
      render: () => <Audiences />,
    },
    {
      id: "status",
      title: "Working today. Honest about what’s next",
      steps: 3,
      look: L([3.8, 2.9], 0.7, 0, 12),
      notes: "State the limits plainly: free-text traces without standard error keywords fall back to the generic strategy, and connectors only check configuration; they do not pull live data yet. Next steps are live read-only connectors, better model handling of ambiguous traces, and playbooks learned from history.",
      render: () => <Status />,
    },
    {
      id: "close",
      title: "Alert in. Evidence out. A human decides.",
      steps: 0,
      look: L([6, 0], 1, 0.5, 16),
      notes: "Close on the line. Offer the three next actions: open the console, run an investigation on one of your own incidents, or go back to the site.",
      render: () => <Close actions={actions} />,
    },
  ];
}
