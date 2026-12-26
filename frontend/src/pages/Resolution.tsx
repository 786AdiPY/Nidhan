import React from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, FlaskConical, Lock, RotateCcw, Scale, ShieldAlert, Wrench, Waypoints } from "lucide-react";
import type { IncidentRecord, Level3, ResolutionPlan } from "../types";
import { DiffViewer } from "../components/DiffViewer";
import { EvidencePill } from "../components/EvidenceBadge";
import { IncidentPicker } from "../components/IncidentPicker";

export const ACTION_LABEL: Record<ResolutionPlan["recommendation"]["action"], string> = {
  APPROVE: "Approve",
  APPROVE_WITH_CONDITIONS: "Approve with conditions",
  INVESTIGATE_FURTHER: "Investigate further",
  DO_NOT_APPLY: "Do not apply",
};

const VERDICT_LABEL: Record<ResolutionPlan["review"]["verdict"], string> = {
  SUPPORTED: "Supported",
  SUPPORTED_WITH_CONDITIONS: "Supported with conditions",
  NOT_RECOMMENDED: "Not recommended",
  NOT_REVIEWED: "Not reviewed",
};

const COUNTERFACTUAL_LABEL: Record<string, string> = {
  PLAUSIBLE: "Plausible",
  WEAK: "Weak",
  UNSUPPORTED: "Unsupported",
  NOT_ASSESSED: "Not assessed",
};

function Section({ n, title, icon, children }: { n: number; title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl p-6 panel-surface">
      <h2 className="flex items-center gap-2.5 text-base font-bold text-ink">
        <span className="font-mono text-xs text-mute-2">{String(n).padStart(2, "0")}</span>
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

function List({ items, ordered = false, empty = "None recorded." }: { items: string[]; ordered?: boolean; empty?: string }) {
  if (!items.length) return <p className="text-[13px] text-mute-2">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="text-[13px] leading-relaxed text-ink-2">
          {ordered ? `${i + 1}. ` : "• "}
          {t}
        </li>
      ))}
    </ul>
  );
}

function Sub({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="font-mono text-xs font-semibold uppercase text-mute-2">{label}</div>
      {children}
    </div>
  );
}

function LevelChip({ level }: { level: Level3 }) {
  const strong = level === "HIGH";
  return (
    <span className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${strong ? "border-ink bg-ink text-canvas" : "border-line-strong text-ink-2"}`}>
      {level}
    </span>
  );
}

export function Resolution({
  incident,
  incidents,
  onSelect,
  onOpenApproval,
  onOpenReport,
}: {
  incident: IncidentRecord | null;
  incidents: IncidentRecord[];
  onSelect: (id: string) => void;
  onOpenApproval: (id: string) => void;
  onOpenReport: (id: string) => void;
}) {
  const eligible = incidents.filter((i) => i.resolution);
  const picker = <IncidentPicker incidents={eligible} value={incident?.incident_id ?? ""} onChange={onSelect} />;

  if (!incident || !incident.resolution) {
    return (
      <div className="space-y-4">
        {picker}
        <div className="rounded-xl p-10 text-center text-sm text-mute-2 panel-surface">
          {eligible.length === 0
            ? "No resolution designs yet. Run an investigation on a real incident and its fix proposal will appear here."
            : "This investigation has no resolution design (false alarms and failed runs do not get one)."}
        </div>
      </div>
    );
  }

  const plan = incident.resolution;
  const rec = plan.recommendation;
  const ev = Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e]));
  const change = plan.proposed_change;
  const review = plan.review;
  const cf = review.counterfactual;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {picker}
        <div className="flex gap-2">
          <button type="button" onClick={() => onOpenReport(incident.incident_id)} className="cursor-pointer rounded-lg border border-line-strong bg-inset px-3.5 py-2 text-xs font-medium text-ink hover:bg-hover">
            Investigation report
          </button>
          <button type="button" onClick={() => onOpenApproval(incident.incident_id)} className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-ink px-3.5 py-2 text-xs font-semibold text-canvas hover:bg-ink-hover">
            Go to approval <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Not-applied banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-inset p-5">
        <div className="flex items-center gap-3.5">
          <div className="shrink-0 rounded-xl bg-inset p-2.5 text-mute">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-ink-2">NOT APPLIED — advice only</div>
            <div className="mt-0.5 text-[13px] text-ink-2">Nothing here has been changed in any system. The proposal waits at the human approval gate.</div>
          </div>
        </div>
        <span className="rounded-full border border-line bg-surface px-3.5 py-1.5 font-mono text-xs font-bold text-ink-2">applied = {String(plan.applied)}</span>
      </div>

      {/* Final recommendation */}
      <div className="space-y-3 rounded-xl p-6 panel-surface">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-xs font-semibold uppercase text-mute-2">Recommendation</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">{ACTION_LABEL[rec.action]}</h1>
          </div>
          <div className="text-right">
            <div className="font-mono text-xs uppercase text-mute-2">Confidence in this change</div>
            <div className="text-2xl font-bold text-ink">{rec.confidence_pct}%</div>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-ink-2">{rec.summary}</p>
        {rec.rationale && <p className="text-[13px] leading-relaxed text-mute-2">{rec.rationale}</p>}
        {rec.conditions.length > 0 && (
          <div className="rounded-xl border border-line bg-inset p-4">
            <div className="mb-2 font-mono text-xs font-semibold uppercase text-ink-2">Conditions before anyone applies this</div>
            <List items={rec.conditions} ordered />
          </div>
        )}
      </div>

      {/* 1 Proposed change */}
      <Section n={1} title="Proposed change" icon={<Wrench className="h-4.5 w-4.5 text-mute" />}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">{change.title}</h3>
          <span className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-xs font-semibold uppercase text-mute-2">{change.fix_type.replaceAll("_", " ")}</span>
        </div>
        <div className="grid grid-cols-1 gap-3 rounded-xl p-4 font-mono text-[13px] panel-inset md:grid-cols-2">
          <div><span className="text-mute-2">System: </span><span className="font-semibold text-ink">{change.target_system || "—"}</span></div>
          <div><span className="text-mute-2">Resource: </span><span className="font-semibold text-accent-soft">{change.target_resource || "—"}</span></div>
        </div>
        <p className="text-sm leading-relaxed text-ink-2">{change.description}</p>
        {change.evidence_ids.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold text-mute-2">Cited evidence:</span>
            {change.evidence_ids.map((id) => <EvidencePill key={id} evidenceId={id} evidenceMap={ev} />)}
          </div>
        )}
        {change.proposed_diff && change.proposed_diff.trim() !== "N/A" && <DiffViewer diff={change.proposed_diff} title={`Proposed change · ${change.target_resource || change.title}`} />}
      </Section>

      {/* 2 Impact */}
      <Section n={2} title="Impact assessment" icon={<Waypoints className="h-4.5 w-4.5 text-mute" />}>
        {plan.impact_summary && <p className="text-sm leading-relaxed text-ink-2">{plan.impact_summary}</p>}
        {plan.impacted_components.length === 0 ? (
          <p className="text-[13px] text-mute-2">No dependent components identified.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-ink text-canvas">
                <tr><th className="px-3 py-2 font-semibold">Component</th><th className="px-3 py-2 font-semibold">Relation</th><th className="px-3 py-2 font-semibold">Effect</th><th className="px-3 py-2 font-semibold">Source</th></tr>
              </thead>
              <tbody>
                {plan.impacted_components.map((c) => (
                  <tr key={c.component} className="border-t border-line align-top">
                    <td className="px-3 py-2 font-mono font-semibold text-ink">{c.component}</td>
                    <td className="px-3 py-2 text-ink-2">{c.relationship.replaceAll("_", " ")}</td>
                    <td className="px-3 py-2 text-ink-2">{c.effect || "—"}</td>
                    <td className="px-3 py-2 text-mute-2">{c.source === "dependency_graph" ? "Dependency graph" : "Analysis (not in graph)"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* 3 Risk */}
      <Section n={3} title="Risk assessment" icon={<ShieldAlert className="h-4.5 w-4.5 text-mute" />}>
        {plan.risks.length === 0 ? (
          <p className="text-[13px] text-mute-2">No risks recorded.</p>
        ) : (
          <div className="space-y-3">
            {plan.risks.map((r, i) => (
              <div key={i} className="space-y-2 rounded-xl p-4 panel-inset">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">{r.risk}</span>
                  <span className="ml-auto flex items-center gap-1.5 font-mono text-[11px] text-mute-2">likelihood <LevelChip level={r.likelihood} /> severity <LevelChip level={r.severity} /></span>
                </div>
                {r.mitigation && <p className="text-[13px] text-ink-2"><span className="text-mute-2">Mitigation: </span>{r.mitigation}</p>}
                {r.evidence_ids.length > 0 && <div className="flex flex-wrap gap-2">{r.evidence_ids.map((id) => <EvidencePill key={id} evidenceId={id} evidenceMap={ev} />)}</div>}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* 4 Validation */}
      <Section n={4} title="Validation strategy" icon={<FlaskConical className="h-4.5 w-4.5 text-mute" />}>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Sub label="Pre-checks (read-only)"><List items={plan.validation.pre_checks} ordered /></Sub>
          <Sub label="Staging tests"><List items={plan.validation.staging_tests} ordered /></Sub>
          <Sub label="Expected results"><List items={plan.validation.expected_results} /></Sub>
          <Sub label="Success criteria"><List items={plan.validation.success_criteria} /></Sub>
        </div>
      </Section>

      {/* 5 Rollback */}
      <Section n={5} title="Rollback strategy" icon={<RotateCcw className="h-4.5 w-4.5 text-mute" />}>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Sub label="Rollback steps"><List items={plan.rollback.steps} ordered /></Sub>
          <Sub label="Prerequisites"><List items={plan.rollback.prerequisites} /></Sub>
          <Sub label="Roll back if"><List items={plan.rollback.trigger_conditions} /></Sub>
          <Sub label="Verify after rollback"><List items={plan.rollback.verification} /></Sub>
        </div>
      </Section>

      {/* 6 Independent review */}
      <Section n={6} title="Independent review" icon={<Scale className="h-4.5 w-4.5 text-mute" />}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg border border-line-strong bg-inset px-3 py-1.5 font-mono text-xs font-bold text-ink">{VERDICT_LABEL[review.verdict]}</span>
          <span className="text-xs text-mute-2">A separate reviewer agent challenges the fix; it does not see the planner's reasoning.</span>
        </div>
        {review.reasoning && <p className="text-sm leading-relaxed text-ink-2">{review.reasoning}</p>}
        {review.objections.length > 0 && (
          <div className="space-y-2.5">
            <div className="font-mono text-xs font-semibold uppercase text-mute-2">Objections</div>
            {review.objections.map((o, i) => (
              <div key={i} className="space-y-1.5 rounded-xl p-4 panel-inset">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex items-start gap-2 text-[13px] text-ink"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mute" />{o.concern}</span>
                  <LevelChip level={o.severity} />
                </div>
                {o.condition && <p className="text-[13px] text-ink-2"><span className="text-mute-2">Resolved if: </span>{o.condition}</p>}
              </div>
            ))}
          </div>
        )}
        {cf && cf.assessment !== "NOT_ASSESSED" && (
          <div className="space-y-2 rounded-xl border border-line bg-inset p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase text-ink-2">Counterfactual check — did this cause the incident?</span>
              <span className="font-mono text-xs font-bold text-ink">{COUNTERFACTUAL_LABEL[cf.assessment]}</span>
            </div>
            <p className="text-[13px] text-ink-2">{cf.suspected_cause}</p>
            <ul className="space-y-1 text-[13px] text-ink-2">
              <li>• Cause happened before the symptom: {cf.cause_precedes_symptom === null ? "unknown (no timestamps)" : cf.cause_precedes_symptom ? "yes" : "no"}</li>
              <li>• On a dependency path to the symptom: {cf.on_dependency_path === null ? "unknown" : cf.on_dependency_path ? "yes" : "no"}</li>
              <li>• Contradicting evidence items: {cf.contradicting_evidence}</li>
            </ul>
            {cf.notes && <p className="text-[13px] text-mute-2">{cf.notes}</p>}
          </div>
        )}
      </Section>

      {/* Decision memory */}
      {plan.past_decisions.length > 0 && (
        <div className="space-y-3 rounded-xl p-6 panel-surface">
          <h2 className="flex items-center gap-2.5 text-base font-bold text-ink"><CheckCircle2 className="h-4.5 w-4.5 text-mute" />What engineers decided before</h2>
          <p className="text-xs text-mute-2">Earlier human decisions on similar incidents. Context only; it is not evidence about this incident.</p>
          {plan.past_decisions.map((d) => (
            <div key={d.incident_id} className="space-y-1 rounded-xl p-4 text-[13px] panel-inset">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => onOpenReport(d.incident_id)} className="cursor-pointer font-mono font-bold text-accent-soft hover:underline">{d.incident_id}</button>
                <span className="font-mono text-xs font-bold text-ink">{d.decision.replaceAll("_", " ")}</span>
                <span className="text-mute-2">by {d.reviewer}</span>
              </div>
              <div className="text-ink-2">{d.title}</div>
              {d.notes && <div className="text-mute-2">“{d.notes}”</div>}
              <div className="text-xs text-mute-2">Matched on {d.match}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
