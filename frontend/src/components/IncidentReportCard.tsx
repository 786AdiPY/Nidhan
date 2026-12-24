import { useEffect, useState } from "react";
import { api } from "../api";
import type { IncidentReportData } from "../types";

const STATUS_TONE: Record<string, string> = {
  Confirmed: "text-emerald-400",
  "False Alarm": "text-mute",
  Inconclusive: "text-amber-400",
};

function Block({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-baseline gap-3 font-mono text-[11px] uppercase tracking-wider text-mute-2">
        <span className="text-accent">{n}.</span>
        {title}
      </h3>
      <div className="space-y-3 text-[13px] text-ink-2 leading-relaxed">{children}</div>
    </section>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3">
      <dt className="text-mute-2">{k}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

function Bullets({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="font-mono text-[11px] uppercase text-mute-2">{label}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
}

const ts = (t: string) => t.slice(0, 19).replace("T", " ");

/** The four-section "NIRNAY — Incident Report", built server-side from the evidence ledger. */
export function IncidentReportCard({ incidentId, version }: { incidentId: string; version: string }) {
  const [rep, setRep] = useState<IncidentReportData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    setError(false);
    api
      .getReport(incidentId)
      .then((r) => live && setRep(r))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [incidentId, version]);

  if (error) return null;
  if (!rep) return <div className="rounded-xl panel-surface p-6 text-sm text-mute-2">Building report…</div>;

  const { detection: d, root_cause: rc, evidence: ev, investigation: iv } = rep;
  return (
    <article className="rounded-xl panel-surface p-6 space-y-7" aria-label="Incident report">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-strong">NIRNAY — Incident Report</h2>
        <span className="font-mono text-xs text-mute-2">{rep.incident_id}</span>
      </header>

      <Block n={1} title="Incident detection">
        <dl className="space-y-1.5">
          {d.verdict && <Row k="Verdict"><span className={d.verdict === "False alarm" ? "text-mute" : "text-ink font-semibold"}>{d.verdict}</span></Row>}
          <Row k="Detection"><span className={STATUS_TONE[d.status] ?? ""}>{d.status === "Confirmed" ? "Alert is a real incident" : d.status}</span></Row>
          <Row k="Severity">{d.severity}</Row>
          <Row k="Failure domain">{d.failure_domain}</Row>
        </dl>
      </Block>

      <Block n={2} title="Root cause">
        <p className="text-ink">
          {rc.hypothesis_unverified && (
            <span className="mr-2 rounded-md border border-amber-500/40 px-1.5 py-0.5 font-mono text-[11px] text-amber-400">
              PROBABLE ROOT CAUSE · {rc.confidence_pct}%
            </span>
          )}
          {rc.finding}
        </p>
        {rc.causal_chain.length > 0 && (
          <ol className="space-y-1.5 border-l border-line pl-4">
            {rc.causal_chain.map((c) => (
              <li key={c.step}>
                <span className="font-semibold text-ink">{c.step}: </span>
                {c.detail}
              </li>
            ))}
          </ol>
        )}
        <p className="font-mono text-xs text-mute-2">Confidence {rc.confidence_pct}%</p>
        {rc.observed_facts.length > 0 && (
          <div>
            <p className="font-mono text-[11px] uppercase text-mute-2">Observed facts</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{rc.observed_facts.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
        {(rc.to_confirm_next ?? rc.unverified_assumptions).length > 0 && (
          <div>
            <p className="font-mono text-[11px] uppercase text-amber-400/90">To confirm next</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{(rc.to_confirm_next ?? rc.unverified_assumptions).map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
      </Block>

      <Block n={3} title="Investigation evidence">
        <ul className="space-y-1.5">
          {ev.key.map((k) => (
            <li key={k.evidence_id}>
              <span className="font-mono text-xs text-accent">{k.evidence_id}</span>{" "}
              <span className="text-mute-2">[{k.source}]</span> {k.text}
            </li>
          ))}
        </ul>
        {ev.timeline.length > 0 && <p className="font-mono text-[11px] uppercase text-mute-2">Timeline</p>}
        {ev.timeline.length > 0 && (
          <ul className="space-y-0.5 border-l border-line pl-4 font-mono text-xs">
            {ev.timeline.map((t) => (
              <li key={`${t.timestamp}-${t.evidence_id}`}>
                <span className="text-mute-2">{ts(t.timestamp)}</span> {t.component} · {t.event}{" "}
                <span className="text-accent">{t.evidence_id}</span>
              </li>
            ))}
          </ul>
        )}
        {ev.dependency_chain.length > 1 && (
          <p className="font-mono text-xs">
            <span className="text-mute-2">Dependency chain </span>
            {ev.dependency_chain.join(" → ")}
          </p>
        )}
        {ev.affected_components.length > 0 && (
          <p className="font-mono text-xs">
            <span className="text-mute-2">Affected </span>
            {ev.affected_components.join(", ")}
          </p>
        )}
      </Block>

      <Block n={4} title="Investigation status">
        <dl className="space-y-1.5">
          <Row k="Conclusion"><span className={iv.conclusion === "Diagnosed" ? "text-emerald-400" : "text-amber-400"}>{iv.conclusion}</span></Row>
          {iv.missing_evidence.length > 0 && (
            <Row k="Missing evidence">
              <ul className="list-disc space-y-0.5 pl-4">{iv.missing_evidence.map((m) => <li key={m}>{m}</li>)}</ul>
            </Row>
          )}
          <Row k="Next step">{iv.next_step}</Row>
          {(iv.loop_record ?? []).length > 0 && (
            <Row k="Loops">
              <ul className="list-disc space-y-0.5 pl-4">{iv.loop_record!.map((m) => <li key={m}>{m}</li>)}</ul>
            </Row>
          )}
          {(iv.rejected_claims ?? []).length > 0 && (
            <Row k="Rejected claims">
              <ul className="list-disc space-y-0.5 pl-4">{iv.rejected_claims!.map((m) => <li key={m}>{m} <span className="text-mute-2">(no citation)</span></li>)}</ul>
            </Row>
          )}
          {(iv.llm_timings ?? []).length > 0 && <Row k="LLM calls"><span className="font-mono text-xs">{iv.llm_timings!.join(" · ")}</span></Row>}
        </dl>
      </Block>

      {rep.remediation && (
        <Block n={5} title="Proposed remediation (not applied)">
          <p className="text-ink">{rep.remediation.title}</p>
          <p>{rep.remediation.change}</p>
          <p className="font-mono text-xs"><span className="text-mute-2">File </span>{rep.remediation.file}</p>
          {rep.remediation.patch.length > 0 && (
            <pre className="overflow-x-auto rounded-lg panel-inset p-3 font-mono text-xs leading-relaxed">{rep.remediation.patch.join("\n")}</pre>
          )}
          <Bullets label="Data reload" items={rep.remediation.data_reload} />
          <Bullets label="Risk" items={rep.remediation.risks} />
          <Bullets label="Validation" items={rep.remediation.validation} />
          <Bullets label="Rollback" items={rep.remediation.rollback} />
          <p className="font-mono text-xs"><span className="text-mute-2">Approval status </span>{rep.remediation.approval_status} · a human must approve; nothing is applied automatically</p>
        </Block>
      )}
      {!rep.remediation && (
        <Block n={5} title="Proposed remediation (not applied)">
          <p>None proposed: the root cause is not established well enough to suggest a safe change.</p>
        </Block>
      )}
    </article>
  );
}
