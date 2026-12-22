import React from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, HelpCircle, ShieldAlert, Sparkles } from "lucide-react";
import type { IncidentRecord } from "../types";
import { CausalGraphSvg } from "../components/CausalGraphSvg";
import { EvidencePill } from "../components/EvidenceBadge";

function ConfidenceArc({ pct, uncertain }: { pct: number; uncertain: boolean }) {
  const clamped = Math.min(100, Math.max(0, pct));
  const r = 34;
  const halfC = Math.PI * r;
  const dash = (clamped / 100) * halfC;
  const strokeColor = uncertain ? "#F59E0B" : "#10B981";
  return (
    <div className="relative flex flex-col items-center justify-center w-28">
      <svg width="96" height="54" viewBox="0 0 96 54">
        <path
          d="M 14 46 A 34 34 0 0 1 82 46"
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M 14 46 A 34 34 0 0 1 82 46"
          fill="none"
          stroke={strokeColor}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${halfC}`}
        />
      </svg>
      <div className="-mt-6 font-mono text-lg font-bold text-white tabular-nums">{clamped}%</div>
      <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400">Confidence</div>
    </div>
  );
}

export function RcaWorkspace({ incident }: { incident: IncidentRecord | null }) {
  if (!incident || !incident.rca) {
    return (
      <div className="p-10 text-center text-sm text-slate-400 rounded-xl panel-surface">
        RCA analysis will populate once VerifierAgent and RCAAgent finish processing the selected incident.
      </div>
    );
  }

  const rca = incident.rca;
  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));
  const isUncertain = rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN";
  const confPct = Math.round(rca.confidence * 100);

  return (
    <div className="space-y-6">
      {/* Executive Diagnostic Header */}
      <div className="p-5 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono text-cyan-300 font-semibold">{incident.incident_id}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">{rca.failure_class_name}</span>
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">Root Cause Analysis Workspace</h1>
          <p className="text-xs text-slate-300 leading-relaxed">{rca.summary_one_liner}</p>
        </div>

        <div className="flex items-center gap-4">
          <ConfidenceArc pct={confPct} uncertain={isUncertain} />
          <div
            className={`px-3.5 py-2 rounded-xl border font-mono text-xs flex items-center gap-2 ${
              isUncertain
                ? "bg-amber-500/15 border-amber-500/40 text-amber-200"
                : "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
            }`}
          >
            {isUncertain ? <HelpCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{rca.uncertainty_level.replaceAll("_", " ")}</span>
          </div>
        </div>
      </div>

      {/* Symptom vs Cause Distinction with directional flow indicator */}
      <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <div
          className={`p-5 rounded-xl panel-surface border space-y-2.5 ${
            isUncertain ? "border-amber-500/40" : "border-rose-500/40"
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase tracking-wider border ${
                isUncertain
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                  : "bg-rose-500/15 text-rose-300 border-rose-500/35"
              }`}
            >
              1 · Underlying Root Cause
            </span>
            <span className="font-mono text-xs text-slate-300">Origin: {rca.root_cause_component}</span>
          </div>
          <p className="text-sm text-white leading-relaxed font-medium">{rca.root_cause_description}</p>
        </div>

        <div className="p-5 rounded-xl panel-surface border border-cyan-500/35 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="px-2 py-0.5 rounded font-mono text-[10px] uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
              2 · Downstream Alert Symptom
            </span>
            <span className="font-mono text-xs text-slate-400">First alerted: {rca.first_affected_component}</span>
          </div>
          <p className="text-sm text-slate-200 leading-relaxed">{rca.symptom_description}</p>
        </div>

        <div className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#090D18] border border-cyan-400/40 items-center justify-center shadow-lg z-10">
          <ArrowRight className="w-4 h-4 text-cyan-300" />
        </div>
      </div>

      {/* Uncertainty-Aware Diagnosis Panel */}
      <div className="p-5 rounded-xl panel-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">Uncertainty-Aware Diagnosis & Evidence Coverage</h2>
          {rca.escalation_recommended && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono">
              Escalation Recommended — Honest Uncertainty Active
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 rounded-xl panel-inset space-y-1.5">
            <div className="text-slate-400">Confidence Score</div>
            <div className="text-xl font-bold font-mono text-white tabular-nums">{confPct}%</div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full ${isUncertain ? "bg-amber-400" : "bg-emerald-400"}`}
                style={{ width: `${confPct}%` }}
              />
            </div>
          </div>
          <div className="p-3.5 rounded-xl panel-inset space-y-1.5">
            <div className="text-slate-400">Telemetry Pillar Coverage</div>
            <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums">
              {Math.round(rca.evidence_coverage * 100)}%
            </div>
            <div className="text-slate-500">Logs · Metrics · Exec · Change · Lineage</div>
          </div>
          <div className="p-3.5 rounded-xl panel-inset space-y-1.5">
            <div className="text-slate-400">Conflicting Signals</div>
            <div className="text-xl font-bold font-mono text-rose-300 tabular-nums">
              {rca.conflicting_evidence_count}
            </div>
            <div className="text-slate-500">{rca.missing_evidence.length} missing evidence item(s)</div>
          </div>
        </div>
        <p className="text-xs text-slate-300">{rca.uncertainty_rationale}</p>
        {rca.confidence_breakdown && (
          <div className="p-3.5 rounded-xl panel-inset text-[11px] font-mono space-y-1.5">
            <div className="text-cyan-300">
              Formula: {rca.confidence_breakdown.formula}
            </div>
            <div className="flex flex-wrap gap-4 text-slate-300">
              <span>+0.45·H = {rca.confidence_breakdown.base_hypothesis_score}</span>
              <span>+0.45·Cov = {rca.confidence_breakdown.evidence_coverage_term}</span>
              <span>-0.15·Conf = -{rca.confidence_breakdown.conflict_penalty}</span>
              <span>-0.08·Miss = -{rca.confidence_breakdown.missing_source_penalty}</span>
              <span className="text-white font-semibold">= {rca.confidence_breakdown.final_confidence}</span>
            </div>
            {rca.confidence_breakdown.cap_applied && (
              <div className="text-amber-300">{rca.confidence_breakdown.cap_applied}</div>
            )}
          </div>
        )}
        {rca.missing_evidence.length > 0 && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
            <div className="font-mono text-[10px] uppercase text-amber-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Explicitly Declared Missing Evidence
            </div>
            {rca.missing_evidence.map((m, idx) => (
              <div key={idx}>• {m}</div>
            ))}
          </div>
        )}
      </div>

      {/* Causal Intelligence Graph + P0 Dependency Trace */}
      <div className="p-5 rounded-xl panel-surface space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">P0 Dependency Trace & Causal Graph UI (P1)</h2>
            <p className="text-xs text-slate-400">
              Upstream/downstream paths are traced deterministically in P0; interactive Dagre graph visualizes blast radius.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-400">
            Blast radius: {rca.blast_radius_components.join(", ") || rca.first_affected_component}
          </div>
        </div>
        {rca.dependency_trace && rca.dependency_trace.causal_paths.length > 0 && (
          <div className="p-3 rounded-xl panel-inset text-[11px] font-mono space-y-1">
            <span className="text-cyan-300 uppercase text-[10px]">P0 Traced Causal Paths:</span>
            <div className="flex flex-wrap gap-2">
              {rca.dependency_trace.causal_paths.map((path, i) => (
                <span key={i} className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-slate-200">
                  {path.join(" → ")}
                </span>
              ))}
            </div>
          </div>
        )}
        <CausalGraphSvg nodes={rca.causal_nodes} edges={rca.causal_edges} evidenceMap={evidenceMap} />
      </div>

      {/* Adversarial RCA Claim Grounding Audit */}
      <div className="p-5 rounded-xl panel-surface space-y-3">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-emerald-400" />
          Verifier Evidence-Grounding Audit
        </h2>
        <div className="space-y-2.5">
          {rca.claim_checks.map((cc, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-xl panel-inset flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[10px] border shrink-0 ${
                    cc.grounded
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                      : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                  }`}
                >
                  {cc.verification_status}
                </span>
                <span className="text-slate-200 font-medium leading-relaxed">{cc.claim}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 shrink-0">
                {cc.cited_evidence_ids.map((eid) => (
                  <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Counterfactual Analysis (Stretch) */}
      {rca.counterfactual && (
        <div className="p-5 rounded-xl bg-violet-950/20 border border-violet-500/35 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-violet-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-400" />
              Counterfactual Analysis (Stretch Capability)
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 font-mono text-[10px] text-violet-200">
              ANALYTICAL SIMULATION — NOT PROOF OF CAUSATION
            </span>
          </div>
          <div className="text-xs text-white font-medium">{rca.counterfactual.counterfactual_question}</div>
          <p className="text-xs text-slate-300 leading-relaxed">{rca.counterfactual.simulated_outcome}</p>
          {rca.counterfactual.prevented_components.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-violet-300 font-mono">Simulated SLA-preserved nodes:</span>
              {rca.counterfactual.prevented_components.map((c) => (
                <span key={c} className="px-2 py-0.5 rounded bg-violet-500/15 border border-violet-400/30 font-mono text-violet-200">
                  {c}
                </span>
              ))}
            </div>
          )}
          <div className="text-[11px] font-mono text-violet-300/80">{rca.counterfactual.disclaimer}</div>
        </div>
      )}
    </div>
  );
}
