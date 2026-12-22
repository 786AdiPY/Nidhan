import React from "react";
import { AlertTriangle, CheckCircle2, Lock, RotateCcw, ShieldAlert, Wrench } from "lucide-react";
import type { IncidentRecord } from "../types";
import { DiffViewer } from "../components/DiffViewer";
import { EvidencePill } from "../components/EvidenceBadge";

export function Remediation({ incident }: { incident: IncidentRecord | null }) {
  if (!incident || !incident.remediation) {
    return (
      <div className="p-10 text-center text-sm text-[#526580] rounded-xl panel-surface">
        Proposed remediation will appear after RCAAgent and RemediationAgent complete analysis.
      </div>
    );
  }

  const rem = incident.remediation;
  const evidenceMap = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));

  return (
    <div className="space-y-6">
      {/* Hard non-execution safety banner */}
      <div className="p-5 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 rounded-xl bg-amber-100 text-amber-800 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-amber-950">
              ADVISORY PROPOSAL ONLY — NOT APPLIED
            </div>
            <div className="text-[13px] text-amber-900 mt-0.5">
              Read-only enforcement guarantees zero files, configs, data, or IAM policies were modified. Human approval is required.
            </div>
          </div>
        </div>
        <span className="px-3.5 py-1.5 rounded-full bg-white border border-amber-300 font-mono text-xs font-bold text-amber-900">
          applied = {String(rem.applied)}
        </span>
      </div>

      {/* Summary card */}
      <div className="p-6 rounded-xl panel-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-5 h-5 text-[#2C4A8F]" />
            <h1 className="text-xl font-bold text-[#162544] tracking-tight">{rem.title}</h1>
          </div>
          <span className="px-3 py-1 rounded-lg bg-[#84D8EB]/30 border border-[#4489BE]/40 text-[#2C4A8F] font-mono text-xs font-semibold uppercase">
            {rem.fix_type.replaceAll("_", " ")}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px] font-mono panel-inset p-4 rounded-xl">
          <div>
            <span className="text-[#526580]">Target System / Repo: </span>
            <span className="text-[#162544] font-semibold">{rem.target_repository_or_system}</span>
          </div>
          <div>
            <span className="text-[#526580]">Target File / Resource: </span>
            <span className="text-[#2C4A8F] font-semibold">{rem.target_file_or_resource}</span>
          </div>
        </div>

        <p className="text-sm text-[#334155] leading-relaxed">{rem.minimal_change_description}</p>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#526580] mr-1">Cited Evidence:</span>
          {rem.evidence_ids.map((eid) => (
            <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
          ))}
        </div>
      </div>

      {/* Non-applied diff preview */}
      <DiffViewer diff={rem.proposed_diff} title={`Proposed Minimal Change · ${rem.target_file_or_resource}`} />

      {/* Impacted, Risks, Validation, Rollback */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="p-6 rounded-xl panel-surface space-y-4">
          <h2 className="text-base font-bold text-[#162544] flex items-center gap-2">
            <ShieldAlert className="w-4.5 h-4.5 text-rose-600" />
            Impacted Components & Risks
          </h2>
          <div>
            <div className="text-xs font-mono font-semibold uppercase text-[#526580] mb-2">Impacted Components</div>
            <div className="flex flex-wrap gap-2">
              {rem.impacted_components.map((c) => (
                <span key={c} className="px-2.5 py-1 rounded-lg panel-inset text-[#162544] font-mono text-xs font-medium">
                  {c}
                </span>
              ))}
            </div>
          </div>
          <div className="space-y-2 pt-3 border-t border-[#E2E8F0]">
            <div className="text-xs font-mono font-semibold uppercase text-amber-800 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Operational Risks
            </div>
            {rem.risks.map((r, i) => (
              <div key={i} className="text-[13px] text-[#334155] leading-relaxed">
                • {r}
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 rounded-xl panel-surface space-y-4">
          <h2 className="text-base font-bold text-[#162544] flex items-center gap-2">
            <CheckCircle2 className="w-4.5 h-4.5 text-emerald-700" />
            Validation & Rollback Plan
          </h2>
          <div className="space-y-2">
            <div className="text-xs font-mono font-semibold uppercase text-emerald-800">Validation Checklist</div>
            {rem.validation_steps.map((v, i) => (
              <div key={i} className="text-[13px] text-[#334155] leading-relaxed">
                {i + 1}. {v}
              </div>
            ))}
          </div>
          <div className="space-y-2 pt-3 border-t border-[#E2E8F0]">
            <div className="text-xs font-mono font-semibold uppercase text-[#2C4A8F] flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" />
              Rollback Considerations
            </div>
            {rem.rollback_considerations.map((rb, i) => (
              <div key={i} className="text-[13px] text-[#334155] leading-relaxed">
                • {rb}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
