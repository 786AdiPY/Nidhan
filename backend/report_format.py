"""Structured four-section incident report ("NIRNAY — INCIDENT REPORT").

Pure function of an IncidentRecord: every field is derived from the evidence ledger, hypotheses and RCA that the
engine already produced. Nothing here calls a model or invents facts.
"""
from __future__ import annotations

import re
from typing import Any

from backend.models import IncidentRecord, IncidentStatus

_DOMAINS: list[tuple[str, str]] = [
    (r"auth|credential|permission|access|secret|password|iam", "Security / Access (authentication)"),
    (r"network|dns|connect|timeout|latency", "Network"),
    (r"schema|data|quality|duplicate|lineage|pipeline|etl|freshness|transform", "Data pipeline"),
    (r"database|warehouse|sql|query|snowflake|postgres", "Database"),
    (r"deploy|config|infra|resource|memory|cpu|disk|capacity|kubernetes|k8s", "Infrastructure"),
    (r"code|regression|dependency|release|application|service", "Application"),
]


def _domain(inc: IncidentRecord) -> str:
    text = f"{inc.failure_class_id} {inc.failure_class_name}".lower()
    for pattern, label in _DOMAINS:
        if re.search(pattern, text):
            return label
    if any(e.source_type in {"lineage", "metadata"} for e in inc.evidence_ledger):
        return "Data pipeline"
    return "Unclassified"


_GENERIC = re.compile(r"Generic Fallback Investigation Strategy", re.I)


def _plain(text: str) -> str:
    out = _GENERIC.sub("the observed failure", text)
    return out[:1].upper() + out[1:] if out != text else out


def _clip(text: str, n: int) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def _lead(inc: IncidentRecord):
    live = [h for h in inc.hypotheses if h.status != "REFUTED"]
    return max(live or inc.hypotheses, key=lambda h: h.confidence, default=None)


def _is_inconclusive(inc: IncidentRecord) -> bool:
    if not inc.rca or inc.rca.uncertainty_level == "LOW_CONFIDENCE_UNCERTAIN":
        return True
    lead = _lead(inc)
    return bool(lead and lead.status == "INCONCLUSIVE")


def _key_evidence(inc: IncidentRecord, limit: int = 3) -> list[dict[str, str]]:
    ledger = {e.evidence_id: e for e in inc.evidence_ledger}
    ids: list[str] = []
    lead = _lead(inc)
    if lead:
        ids.extend(lead.supporting_evidence_ids)
    if inc.rca:
        for cc in inc.rca.claim_checks:
            ids.extend(cc.cited_evidence_ids)
    picked: list[Any] = []
    seen_types: set[str] = set()
    seen: set[str] = set()
    for eid in ids:
        ev = ledger.get(eid)
        if ev is None or eid in seen or ev.prompt_injection_detected:
            continue
        seen.add(eid)
        picked.append(ev)
    # Prefer variety of source types, then fill with whatever remains.
    ordered = [e for e in picked if not (e.source_type in seen_types or seen_types.add(e.source_type))]
    ordered += [e for e in picked if e not in ordered]
    return [
        {
            "evidence_id": e.evidence_id,
            "source": f"{e.source_type}: {e.source_ref}",
            # metrics carry the numbers that prove the symptom; titles alone ("Metric rows_loaded on x") hide them
            "text": _clip(f"{e.title}: {e.content}" if e.source_type in {"metrics", "metadata"} else e.title, 170),
        }
        for e in ordered[:limit]
    ]


def _timeline(inc: IncidentRecord, limit: int = 6) -> list[dict[str, str]]:
    titles = {e.evidence_id: e.title for e in inc.evidence_ledger}
    rows = [t for t in inc.timeline if t.event_type != "SECURITY_FLAG" and t.evidence_id]
    rows.sort(key=lambda t: t.timestamp)
    if len(rows) > limit:  # keep first, last and an even spread so the story still reads start to end
        step = (len(rows) - 1) / (limit - 1)
        rows = [rows[round(i * step)] for i in range(limit)]
    return [
        {
            "timestamp": t.timestamp,
            "component": t.component,
            "event": _clip(titles.get(t.evidence_id or "", t.summary), 95),
            "evidence_id": t.evidence_id or "",
        }
        for t in rows
    ]


def _chain(inc: IncidentRecord) -> tuple[list[str], list[str]]:
    """(dependency chain, affected components)."""
    rca = inc.rca
    comp = (rca.root_cause_component if rca else "") or inc.first_affected_component
    chain: list[str] = []
    edges = [e for e in inc.evidence_ledger if e.source_type == "lineage" and not e.prompt_injection_detected]
    if rca and rca.dependency_trace and rca.dependency_trace.causal_paths:
        chain = max(rca.dependency_trace.causal_paths, key=len)
    if len(chain) < 2 and edges:
        pairs = re.findall(r"([\w.\-]+)\s*(?:→|->|feeds|depends on)\s*([\w.\-]+)", " ".join(e.content for e in edges))
        for a, b in pairs:
            if not chain:
                chain = [a, b]
            elif chain[-1] == a:
                chain.append(b)
            elif chain[0] == b:
                chain.insert(0, a)
    affected = list(dict.fromkeys([comp, inc.first_affected_component, *(rca.blast_radius_components if rca else [])]))
    return chain, [c for c in affected if c and c != "unknown"]


def _remediation(inc: IncidentRecord, domain: str) -> dict[str, Any] | None:
    r = inc.remediation
    if r is None:
        return None
    text = " ".join([r.minimal_change_description, *r.validation_steps])
    reload_steps = [v for v in r.validation_steps if re.search(r"reload|backfill|re-?run|replay|re-?process", v, re.I)]
    if not reload_steps and domain == "Data pipeline":
        reload_steps = ["Reload or backfill the affected partitions after the fix is deployed (separate step, needs approval)."]
    gate = inc.approval_package.human_gate_status if inc.approval_package else str(inc.status.value)
    return {
        "title": r.title,
        "file": r.target_file_or_resource or r.target_repository_or_system,
        "system": r.target_repository_or_system,
        "change": _clip(r.minimal_change_description or text, 300),
        "patch": [ln for ln in (r.proposed_diff or "").splitlines() if ln.strip()][:14],
        "data_reload": [_clip(x, 200) for x in reload_steps][:2],
        "risks": [_clip(x, 160) for x in r.risks][:3],
        "validation": [_clip(x, 160) for x in r.validation_steps][:3],
        "rollback": [_clip(x, 160) for x in r.rollback_considerations][:2],
        "approval_status": str(gate),
        "applied": False,
    }


def build_incident_report(inc: IncidentRecord) -> dict[str, Any]:
    rca = inc.rca
    lead = _lead(inc)
    false_alarm = inc.is_false_alarm or inc.status == IncidentStatus.FALSE_ALARM
    inconclusive = (not false_alarm) and _is_inconclusive(inc)
    status = "False Alarm" if false_alarm else ("Inconclusive" if inconclusive else "Confirmed")
    unverified = bool(lead and lead.requires_verification and lead.status != "VERIFIED")

    # --- 2. root cause -------------------------------------------------------
    if rca and not false_alarm:
        finding = rca.summary_one_liner or rca.root_cause_description
        why = rca.root_cause_description
        impact = rca.symptom_description
    else:
        finding = rca.summary_one_liner if rca else "No root cause established."
        why = impact = ""
    chain_steps = [s for s in (
        ("What failed", _clip(rca.first_affected_component and (lead.title if lead else rca.root_cause_component) or "", 160) if rca else ""),
        ("Why", _clip(lead.description if lead else why, 240)),
        ("Impact", _clip(impact, 200)),
    ) if s[1]]

    # --- 4. status -----------------------------------------------------------
    missing: list[str] = []
    if rca:
        missing = [m for m in rca.missing_evidence if m]
    if not inconclusive:  # a diagnosed incident only lists checks that would verify the hypothesis, not generic gaps
        missing = [m for m in missing if m.lower().startswith("to verify")] if unverified else []
    if inconclusive and not missing:
        missing = ["Additional logs, metrics or change history for the affected component"]
    if false_alarm:
        next_step = "Approve or reject the false-alarm classification; no remediation needed."
    elif inc.remediation and unverified and lead and lead.unverified_assumptions and not inc.remediation.title.lower().startswith("verify"):
        next_step = (
            f"Verify first (read-only): {lead.unverified_assumptions[0]}. "
            f"If confirmed, then (after human approval): {inc.remediation.title} (proposed, NOT applied)"
        )
    elif inc.remediation:
        next_step = f"{inc.remediation.title}. {inc.remediation.minimal_change_description} (proposed, NOT applied)"
    elif inconclusive:
        next_step = f"Gather the missing evidence, then run: nirnay decide {inc.incident_id} more --note \"...\""
    else:
        next_step = "Review the finding and approve or reject it."
    chain, affected = _chain(inc)

    return {
        "incident_id": inc.incident_id,
        "title": inc.title,
        "detection": {
            "status": status,
            "severity": inc.severity.value if hasattr(inc.severity, "value") else str(inc.severity),
            "failure_domain": _domain(inc),
            "failure_class": inc.failure_class_name,
        },
        "root_cause": {
            "finding": _clip(_plain(finding), 320),
            "hypothesis_unverified": unverified,
            "causal_chain": [{"step": a, "detail": _plain(b)} for a, b in chain_steps],
            "confidence_pct": int(round((rca.confidence if rca else 0) * 100)),
            "observed_facts": [_clip(f, 200) for f in (lead.observed_facts if lead else [])][:4],
            "unverified_assumptions": [_clip(a, 200) for a in (lead.unverified_assumptions if lead else [])][:3],
        },
        "evidence": {
            "key": _key_evidence(inc),
            "timeline": _timeline(inc),
            "dependency_chain": chain,
            "affected_components": affected,
            "surfaced_at": inc.first_affected_component,
            "further_downstream": [c for c in (rca.blast_radius_components if rca else []) if c != inc.first_affected_component],
        },
        "remediation": _remediation(inc, _domain(inc)),
        "investigation": {
            "conclusion": "Inconclusive" if inconclusive else "Diagnosed",
            "missing_evidence": [_clip(m, 200) for m in dict.fromkeys(missing)][:4],
            "next_step": _clip(next_step, 300),
            "evidence_per_loop": list(inc.metrics.evidence_per_loop) if inc.metrics else [],
        },
    }


def render_text(report: dict[str, Any], *, width: int = 100) -> str:
    """Plain-text rendering (also used for the markdown package body)."""
    import textwrap

    def wrap(text: str, indent: str = "   ") -> str:
        return textwrap.fill(text, width=width, initial_indent=indent, subsequent_indent=indent + "  ")

    d, rc, ev, iv = report["detection"], report["root_cause"], report["evidence"], report["investigation"]
    out = [f"NIRNAY — INCIDENT REPORT  ({report['incident_id']})", "", "1. INCIDENT DETECTION"]
    out += [f"   Status:         {d['status']}", f"   Severity:       {d['severity']}", f"   Failure Domain: {d['failure_domain']}", ""]
    out.append("2. ROOT CAUSE")
    label = "Leading hypothesis (not yet verified)" if rc["hypothesis_unverified"] else "Finding"
    out.append(wrap(f"{label}: {rc['finding']}", "   "))
    if rc["causal_chain"]:
        out.append("   Causal chain:")
        out += [wrap(f"{c['step']}: {c['detail']}", "     ") for c in rc["causal_chain"]]
    out.append(f"   Confidence: {rc['confidence_pct']}%")
    if rc["observed_facts"]:
        out.append("   Observed facts:")
        out += [wrap(f"- {f}", "     ") for f in rc["observed_facts"]]
    if rc["unverified_assumptions"]:
        out.append("   Unverified assumptions:")
        out += [wrap(f"- {a}", "     ") for a in rc["unverified_assumptions"]]
    out += ["", "3. INVESTIGATION EVIDENCE", "   Key supporting evidence:"]
    out += [wrap(f"- {k['evidence_id']} [{k['source']}] {k['text']}", "     ") for k in ev["key"]] or ["     - none cited"]
    if ev["timeline"]:
        out.append("   Timeline:")
        out += [f"     {t['timestamp'][:19].replace('T', ' ')}  {t['component']}: {t['event']} ({t['evidence_id']})" for t in ev["timeline"]]
    if ev["dependency_chain"]:
        out.append("   Dependency chain: " + " → ".join(ev["dependency_chain"]))
    out.append("   Affected components: " + (", ".join(ev["affected_components"]) or "unknown"))
    if ev.get("further_downstream"):
        out.append(f"   Surfaced at {ev['surfaced_at']}; further downstream: " + ", ".join(ev["further_downstream"]))
    out += ["", "4. INVESTIGATION STATUS", f"   Conclusion: {iv['conclusion']}"]
    if iv["missing_evidence"]:
        out.append("   Missing evidence:")
        out += [wrap(f"- {m}", "     ") for m in iv["missing_evidence"]]
    out.append(wrap(f"Next step: {iv['next_step']}", "   "))
    rem = report.get("remediation")
    out += ["", "5. PROPOSED REMEDIATION (NOT APPLIED)"]
    if not rem:
        out.append("   None proposed: the root cause is not established well enough to suggest a safe change.")
    if rem:
        out += [wrap(f"Fix: {rem['title']}", "   "), wrap(f"Change: {rem['change']}", "   "), f"   File/resource: {rem['file']}"]
        if rem["patch"]:
            out.append("   Proposed patch:")
            out += [f"     {ln}" for ln in rem["patch"]]
        for label, key in (("Data reload", "data_reload"), ("Risk", "risks"), ("Validation", "validation"), ("Rollback", "rollback")):
            if rem[key]:
                out.append(f"   {label}:")
                out += [wrap(f"- {x}", "     ") for x in rem[key]]
        out.append(f"   Approval status: {rem['approval_status']} (a human must approve; nothing is applied automatically)")
    return "\n".join(out)
