import React from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert, Sparkles } from "lucide-react";
import type { IncidentRecord } from "../types";
import { CausalGraphSvg } from "../components/CausalGraphSvg";
import { EvidencePill } from "../components/EvidenceBadge";

export function RcaWorkspace({ incident }: { incident: IncidentRecord | null }) {
  if (!incident || !incident.rca) {
    return (
      <div className="p-10 text-center text-sm text-slate-400 border border-slate-800 rounded-xl bg-[#0F1623]">
        RCA analysis will populate once VerifierAgent and RCAAgent finish processing the selected incident.
      </div>
    );
  }

  const rca = incident.rca;
  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));
  const isUncertain = rca.uncertainty_level === "LOW_CONFIDENCE_UNCERTAIN";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-cyan-300 font-semibold">{incident.incident_id}</span>
            <span className="text-xs text-slate-500">·</span>
            <span className="text-xs text-slate-400">{rca.failure_class_name}</span>
          </div>
          <h1 className="text-xl font-bold text-slate-100 mt-0.5">Root Cause Analysis Workspace</h1>
        </div>
        <div
          className={`px-3.5 py-2 rounded-xl border font-mono text-xs flex items-center gap-2 ${
            isUncertain
              ? "bg-amber-500/15 border-amber-500/40 text-amber-200"
              : "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
          }`}
        >
          {isUncertain ? <HelpCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>
            Confidence: {Math.round(rca.confidence * 100)}% ({rca.uncertainty_level.replaceAll("_", " ")})
          </span>
        </div>
      </div>

      {/* Symptom vs Cause Distinction */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-[#0F1623] border border-cyan-500/35 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-300">
              Downstream Alert Symptom
            </span>
            <span className="font-mono text-xs text-slate-400">First alerted: {rca.first_affected_component}</span>
          </div>
          <p className="text-sm text-slate-200 leading-relaxed">{rca.symptom_description}</p>
        </div>

        <div
          className={`p-5 rounded-xl bg-[#0F1623] border space-y-2 ${
            isUncertain ? "border-amber-500/40" : "border-rose-500/40"
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-[11px] font-mono uppercase tracking-wider ${
                isUncertain ? "text-amber-300" : "text-rose-300"
              }`}
            >
              Underlying Root Cause
            </span>
            <span className="font-mono text-xs text-slate-300">Component: {rca.root_cause_component}</span>
          </div>
          <p className="text-sm text-slate-100 leading-relaxed font-medium">{rca.root_cause_description}</p>
        </div>
      </div>

      {/* Uncertainty-Aware Diagnosis Panel */}
      <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Uncertainty-Aware Diagnosis & Evidence Coverage</h2>
          {rca.escalation_recommended && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono">
              Escalation Recommended — Honest Uncertainty Active
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 rounded-lg bg-[#090D16] border border-slate-800 space-y-1">
            <div className="text-slate-400">Confidence Score</div>
            <div className="text-xl font-bold font-mono text-slate-100">{Math.round(rca.confidence * 100)}%</div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full ${isUncertain ? "bg-amber-400" : "bg-emerald-400"}`}
                style={{ width: `${Math.round(rca.confidence * 100)}%` }}
              />
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-[#090D16] border border-slate-800 space-y-1">
            <div className="text-slate-400">Telemetry Pillar Coverage</div>
            <div className="text-xl font-bold font-mono text-cyan-300">
              {Math.round(rca.evidence_coverage * 100)}%
            </div>
            <div className="text-slate-500">Logs · Metrics · Exec · Change · Lineage</div>
          </div>
          <div className="p-3.5 rounded-lg bg-[#090D16] border border-slate-800 space-y-1">
            <div className="text-slate-400">Conflicting Signals</div>
            <div className="text-xl font-bold font-mono text-rose-300">{rca.conflicting_evidence_count}</div>
            <div className="text-slate-500">{rca.missing_evidence.length} missing evidence item(s)</div>
          </div>
        </div>
        <p className="text-xs text-slate-300">{rca.uncertainty_rationale}</p>
        {rca.missing_evidence.length > 0 && (
          <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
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

      {/* Causal Intelligence Graph */}
      <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Causal Intelligence Graph & Blast Radius</h2>
            <p className="text-xs text-slate-400">
              Click any node to inspect timestamps and retrieved EV-* evidence references.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-400">
            Blast radius: {rca.blast_radius_components.join(", ") || rca.first_affected_component}
          </div>
        </div>
        <CausalGraphSvg nodes={rca.causal_nodes} edges={rca.causal_edges} evidenceMap={evidenceMap} />
      </div>

      {/* Adversarial RCA Claim Grounding Audit */}
      <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
        <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-emerald-400" />
          Verifier Evidence-Grounding Audit
        </h2>
        <div className="space-y-2.5">
          {rca.claim_checks.map((cc, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-lg bg-[#090D16] border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                      cc.grounded
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                        : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                    }`}
                  >
                    {cc.verification_status}
                  </span>
                  <span className="text-slate-200 font-medium">{cc.claim}</span>
                </div>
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
        <div className="p-5 rounded-xl bg-violet-950/20 border border-violet-500/35 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-violet-200 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-400" />
              Counterfactual Analysis (Stretch Capability)
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 font-mono text-[10px] text-violet-200">
              ANALYTICAL SIMULATION — NOT PROOF OF CAUSATION
            </span>
          </div>
          <div className="text-xs text-slate-200 font-medium">{rca.counterfactual.counterfactual_question}</div>
          <p className="text-xs text-slate-300 leading-relaxed">{rca.counterfactual.simulated_outcome}</p>
          <div className="text-[11px] font-mono text-violet-300/80">{rca.counterfactual.disclaimer}</div>
        </div>
      )}
    </div>
  );
}
