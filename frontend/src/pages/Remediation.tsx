import React from "react";
import { AlertTriangle, CheckCircle2, Lock, RotateCcw, ShieldAlert, Wrench } from "lucide-react";
import type { IncidentRecord } from "../types";
import { DiffViewer } from "../components/DiffViewer";
import { EvidencePill } from "../components/EvidenceBadge";

export function Remediation({ incident }: { incident: IncidentRecord | null }) {
  if (!incident || !incident.remediation) {
    return (
      <div className="p-10 text-center text-sm text-slate-400 border border-slate-800 rounded-xl bg-[#0F1623]">
        Proposed remediation will appear after RCAAgent and RemediationAgent complete analysis.
      </div>
    );
  }

  const rem = incident.remediation;
  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));

  return (
    <div className="space-y-5">
      {/* Hard non-execution safety banner */}
      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Lock className="w-5 h-5 text-amber-400 shrink-0" />
          <div>
            <div className="text-sm font-bold text-amber-200">
              ADVISORY PROPOSAL ONLY — STATUS: NOT APPLIED
            </div>
            <div className="text-xs text-amber-200/80">
              Read-only enforcement guarantees no repository, config, data, or IAM resource was modified. Human approval is mandatory.
            </div>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 font-mono text-xs font-semibold text-amber-200">
          applied = {String(rem.applied)}
        </span>
      </div>

      {/* Summary card */}
      <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-5 h-5 text-cyan-400" />
            <h1 className="text-lg font-bold text-slate-100">{rem.title}</h1>
          </div>
          <span className="px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-mono text-xs uppercase">
            {rem.fix_type.replaceAll("_", " ")}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono bg-[#090D16] p-3.5 rounded-lg border border-slate-800">
          <div>
            <span className="text-slate-500">Target System / Repo: </span>
            <span className="text-slate-100">{rem.target_repository_or_system}</span>
          </div>
          <div>
            <span className="text-slate-500">Target File / Resource: </span>
            <span className="text-cyan-300">{rem.target_file_or_resource}</span>
          </div>
        </div>

        <p className="text-sm text-slate-200 leading-relaxed">{rem.minimal_change_description}</p>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-400 mr-1">Cited Evidence:</span>
          {rem.evidence_ids.map((eid) => (
            <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
          ))}
        </div>
      </div>

      {/* Non-applied diff preview */}
      <DiffViewer diff={rem.proposed_diff} title={`Proposed Minimal Change · ${rem.target_file_or_resource}`} />

      {/* Impacted, Risks, Validation, Rollback */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            Impacted Components & Risks
          </h2>
          <div>
            <div className="text-[11px] font-mono uppercase text-slate-500 mb-1.5">Impacted Components</div>
            <div className="flex flex-wrap gap-1.5">
              {rem.impacted_components.map((c) => (
                <span key={c} className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-xs">
                  {c}
                </span>
              ))}
            </div>
          </div>
          <div className="space-y-1.5 pt-2 border-t border-slate-800">
            <div className="text-[11px] font-mono uppercase text-amber-400 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Operational Risks
            </div>
            {rem.risks.map((r, i) => (
              <div key={i} className="text-xs text-slate-300">
                • {r}
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Validation Plan & Rollback Considerations
          </h2>
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono uppercase text-emerald-400">Validation Checklist</div>
            {rem.validation_steps.map((v, i) => (
              <div key={i} className="text-xs text-slate-300">
                {i + 1}. {v}
              </div>
            ))}
          </div>
          <div className="space-y-1.5 pt-2 border-t border-slate-800">
            <div className="text-[11px] font-mono uppercase text-cyan-400 flex items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5" />
              Rollback Considerations
            </div>
            {rem.rollback_considerations.map((rb, i) => (
              <div key={i} className="text-xs text-slate-300">
                • {rb}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
