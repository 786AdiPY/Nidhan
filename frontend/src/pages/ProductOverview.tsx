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
      "Distinguishes true incidents from false alarms, correlates cascading alerts along lineage, classifies into 9 failure playbooks (or generic fallback), and justifies severity via SLA and blast radius.",
  },
  {
    id: 2,
    name: "Investigation Agent",
    role: "Read-Only Evidence Retrieval",
    input: "Playbook tool plan & dependency context",
    output: "Sanitized Evidence Ledger (EV-*) & Incident Time Machine",
    detail:
      "Queries logs, metrics, pipeline metadata, git diffs, config history, cloud/IAM events, source data, and prior incidents strictly read-only while masking secrets and quarantining prompt injections.",
  },
  {
    id: 3,
    name: "Hypothesis Generator",
    role: "Competing Explanations",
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
    role: "Grounding & Loop Gate",
    input: "Challenged hypotheses & coverage metrics",
    output: "Verified diagnosis OR Loop-Back trigger",
    detail:
      "Checks evidence coverage across diagnostic pillars. When evidence is thin or conflicting, loops back to InvestigationAgent for targeted deeper queries rather than guessing.",
  },
  {
    id: 6,
    name: "RCA Agent",
    role: "Symptom vs Cause & Graph",
    input: "Verified hypotheses & lineage",
    output: "Causal Intelligence Graph, uncertainty score & counterfactual",
    detail:
      "Separates downstream alert symptoms from upstream root cause, builds the blast-radius DAG, enforces 100% EV-* claim citations, and reports honest uncertainty when gaps exist.",
  },
  {
    id: 7,
    name: "Remediation Agent",
    role: "Minimal Non-Applied Fix",
    input: "RCA, diffs, configs & uncertainty level",
    output: "Proposed patch (NOT APPLIED), risks & rollback",
    detail:
      "Drafts a minimal change (or escalation when uncertain) with impacted components, validation checklist, and rollback plan—strictly labeled NOT APPLIED.",
  },
  {
    id: 8,
    name: "Approval Agent",
    role: "Human Decision Packaging",
    input: "Complete incident state & guardrail report",
    output: "JSON + Human-readable Approval Package (Hard Stop)",
    detail:
      "Assembles a one-screen executive summary plus full machine-readable JSON package and halts permanently at the mandatory human Approve / Reject / Investigate-More gate.",
  },
];

const CAPABILITIES = [
  {
    title: "Causal Intelligence Graph",
    icon: <GitBranch className="w-5 h-5 text-[#2C4A8F]" />,
    desc: "Dagre-layout ReactFlow DAG mapping upstream root cause through intermediate failures to downstream alert symptoms.",
  },
  {
    title: "Adversarial RCA",
    icon: <ShieldAlert className="w-5 h-5 text-amber-700" />,
    desc: "Challenger Agent tests falsification criteria while Verifier audits every claim against retrieved EV-* evidence records.",
  },
  {
    title: "Incident Time Machine",
    icon: <Clock className="w-5 h-5 text-[#4489BE]" />,
    desc: "Reconstructs a strict chronological replay of commits, config changes, executions, metric spikes, and alerts.",
  },
  {
    title: "Uncertainty-Aware Diagnosis",
    icon: <Brain className="w-5 h-5 text-emerald-700" />,
    desc: "Exposes confidence, evidence coverage, conflicting signals, and missing telemetry—escalating instead of guessing.",
  },
  {
    title: "Counterfactual Analysis",
    icon: <Sparkles className="w-5 h-5 text-[#2C4A8F]" />,
    desc: "Explores how downstream impact would differ without the suspected change, clearly tagged as simulation rather than proof.",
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

function HeroVerifierCard({ summary }: { summary: DashboardSummary | null }) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tiltStyle, setTiltStyle] = useState<React.CSSProperties>({});

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTiltStyle({
      transform: `perspective(900px) rotateY(${px * 6}deg) rotateX(${-py * 6}deg)`,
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
      className="transition-transform duration-200 ease-out rounded-2xl bg-[#F7F8F0] border border-[#CBD8E6] p-6 shadow-sm space-y-4"
    >
      <div className="flex items-center justify-between border-b border-[#DCE5EE] pb-3">
        <span className="font-mono text-xs font-semibold text-[#2C4A8F]">verifier_agent · safety_gate</span>
        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 font-mono text-xs font-semibold text-emerald-800">
          READ-ONLY GATE
        </span>
      </div>

      <div className="space-y-3 text-xs">
        <div className="flex items-center gap-3">
          <span className="w-32 text-[#475569] font-medium shrink-0">Loop 1 Triage</span>
          <div className="flex-1 h-2.5 rounded-full bg-[#DCE5EE] overflow-hidden">
            <div className="h-full bg-amber-500 rounded-full" style={{ width: "60%" }} />
          </div>
          <span className="font-mono font-semibold text-[#162544] w-12 text-right">3 / 5</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="w-32 text-[#475569] font-medium shrink-0">After Verifier Loop</span>
          <div className="flex-1 h-2.5 rounded-full bg-[#DCE5EE] overflow-hidden">
            <div className="h-full bg-[#4489BE] rounded-full" style={{ width: "100%" }} />
          </div>
          <span className="font-mono font-semibold text-[#2C4A8F] w-12 text-right">5 / 5</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#DCE5EE]">
        <div>
          <div className="font-mono text-2xl font-bold text-[#162544] tabular-nums">
            {summary?.total_incidents ?? 3}
          </div>
          <div className="text-xs text-[#526580]">investigated incidents</div>
        </div>
        <div>
          <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">0</div>
          <div className="text-xs text-[#526580]">unapproved writes allowed</div>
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
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 space-y-12">
      {/* Hero Section */}
      <section className="rounded-2xl panel-surface dot-grid p-8 lg:p-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#84D8EB]/35 border border-[#4489BE]/40 text-[#2C4A8F] text-xs font-mono font-semibold">
              <ShieldCheck className="w-4 h-4" />
              NIDHAN · EVIDENCE-GROUNDED INCIDENT INTELLIGENCE
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#162544] leading-[1.18]">
              From Abnormal Signal to Decision-Ready Approval Package —{" "}
              <span className="text-[#4489BE]">Zero Manual Digging, Zero Auto-Apply.</span>
            </h1>
            <p className="text-base text-[#475569] leading-relaxed max-w-2xl">
              Data platforms chain pipelines, schemas, cloud services, and IAM policies. Our 8-agent framework investigates upstream causes in read-only mode, challenges every hypothesis, and stops at a mandatory human approval gate.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate("agent_ops", "overview")}
                className="px-5 py-2.5 rounded-xl bg-[#2C4A8F] hover:bg-[#223B75] text-white font-semibold text-sm flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
              >
                Open Agent Ops Dashboard
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenIngest}
                className="px-5 py-2.5 rounded-xl bg-white hover:bg-[#F7F8F0] border border-[#CBD8E6] text-[#162544] font-semibold text-sm flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Activity className="w-4 h-4 text-[#4489BE]" />
                Submit Signal
              </button>
              <button
                type="button"
                onClick={() => onNavigate("testing")}
                className="px-5 py-2.5 rounded-xl bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#DCE5EE] text-[#2C4A8F] font-semibold text-sm flex items-center gap-2 cursor-pointer transition-colors"
              >
                <FlaskConical className="w-4 h-4" />
                Testing & Eval
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <HeroVerifierCard summary={summary} />
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3.5 rounded-xl panel-inset">
                <div className="font-mono text-xl font-bold text-emerald-700">100%</div>
                <div className="text-xs text-[#526580] mt-0.5">Read-Only</div>
              </div>
              <div className="p-3.5 rounded-xl panel-inset">
                <div className="font-mono text-xl font-bold text-amber-700">
                  {summary?.secrets_redacted_total ?? 0}
                </div>
                <div className="text-xs text-[#526580] mt-0.5">Secrets Masked</div>
              </div>
              <div className="p-3.5 rounded-xl panel-inset">
                <div className="font-mono text-xl font-bold text-[#2C4A8F]">
                  {summary?.playbooks_count ?? 10}
                </div>
                <div className="text-xs text-[#526580] mt-0.5">Playbooks</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 8-Agent Architecture */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#4489BE] mb-1">
              01 · Agent Pipeline
            </div>
            <h2 className="text-xl font-bold text-[#162544] flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#2C4A8F]" />
              8 Specialized Agents, Every Step Auditable
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Select a stage below to view its inputs, checks, and outputs. VerifierAgent loops back to InvestigationAgent whenever evidence is weak.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#84D8EB]/30 border border-[#4489BE]/40 text-[#2C4A8F] text-xs font-mono font-semibold">
            <RefreshCcw className="w-3.5 h-3.5" />
            Verifier ↺ Investigation Loop
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {AGENTS.map((ag) => {
            const active = selectedAgent.id === ag.id;
            return (
              <button
                key={ag.id}
                type="button"
                onClick={() => setSelectedAgent(ag)}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  active
                    ? "bg-[#84D8EB]/25 border-[#2C4A8F] shadow-xs"
                    : "panel-surface hover:border-[#4489BE]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-[#F0F0E1] text-[#2C4A8F]">
                    0{ag.id}
                  </span>
                  {ag.id === 5 && <RefreshCcw className="w-4 h-4 text-[#4489BE]" />}
                  {ag.id === 8 && <Lock className="w-4 h-4 text-amber-700" />}
                </div>
                <div>
                  <div className="text-sm font-bold text-[#162544] leading-snug">{ag.name}</div>
                  <div className="text-xs text-[#526580] mt-0.5">{ag.role}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-6 rounded-xl panel-surface grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="md:col-span-2 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-md bg-[#2C4A8F] text-white">
                Stage 0{selectedAgent.id}
              </span>
              <h3 className="text-base font-bold text-[#162544]">{selectedAgent.name}</h3>
              <span className="text-sm text-[#526580]">— {selectedAgent.role}</span>
            </div>
            <p className="text-sm text-[#334155] leading-relaxed">{selectedAgent.detail}</p>
          </div>
          <div className="space-y-3 text-[13px] panel-inset p-4 rounded-xl">
            <div>
              <span className="text-[#526580] uppercase font-mono text-xs font-semibold">Inputs</span>
              <div className="text-[#162544] mt-1">{selectedAgent.input}</div>
            </div>
            <div className="border-t border-[#DCE5EE] pt-2.5">
              <span className="text-[#526580] uppercase font-mono text-xs font-semibold">Outputs</span>
              <div className="text-[#2C4A8F] font-medium mt-1">{selectedAgent.output}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Signature Capabilities & Guardrails */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#4489BE]">
            02 · Key Capabilities
          </div>
          <h2 className="text-xl font-bold text-[#162544] flex items-center gap-2">
            <Eye className="w-5 h-5 text-[#2C4A8F]" />
            Built Into the Workflow
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {CAPABILITIES.map((cap) => (
              <div key={cap.title} className="p-5 rounded-xl panel-surface space-y-2.5">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg panel-inset">{cap.icon}</div>
                  <h3 className="text-sm font-bold text-[#162544]">{cap.title}</h3>
                </div>
                <p className="text-[13px] text-[#475569] leading-relaxed">{cap.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-700">
            03 · Safety & Governance
          </div>
          <h2 className="text-xl font-bold text-[#162544] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
            9 Non-Negotiable Guardrails
          </h2>
          <div className="p-5 rounded-xl panel-surface space-y-3">
            {GUARDRAILS.map((g, i) => (
              <div key={g} className="flex items-start gap-2.5 text-[13px]">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span className="text-[#334155] leading-snug">
                  <span className="font-mono text-[#64748B] mr-1.5">0{i + 1}.</span>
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
