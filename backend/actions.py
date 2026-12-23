from __future__ import annotations

import uuid
from typing import Any, Literal, Optional

from backend.guardrails import redact_sensitive_text, redact_structure
from backend.models import (
    ArtifactRecord,
    IncidentRecord,
    RemediationTicketRecord,
    TeamNotificationRecord,
    utc_now_iso,
)
from backend.persistence import ArtifactPersistence

_SEVERITY_TO_PRIORITY: dict[str, Literal["P1", "P2", "P3", "P4"]] = {
    "SEV1": "P1",
    "SEV2": "P2",
    "SEV3": "P3",
    "SEV4": "P4",
}


def _clean_text(value: Optional[str]) -> str:
    return str(redact_sensitive_text(value or "")[0])


def _clean_data(value: Any) -> Any:
    return redact_structure(value)[0]


def generate_incident_report(
    incident: IncidentRecord,
    persistence: ArtifactPersistence,
    custom_instructions: Optional[str] = None,
) -> ArtifactRecord:
    """
    Generate an Aurora-style Incident Report / Postmortem Markdown + JSON artifact.

    Strictly redacts sensitive fields before storage and preserves Nidhan's
    non-applied remediation invariant.
    """
    rca = incident.rca
    rem = incident.remediation
    guard = incident.guardrails

    raw_note = _clean_text(custom_instructions)

    timeline_lines: list[str] = []
    for ev in incident.timeline[:40]:
        ev_ref = f" [{ev.evidence_id}]" if ev.evidence_id else ""
        msg = _clean_text(ev.summary)
        timeline_lines.append(f"- `{ev.timestamp}` **{ev.event_type}** (`{ev.component}`): {msg}{ev_ref}")
    if not timeline_lines:
        timeline_lines.append("- No timeline events recorded yet.")

    evidence_lines: list[str] = []
    for item in incident.evidence_ledger[:20]:
        flag = " *(QUARANTINED INJECTION)*" if item.prompt_injection_detected else ""
        title = _clean_text(item.title)
        evidence_lines.append(
            f"- `{item.evidence_id}` (`{item.source_type}` · `{item.component}`): {title}{flag}"
        )
    if not evidence_lines:
        evidence_lines.append("- No evidence items collected.")

    action_items: list[str] = []
    if rem:
        for step in rem.validation_steps:
            action_items.append(f"- [ ] Validation: {_clean_text(step)}")
        for rb in rem.rollback_considerations:
            action_items.append(f"- [ ] Rollback prep: {_clean_text(rb)}")
    if rca and rca.missing_evidence:
        for miss in rca.missing_evidence:
            action_items.append(f"- [ ] Close telemetry gap: {_clean_text(miss)}")
    if not action_items:
        action_items.append("- [ ] Review incident findings at operational retrospective.")

    one_liner = rca.summary_one_liner if rca else incident.title
    symptom = rca.symptom_description if rca else "Pending diagnostic synthesis."
    root_desc = rca.root_cause_description if rca else "Root cause synthesis not yet completed."
    root_comp = rca.root_cause_component if rca else incident.first_affected_component
    conf_pct = f"{int(rca.confidence * 100)}%" if rca else "N/A"
    uncertainty = rca.uncertainty_level if rca else "PENDING"
    blast = ", ".join(rca.blast_radius_components) if (rca and rca.blast_radius_components) else incident.first_affected_component

    rem_section = [
        f"- **Fix Type:** `{rem.fix_type if rem else 'N/A'}`",
        f"- **Applied to Production:** `{bool(rem.applied) if rem else False}` *(Always False until human change window)*",
        f"- **Target System / File:** `{rem.target_repository_or_system if rem else 'N/A'}` -> `{rem.target_file_or_resource if rem else 'N/A'}`",
        f"- **Proposed Change:** {_clean_text(rem.minimal_change_description) if rem else 'No remediation drafted.'}",
    ]
    if rem and rem.proposed_diff:
        clean_diff = _clean_text(rem.proposed_diff)
        rem_section.append(f"\n```diff\n{clean_diff}\n```")

    md_parts = [
        f"# Incident Report — {incident.incident_id}: {_clean_text(incident.title)}",
        "",
        "## 1. Executive Summary",
        f"- **Incident ID:** `{incident.incident_id}`",
        f"- **Severity:** `{incident.severity.value}` | **Status:** `{incident.status.value}`",
        f"- **Failure Class:** {incident.failure_class_name} (`{incident.failure_class_id}`)",
        f"- **First Affected Component:** `{incident.first_affected_component}`",
        f"- **Root Cause Component:** `{root_comp}` | **Confidence:** `{conf_pct}` (`{uncertainty}`)",
        f"- **Summary:** {_clean_text(one_liner)}",
    ]
    if raw_note:
        md_parts.extend(["", "## Reviewer / Custom Instructions", raw_note])

    md_parts.extend(
        [
            "",
            "## 2. Symptom vs. Root Cause",
            f"- **Symptom:** {_clean_text(symptom)}",
            f"- **Root Cause:** {_clean_text(root_desc)}",
            f"- **Blast Radius:** {blast}",
            "",
            "## 3. Chronological Timeline",
            *timeline_lines,
            "",
            "## 4. Evidence Citations",
            *evidence_lines,
            "",
            "## 5. Proposed Remediation (NOT APPLIED)",
            *rem_section,
            "",
            "## 6. Follow-Up Action Items",
            *action_items,
            "",
            "## 7. Guardrails & Safety Verification",
            f"- **Read-Only Enforced:** `{guard.read_only_enforced if guard else True}` (blocked writes: `{guard.write_attempts_blocked if guard else 0}`)",
            f"- **Secrets Redacted:** `{guard.secrets_redacted_count if guard else 0}` | **Prompt Injections Quarantined:** `{guard.prompt_injections_detected if guard else 0}`",
            f"- **Human Gate Enforced:** `{guard.human_gate_enforced if guard else True}`",
        ]
    )

    markdown = "\n".join(md_parts)
    payload = _clean_data(
        {
            "incident_id": incident.incident_id,
            "title": incident.title,
            "severity": incident.severity.value,
            "status": incident.status.value,
            "failure_class_id": incident.failure_class_id,
            "failure_class_name": incident.failure_class_name,
            "root_cause_component": root_comp,
            "confidence": rca.confidence if rca else 0.0,
            "uncertainty_level": uncertainty,
            "blast_radius": rca.blast_radius_components if rca else [],
            "timeline_count": len(incident.timeline),
            "evidence_count": len(incident.evidence_ledger),
            "remediation_applied": False,
            "custom_instructions": raw_note,
            "action_items": action_items,
        }
    )

    return persistence.upsert_artifact(
        scope_id=incident.incident_id,
        category="incident_report",
        title=f"Incident Report: {incident.incident_id}",
        content_json=payload,
        content_markdown=markdown,
        source="action",
    )


def create_remediation_ticket(
    incident: IncidentRecord,
    persistence: ArtifactPersistence,
    system: Literal["jira", "servicenow", "linear", "github_issue"] = "jira",
    project_key: str = "OPS",
) -> RemediationTicketRecord:
    """
    Create a staged remediation ticket draft linked to grounded evidence IDs.

    Safety guarantee: `applied_to_production` is strictly False; engineering must
    apply approved diffs manually or through separate gated CI pipelines.
    """
    now = utc_now_iso()
    rca = incident.rca
    rem = incident.remediation
    priority = _SEVERITY_TO_PRIORITY.get(incident.severity.value, "P2")

    cited_ids: list[str] = []
    if rem and rem.evidence_ids:
        cited_ids.extend(rem.evidence_ids)
    elif rca and rca.claim_checks:
        for chk in rca.claim_checks:
            cited_ids.extend(chk.cited_evidence_ids)
    else:
        cited_ids.extend(e.evidence_id for e in incident.evidence_ledger[:4])
    cited_ids = list(dict.fromkeys(cited_ids))

    fix_type = rem.fix_type if rem else "manual_review"
    target_sys = rem.target_repository_or_system if rem else incident.first_affected_component
    target_file = rem.target_file_or_resource if rem else "unassigned"
    change_desc = _clean_text(rem.minimal_change_description) if rem else "Complete investigation before applying changes."
    summary_title = _clean_text(f"[{incident.incident_id}] {rem.title if rem else incident.title}")[:180]

    desc_lines = [
        f"### Remediation Draft for `{incident.incident_id}` ({incident.severity.value} · {priority})",
        f"- **System / Project:** `{system.upper()}` / `{project_key}`",
        "- **Production Status:** **NOT APPLIED** (staged draft awaiting human execution)",
        f"- **Failure Class:** {incident.failure_class_name}",
        f"- **Root Cause Component:** `{rca.root_cause_component if rca else incident.first_affected_component}`",
        f"- **Target System / Resource:** `{target_sys}` -> `{target_file}`",
        f"- **Minimal Change Summary:** {change_desc}",
        f"- **Cited Evidence IDs:** {', '.join(cited_ids) if cited_ids else 'None'}",
    ]
    if rem and rem.proposed_diff:
        clean_diff = _clean_text(rem.proposed_diff)
        desc_lines.extend(["", "#### Proposed Patch (NOT APPLIED)", f"```diff\n{clean_diff}\n```"])
    if rem and rem.validation_steps:
        desc_lines.append("")
        desc_lines.append("#### Validation Checklist")
        for step in rem.validation_steps:
            desc_lines.append(f"- [ ] {_clean_text(step)}")
    if rem and rem.rollback_considerations:
        desc_lines.append("")
        desc_lines.append("#### Rollback Plan")
        for rb in rem.rollback_considerations:
            desc_lines.append(f"- {_clean_text(rb)}")

    description_md = "\n".join(desc_lines)
    ticket_id = f"TKT-{uuid.uuid4().hex[:8].upper()}"
    ticket_status: Literal["DRAFTED_PENDING_APPROVAL", "READY_FOR_HANDOFF", "CLOSED"] = (
        "READY_FOR_HANDOFF" if incident.status.value == "APPROVED" else "DRAFTED_PENDING_APPROVAL"
    )
    labels = [
        "nidhan-rca",
        incident.severity.value.lower(),
        incident.failure_class_id,
        fix_type,
        "non-applied-draft",
    ]

    artifact = persistence.upsert_artifact(
        scope_id=incident.incident_id,
        category="remediation_ticket",
        title=f"Remediation Ticket ({system.upper()}): {incident.incident_id}",
        content_json={
            "ticket_id": ticket_id,
            "system": system,
            "project_key": project_key,
            "priority": priority,
            "status": ticket_status,
            "applied_to_production": False,
            "cited_evidence_ids": cited_ids,
            "labels": labels,
        },
        content_markdown=description_md,
        source="action",
    )

    ticket = RemediationTicketRecord(
        ticket_id=ticket_id,
        incident_id=incident.incident_id,
        system=system,
        project_key=project_key,
        priority=priority,
        status=ticket_status,
        summary=summary_title,
        description_markdown=description_md,
        fix_type=fix_type,
        applied_to_production=False,
        cited_evidence_ids=cited_ids,
        labels=labels,
        created_at=now,
        updated_at=now,
        artifact_id=artifact.artifact_id,
    )
    persistence.save_ticket(ticket)
    return ticket


def notify_teams(
    incident: IncidentRecord,
    persistence: ArtifactPersistence,
    platform: Literal["slack", "teams", "pagerduty", "webhook"] = "slack",
    channel: str = "#incident-response",
    custom_note: Optional[str] = None,
) -> TeamNotificationRecord:
    """
    Create a redacted, structured team notification staged in the persistence outbox.
    """
    now = utc_now_iso()
    rca = incident.rca
    rem = incident.remediation

    clean_title = _clean_text(incident.title)
    headline = f"[{incident.severity.value}] {incident.incident_id}: {clean_title}"
    root_comp = rca.root_cause_component if rca else incident.first_affected_component
    summary_text = _clean_text(rca.summary_one_liner if rca else incident.title)
    prop_text = _clean_text(rem.minimal_change_description if rem else "Awaiting RCA completion")
    note_text = _clean_text(custom_note)

    msg_lines = [
        f"*{headline}*",
        f"Status: `{incident.status.value}` | Root Cause: `{root_comp}` | Confidence: `{int(rca.confidence * 100) if rca else 0}%`",
        f"Summary: {summary_text}",
        f"Proposed Fix (NOT APPLIED): {prop_text}",
    ]
    if note_text:
        msg_lines.append(f"Responder Note: {note_text}")
    message_text = "\n".join(msg_lines)

    blocks = _clean_data(
        [
            {"type": "header", "text": {"type": "plain_text", "text": headline[:140]}},
            {
                "type": "section",
                "fields": [
                    {"type": "mrkdwn", "text": f"*Severity:*\n{incident.severity.value}"},
                    {"type": "mrkdwn", "text": f"*Root Component:*\n`{root_comp}`"},
                    {"type": "mrkdwn", "text": f"*Status:*\n`{incident.status.value}`"},
                    {"type": "mrkdwn", "text": f"*Applied to Prod:*\n`False` (Human Gate)"},
                ],
            },
            {"type": "section", "text": {"type": "mrkdwn", "text": f"*Diagnosis:* {summary_text}\n*Next Action:* {prop_text}"}},
        ]
    )

    notification_id = f"NTF-{uuid.uuid4().hex[:8].upper()}"
    artifact = persistence.upsert_artifact(
        scope_id=incident.incident_id,
        category="team_notification",
        title=f"Team Notification ({platform.upper()} · {channel}): {incident.incident_id}",
        content_json={
            "notification_id": notification_id,
            "platform": platform,
            "channel": channel,
            "severity": incident.severity.value,
            "delivery_mode": "STAGED_OUTBOX",
            "redacted_verified": True,
            "blocks": blocks,
        },
        content_markdown=message_text,
        source="action",
    )

    record = TeamNotificationRecord(
        notification_id=notification_id,
        incident_id=incident.incident_id,
        platform=platform,
        channel=channel,
        severity=incident.severity.value,
        headline=headline,
        message_text=message_text,
        blocks=blocks if isinstance(blocks, list) else [],
        delivery_mode="STAGED_OUTBOX",
        redacted_verified=True,
        created_at=now,
        artifact_id=artifact.artifact_id,
    )
    persistence.save_notification(record)
    return record
