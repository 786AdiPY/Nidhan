import type { EvidenceItem, IncidentRecord, RunMetrics, SubmissionPayload } from "../types";
import { sha256Hex } from "./bundle";

export const TERMINAL_STATUSES = new Set(["PENDING_APPROVAL", "APPROVED", "REJECTED", "FAILED", "FALSE_ALARM", "NEEDS_MORE_INFO"]);

export function isTerminal(status: string): boolean {
  return TERMINAL_STATUSES.has(status);
}

/** Level 01 reports end at diagnosis; "pending approval" is a Level 02 concern and is not surfaced as a state here. */
export function runStateLabel(status: string): string {
  if (status === "FAILED") return "Failed";
  if (status === "FALSE_ALARM") return "False alarm";
  if (isTerminal(status)) return "Completed";
  return status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");
}

export interface MetricView {
  value: string;
  note: string;
  measured: boolean;
}

export function describeTokens(m?: RunMetrics | null): MetricView {
  if (!m) return { value: "—", note: "Not available until the run finishes", measured: false };
  const total = m.total_tokens ?? 0;
  switch (m.token_measurement) {
    case "provider_reported":
      return { value: total.toLocaleString(), note: `Measured · reported by ${m.provider || "provider"}`, measured: true };
    case "estimated":
      return { value: `~${total.toLocaleString()}`, note: "Estimated, not provider-reported", measured: false };
    case "none_deterministic":
      return { value: "0", note: "No LLM calls — deterministic engine", measured: true };
    case "mock":
      return { value: "—", note: "Mock run — no real usage", measured: false };
    default:
      return { value: "Unavailable", note: "Provider did not report usage", measured: false };
  }
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function pct(x: number | undefined | null): string {
  return `${Math.round((x ?? 0) * 100)}%`;
}

function locatorText(ev: EvidenceItem): string {
  const loc = ev.source_locator ?? {};
  const parts = Object.entries(loc)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  return parts.length ? parts.join(", ") : "no precise locator recorded";
}

export function locatorOf(ev: EvidenceItem): string {
  return locatorText(ev);
}

function oneLine(text: string, max = 400): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const HYP_BUCKET: Record<string, "supported" | "rejected" | "unresolved"> = {
  VERIFIED: "supported",
  SUPPORTED: "supported",
  REFUTED: "rejected",
  OPEN: "unresolved",
  CHALLENGED: "unresolved",
  INCONCLUSIVE: "unresolved",
};

export function hypothesisBucket(status: string): "supported" | "rejected" | "unresolved" {
  return HYP_BUCKET[status] ?? "unresolved";
}

/** Human-readable Markdown report. Only diagnosis content — remediation is deliberately out of scope for Level 01. */
export function buildMarkdown(inc: IncidentRecord): string {
  const rca = inc.rca;
  const m = inc.metrics;
  const tok = describeTokens(m);
  const L: string[] = [];

  L.push(`# Investigation Report — ${inc.incident_id}`, "", `**${inc.title}**`, "");
  L.push(
    `- **Severity:** ${inc.severity}${inc.severity_justification ? ` — ${oneLine(inc.severity_justification, 240)}` : ""}`,
    `- **Outcome:** ${inc.is_false_alarm ? "False alarm" : runStateLabel(inc.status)}`,
    `- **Failure class:** ${inc.failure_class_name}`,
    `- **First affected component:** \`${inc.first_affected_component}\``,
    `- **Created:** ${inc.created_at}`,
    ""
  );

  L.push("## 1. Incident summary", "");
  if (rca) {
    L.push(`**Observed symptoms:** ${rca.symptom_description}`, "");
    L.push(
      `**Affected components:** ${(rca.blast_radius_components.length ? rca.blast_radius_components : [rca.first_affected_component]).map((c) => `\`${c}\``).join(", ")}`,
      ""
    );
    L.push(`**Known impact / blast radius:** ${rca.blast_radius_components.length} component(s) in traced downstream path.`, "");
  } else {
    L.push("_No diagnosis was produced for this run._", "");
  }

  L.push("## 2. Detection", "");
  if (inc.correlated_alerts.length) {
    inc.correlated_alerts.forEach((a, i) => L.push(`${i + 1}. ${oneLine(JSON.stringify(a), 300)}`));
  } else {
    L.push("_No correlated alerts recorded._");
  }
  L.push("");

  L.push("## 3. Root-cause diagnosis", "");
  if (rca) {
    L.push(`**${rca.summary_one_liner}**`, "");
    L.push(`- **Root cause:** ${rca.root_cause_description}`, `- **Root-cause component:** \`${rca.root_cause_component}\``);
    L.push(`- **Symptom vs cause:** ${rca.symptom_vs_cause_separation}`, "");
  }

  L.push("## 4. Causal chain", "");
  if (rca && rca.causal_nodes.length) {
    const label = new Map(rca.causal_nodes.map((n) => [n.node_id, n.label]));
    rca.causal_nodes.forEach((n) =>
      L.push(`- **${n.role.replaceAll("_", " ")}** · ${n.label} — ${oneLine(n.details, 240)}${n.evidence_ids.length ? ` [${n.evidence_ids.join(", ")}]` : ""}`)
    );
    if (rca.causal_edges.length) {
      L.push("", "Edges:");
      rca.causal_edges.forEach((e) =>
        L.push(`- ${label.get(e.source) ?? e.source} → ${label.get(e.target) ?? e.target} (${e.relationship})${e.evidence_ids.length ? ` [${e.evidence_ids.join(", ")}]` : ""}`)
      );
    }
  } else {
    L.push("_No causal chain was established._");
  }
  L.push("");

  L.push("## 5. Evidence ledger", "", "| ID | Source | Timestamp | Locator | Summary |", "|---|---|---|---|---|");
  inc.evidence_ledger.forEach((ev) =>
    L.push(
      `| ${ev.evidence_id} | ${ev.source_type} · ${ev.source_ref.replaceAll("|", "\\|")} | ${ev.timestamp} | ${locatorText(ev).replaceAll("|", "\\|")} | ${oneLine(ev.title, 120).replaceAll("|", "\\|")}${ev.prompt_injection_detected ? " ⚠ quarantined" : ""} |`
    )
  );
  if (!inc.evidence_ledger.length) L.push("| — | — | — | — | No evidence retrieved |");
  L.push("");

  L.push("## 6. Hypothesis results", "");
  (["supported", "rejected", "unresolved"] as const).forEach((bucket) => {
    const items = inc.hypotheses.filter((h) => hypothesisBucket(h.status) === bucket);
    L.push(`### ${bucket.charAt(0).toUpperCase() + bucket.slice(1)} (${items.length})`, "");
    if (!items.length) L.push("_None._", "");
    items.forEach((h) => {
      L.push(`- **${h.hypothesis_id} — ${h.title}** (${h.status}, ${pct(h.confidence)})`, `  - ${oneLine(h.description, 300)}`);
      if (h.supporting_evidence_ids.length) L.push(`  - Supporting: ${h.supporting_evidence_ids.join(", ")}`);
      if (h.contradicting_evidence_ids.length) L.push(`  - Contradicting: ${h.contradicting_evidence_ids.join(", ")}`);
      [...h.challenger_notes, ...h.verifier_notes].forEach((n) => L.push(`  - Note: ${oneLine(n, 300)}`));
    });
    if (items.length) L.push("");
  });

  L.push("## 7. Confidence and limitations", "");
  if (rca) {
    L.push(`- **Confidence:** ${pct(rca.confidence)} (${rca.uncertainty_level.replaceAll("_", " ").toLowerCase()})`);
    L.push(`- **Basis:** ${rca.uncertainty_rationale}`);
    L.push(`- **Evidence coverage:** ${pct(rca.evidence_coverage)} · **Conflicting signals:** ${rca.conflicting_evidence_count}`);
    if (rca.missing_evidence.length) {
      L.push("- **Missing evidence:**");
      rca.missing_evidence.forEach((x) => L.push(`  - ${x}`));
    }
    if (rca.escalation_recommended) L.push("- **Escalation recommended:** a human should review before acting on this diagnosis.");
    const weak = rca.claim_checks.filter((c) => !c.grounded);
    if (weak.length) {
      L.push("- **Claims not fully grounded:**");
      weak.forEach((c) => L.push(`  - ${oneLine(c.claim, 240)} (${c.verification_status})`));
    }
    if (rca.rejected_uncited_claims?.length) {
      L.push(`- **Rejected for lacking citations (${rca.rejected_uncited_claims.length}):**`);
      rca.rejected_uncited_claims.forEach((c) => L.push(`  - ${c}`));
    }
  }
  L.push("");

  L.push("## Run metrics", "");
  L.push(
    `- **Runtime:** ${m ? formatDuration(m.wall_clock_ms) : "unavailable"}`,
    `- **LLM tokens:** ${tok.value} (${tok.note})`,
    `- **Tool calls:** ${inc.tool_calls.length}`,
    `- **Engine:** ${m?.engine_mode ?? "unknown"} · model ${m?.model_version ?? "unknown"} · seed ${m?.seed ?? "n/a"} · run ${m?.run_id ?? "n/a"}`,
    `- **Guardrails:** read-only enforced=${inc.guardrails.read_only_enforced}, blocked write attempts=${inc.guardrails.write_attempts_blocked}, secrets redacted=${inc.guardrails.secrets_redacted_count}, prompt injections quarantined=${inc.guardrails.prompt_injections_detected}`,
    "",
    "_NIRNAY is an investigation advisor. No production change was made._",
    ""
  );
  return L.join("\n");
}

/** Machine-readable package. Excludes remediation/approval content (Level 02) and keeps reproducibility inputs. */
export async function buildJsonPackage(inc: IncidentRecord, submission?: SubmissionPayload | null) {
  const files = submission ? Object.keys(submission.files) : [];
  const inputHash = submission ? await sha256Hex(JSON.stringify(submission)) : null;
  return {
    package_version: "nirnay-investigation-1.0",
    generated_at: new Date().toISOString(),
    incident: {
      incident_id: inc.incident_id,
      title: inc.title,
      status: inc.status,
      severity: inc.severity,
      severity_justification: inc.severity_justification,
      is_false_alarm: inc.is_false_alarm,
      failure_class: { id: inc.failure_class_id, name: inc.failure_class_name },
      first_affected_component: inc.first_affected_component,
      created_at: inc.created_at,
    },
    input_reference: {
      source_bundle_id: inc.source_bundle_id ?? null,
      submitted_files: files,
      description_provided: Boolean(submission?.description?.trim()),
      submission_sha256: inputHash,
      note: submission ? undefined : "Submission input is only retained in the browser session that created the run.",
    },
    run_configuration: inc.metrics ?? null,
    detection: { correlated_alerts: inc.correlated_alerts },
    diagnosis: inc.rca ?? null,
    evidence_ledger: inc.evidence_ledger,
    hypotheses: inc.hypotheses,
    timeline: inc.timeline,
    tool_calls: inc.tool_calls,
    execution_events: inc.events,
    guardrails: inc.guardrails,
  };
}

export function downloadBlob(filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
