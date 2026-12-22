import React, { useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  Eye,
  FlaskConical,
  GitBranch,
  Layers,
  Lock,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { DashboardSummary } from "../types";
import type { ExperienceMode, OpsPageId } from "../components/SidebarNav";

const AGENTS = [
  {
    id: 1,
    name: "Detection Agent",
    role: "Signal Ingestion & Correlation",
    input: "Abnormal alerts, initial logs & metrics",
    output: "Correlated incident, failure domain, severity & first affected component",
    detail:
      "Distinguishes true incidents from false alarms, correlates cascading alerts along lineage, classifies into 9 failure playbooks (or generic fallback), and justifies severity via SLA & blast radius.",
  },
  {
    id: 2,
    name: "Investigation Agent",
    role: "Read-Only Multi-Source Retrieval",
    input: "Playbook tool plan & dependency context",
    output: "Sanitized Evidence Ledger (EV-*) & Incident Time Machine",
    detail:
      "Queries logs, metrics, pipeline metadata, git diffs, config history, cloud/IAM events, source data, and prior incidents strictly read-only while masking secrets and quarantining prompt injections.",
  },
  {
    id: 3,
    name: "Hypothesis Generator",
    role: "Competing Causal Explanations",
    input: "Retrieved evidence & topology order",
    output: "Ranked competing hypotheses (H-1..H-n)",
    detail:
      "Synthesizes primary and alternative hypotheses dynamically from retrieved evidence timestamps and component topology without hard-coding to known incident IDs.",
  },
  {
    id: 4,
    name: "Challenger Agent",
    role: "Adversarial Falsification",
    input: "Open hypotheses & full evidence ledger",
    output: "Temporal checks, contradictions & refuted candidates",
    detail:
      "Actively tries to disprove the leading hypothesis by testing temporal precedence, downstream-vs-upstream logic, contradictory healthy baselines, and untrusted input steering.",
  },
  {
    id: 5,
    name: "Verifier Agent",
    role: "Grounding & Investigation Loop Gate",
    input: "Challenged hypotheses & coverage metrics",
    output: "Verified diagnosis OR Loop-Back trigger",
    detail:
      "Checks evidence coverage across diagnostic pillars. When evidence is thin or conflicting, loops back to InvestigationAgent for targeted deeper queries rather than guessing.",
  },
  {
    id: 6,
    name: "RCA Agent",
    role: "Symptom vs Cause & Causal Graph",
    input: "Verified hypotheses & lineage",
    output: "Causal Intelligence Graph, uncertainty score & counterfactual",
    detail:
      "Separates downstream alert symptoms from upstream root cause, builds the blast-radius DAG, enforces 100% EV-* claim citations, and reports honest uncertainty when gaps exist.",
  },
  {
    id: 7,
    name: "Remediation Agent",
    role: "Minimal Non-Applied Fix Proposal",
    input: "RCA, diffs, configs & uncertainty level",
    output: "Proposed patch (PROPOSED — NOT APPLIED), risks & rollback",
    detail:
      "Drafts a minimal change (or escalation when uncertain) with impacted components, validation checklist, and rollback plan—strictly labeled NOT APPLIED.",
  },
  {
    id: 8,
    name: "Approval Agent",
    role: "Human Decision Gate Packaging",
    input: "Complete incident state & guardrail report",
    output: "JSON + Human-readable Approval Package (Hard Stop)",
    detail:
      "Assembles one-screen executive summary plus full machine-readable JSON package and halts permanently at the mandatory human Approve / Reject / Investigate-More gate.",
  },
];

const CAPABILITIES = [
  {
    title: "Causal Intelligence Graph",
    icon: <GitBranch className="w-5 h-5 text-violet-400" />,
    desc: "Dagre-layout ReactFlow DAG mapping upstream root cause through intermediate failures to downstream alert symptoms and blast radius.",
  },
  {
    title: "Adversarial RCA",
    icon: <ShieldAlert className="w-5 h-5 text-amber-400" />,
    desc: "Challenger Agent tests falsification criteria while Verifier audits every claim against retrieved EV-* evidence records.",
  },
  {
    title: "Incident Time Machine",
    icon: <Clock className="w-5 h-5 text-cyan-400" />,
    desc: "Reconstructs a strict chronological replay of commits, config changes, executions, metric spikes, and alerts with propagation delta.",
  },
  {
    title: "Uncertainty-Aware Diagnosis",
    icon: <Brain className="w-5 h-5 text-emerald-400" />,
    desc: "Exposes confidence, evidence coverage, conflicting telemetry, and missing sources—escalating instead of fabricating answers.",
  },
  {
    title: "Counterfactual Analysis (Stretch)",
    icon: <Sparkles className="w-5 h-5 text-indigo-400" />,
    desc: "Explores how downstream impact would differ without the suspected change—clearly tagged as analytical simulation, not proof.",
  },
];

const GUARDRAILS = [
  "Read-only tool & API enforcement (mutations blocked & audited)",
  "Mandatory human approval gate — zero auto-execution",
  "100% evidence grounding via retrieved EV-* citations",
  "No hard-coded incident IDs, table names, or fixed strings",
  "Untrusted input quarantine & prompt-injection detection",
  "Automated secret, token & PII masking before packaging",
  "Honest uncertainty & missing-telemetry disclosure",
  "Tracked wall-clock, token, tool-call & loop budgets",
  "Reproducible runs (seed, model version, prompt hash)",
];

const PROOFS = [
  "Zero ungrounded RCA citations",
  "Adversarial Challenger falsification",
  "Verifier ↺ Investigation feedback loops",
  "Interactive Dagre Causal Intelligence Graphs",
  "Automated secret & PII redaction",
  "Prompt-injection quarantine",
  "Mandatory Human Decision Gate",
];

function HeroVerifierTiltCard({ summary }: { summary: DashboardSummary | null }) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tiltStyle, setTiltStyle] = useState<React.CSSProperties>({});

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTiltStyle({
      transform: `perspective(900px) rotateY(${px * 10}deg) rotateX(${-py * 10}deg)`,
    });
  };

  const reset = () => {
    setTiltStyle({ transform: "perspective(900px) rotateY(0deg) rotateX(0deg)" });
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={onMove}
      onMouseLeave={reset}
      style={tiltStyle}
      className="transition-transform duration-200 ease-out rounded-2xl bg-gradient-to-br from-[#121A2C] to-[#0A0F1B] border border-white/15 p-5 shadow-2xl space-y-4"
    >
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
        <span className="font-mono text-xs text-slate-300">incident_gate · verifier_agent</span>
        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 font-mono text-[10px] font-bold text-emerald-300">
          READ-ONLY GATE
        </span>
      </div>

      <div className="space-y-3 text-xs">
        <div className="flex items-center gap-3">
          <span className="w-28 text-slate-400 shrink-0">Loop 1 Triage</span>
          <div className="flex-1 h-2 rounded-full bg-white/[0.07] overflow-hidden">
            <div className="h-full bg-amber-400 rounded-full" style={{ width: "60%" }} />
          </div>
          <span className="font-mono text-slate-200 w-12 text-right">3 / 5</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="w-28 text-slate-400 shrink-0">After Verifier Loop</span>
          <div className="flex-1 h-2 rounded-full bg-white/[0.07] overflow-hidden">
            <div className="h-full bg-emerald-400 rounded-full" style={{ width: "100%" }} />
          </div>
          <span className="font-mono text-emerald-300 w-12 text-right">5 / 5</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
        <div>
          <div className="font-mono text-xl font-bold text-white tabular-nums">
            {summary?.total_incidents ?? 3}
          </div>
          <div className="text-[11px] text-slate-400">live investigated incidents</div>
        </div>
        <div>
          <div className="font-mono text-xl font-bold text-emerald-300 tabular-nums">0</div>
          <div className="text-[11px] text-slate-400">unapproved mutations allowed</div>
        </div>
      </div>
    </div>
  );
}

export function ProductOverview({
  summary,
  onNavigate,
  onOpenIngest,
}: {
  summary: DashboardSummary | null;
  onNavigate: (mode: ExperienceMode, page?: OpsPageId) => void;
  onOpenIngest: () => void;
}) {
  const [selectedAgent, setSelectedAgent] = useState(AGENTS[0]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-2xl panel-surface dot-grid p-7 lg:p-10">
        <div className="absolute -right-24 -top-24 w-96 h-96 bg-cyan-500/12 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -left-24 -bottom-24 w-72 h-72 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/12 border border-cyan-400/35 text-cyan-300 text-xs font-mono">
              <ShieldCheck className="w-3.5 h-3.5" />
              NIDHAN · INCIDENTS YOU CAN TRACE · NOT JUST ALERTS
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.15]">
              From Abnormal Signal to Decision-Ready Approval Package —{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-sky-300 to-indigo-400">
                Zero Manual Digging, Zero Unapproved Writes.
              </span>
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              Modern data platforms chain pipelines, schemas, cloud services, and IAM policies. Alerts fire downstream on symptoms while engineers correlate logs and commits by hand. Our 8-agent framework investigates autonomously, challenges its own hypotheses, and stops at a mandatory human approval gate.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate("agent_ops", "overview")}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-semibold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer transition-all"
              >
                Open Agent Ops Dashboard
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenIngest}
                className="px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-white font-semibold text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Activity className="w-4 h-4 text-cyan-400" />
                Submit Signal / Bundle
              </button>
              <button
                type="button"
                onClick={() => onNavigate("testing")}
                className="px-4 py-2.5 rounded-xl panel-inset hover:border-white/20 text-slate-200 font-medium text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition-colors"
              >
                <FlaskConical className="w-4 h-4 text-violet-400" />
                Testing & Evaluation
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <HeroVerifierTiltCard summary={summary} />
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl panel-inset">
                <div className="font-mono text-lg font-bold text-emerald-300">100%</div>
                <div className="text-[10px] text-slate-400">Read-Only</div>
              </div>
              <div className="p-3 rounded-xl panel-inset">
                <div className="font-mono text-lg font-bold text-amber-300">
                  {summary?.secrets_redacted_total ?? 0}
                </div>
                <div className="text-[10px] text-slate-400">Secrets Masked</div>
              </div>
              <div className="p-3 rounded-xl panel-inset">
                <div className="font-mono text-lg font-bold text-violet-300">
                  {summary?.playbooks_count ?? 10}
                </div>
                <div className="text-[10px] text-slate-400">Playbooks</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Scrolling Proof Ticker (Anveshi-AI pattern) */}
      <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#0A0F1A] py-2.5">
        <div className="ticker-track">
          {[...PROOFS, ...PROOFS].map((p, i) => (
            <span key={`${p}-${i}`} className="inline-flex items-center gap-2.5 px-6 text-xs font-mono text-slate-300 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              {p}
            </span>
          ))}
        </div>
      </div>

      {/* Interactive 8-Agent Workflow Pipeline */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-cyan-400 mb-1">
              01 · The Agent Architecture
            </div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-cyan-400" />
              8 Specialized Agents, Every Step Auditable
            </h2>
            <p className="text-xs text-slate-400">
              Click any agent stage to inspect its inputs, responsibilities, and outputs. Verifier loops back to Investigation whenever evidence is weak or conflicting.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/12 border border-violet-400/35 text-violet-200 text-xs font-mono">
            <RefreshCcw className="w-3.5 h-3.5" />
            Verifier ↺ Investigation Loop Enabled
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {AGENTS.map((ag) => {
            const active = selectedAgent.id === ag.id;
            return (
              <button
                key={ag.id}
                type="button"
                onClick={() => setSelectedAgent(ag)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  active
                    ? "bg-cyan-500/15 border-cyan-400 shadow-lg shadow-cyan-500/15"
                    : "panel-surface hover:border-white/20"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-cyan-300">
                    0{ag.id}
                  </span>
                  {ag.id === 5 && <RefreshCcw className="w-3.5 h-3.5 text-violet-400" />}
                  {ag.id === 8 && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div>
                  <div className="text-xs font-semibold text-white leading-tight">{ag.name}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">{ag.role}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-5 rounded-xl panel-surface grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 space-y-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                Stage 0{selectedAgent.id}
              </span>
              <h3 className="text-base font-bold text-white">{selectedAgent.name}</h3>
              <span className="text-xs text-slate-400">— {selectedAgent.role}</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{selectedAgent.detail}</p>
          </div>
          <div className="space-y-2 text-xs panel-inset p-3.5 rounded-xl">
            <div>
              <span className="text-slate-500 uppercase font-mono text-[10px]">Inputs</span>
              <div className="text-slate-200 mt-0.5">{selectedAgent.input}</div>
            </div>
            <div className="border-t border-white/[0.07] pt-2">
              <span className="text-slate-500 uppercase font-mono text-[10px]">Outputs</span>
              <div className="text-cyan-300 mt-0.5">{selectedAgent.output}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Signature Capabilities & Guardrails */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          <div className="font-mono text-[10px] uppercase tracking-widest text-violet-400">
            02 · Signature Capabilities
          </div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Eye className="w-5 h-5 text-violet-400" />
            Built Into the Workflow
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {CAPABILITIES.map((cap) => (
              <div key={cap.title} className="p-4 rounded-xl panel-surface space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg panel-inset">{cap.icon}</div>
                  <h3 className="text-sm font-semibold text-white">{cap.title}</h3>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{cap.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-3">
          <div className="font-mono text-[10px] uppercase tracking-widest text-emerald-400">
            03 · Safety & Governance
          </div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            9 Non-Negotiable Guardrails
          </h2>
          <div className="p-4 rounded-xl panel-surface space-y-2.5">
            {GUARDRAILS.map((g, i) => (
              <div key={g} className="flex items-start gap-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span className="text-slate-300">
                  <span className="font-mono text-slate-500 mr-1.5">0{i + 1}.</span>
                  {g}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
