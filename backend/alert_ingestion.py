from __future__ import annotations

import hashlib
import json
import uuid
from typing import Any, Literal

from backend.guardrails import redact_structure
from backend.models import CloudAlertEvent, EvidenceItem, TimelineEvent, utc_now_iso
from backend.persistence import ArtifactPersistence


def normalize_source_name(source: str) -> Literal["cloudwatch", "azure_monitor", "gcp_monitoring"]:
    s = source.strip().lower().replace("-", "_")
    if s in {"cloudwatch", "aws", "aws_cloudwatch"}:
        return "cloudwatch"
    if s in {"azure", "azure_monitor", "azuremonitor"}:
        return "azure_monitor"
    if s in {"gcp", "gcp_monitoring", "google_cloud", "stackdriver"}:
        return "gcp_monitoring"
    raise ValueError(f"Unsupported cloud alert source '{source}'. Expected cloudwatch, azure_monitor, or gcp_monitoring.")


def normalize_cloud_alert(source_raw: str, raw_payload: dict[str, Any]) -> tuple[CloudAlertEvent, dict[str, Any]]:
    """
    Normalize CloudWatch, Azure Monitor, and GCP Cloud Monitoring webhook payloads
    into a unified sanitized CloudAlertEvent + raw telemetry context (Aurora ingest pattern).
    """
    source = normalize_source_name(source_raw)
    clean_payload, _, _ = redact_structure(raw_payload, enabled=True)
    received_at = utc_now_iso()

    if source == "cloudwatch":
        return _parse_cloudwatch(clean_payload, received_at), clean_payload
    if source == "azure_monitor":
        return _parse_azure_monitor(clean_payload, received_at), clean_payload
    return _parse_gcp_monitoring(clean_payload, received_at), clean_payload


def _map_severity_cw(alarm_name: str, state: str, raw_sev: str = "") -> str:
    low = f"{alarm_name} {raw_sev}".lower()
    if any(k in low for k in ["sev1", "critical", "p1", "fatal", "outage"]):
        return "SEV1"
    if state == "ALARM":
        return "SEV2" if "low" not in low else "SEV3"
    return "SEV4"


def _parse_cloudwatch(payload: dict[str, Any], received_at: str) -> CloudAlertEvent:
    # Support AWS SNS wrapper around CloudWatch Alarm JSON, EventBridge, or direct Alarm JSON
    sns_id = str(payload.get("MessageId") or "")
    inner = payload
    if isinstance(payload.get("Message"), str):
        try:
            inner = json.loads(payload["Message"])
        except Exception:
            inner = {"NewStateReason": payload["Message"], "AlarmName": payload.get("Subject") or "CloudWatch Alert"}
    elif isinstance(payload.get("detail"), dict):
        # EventBridge CloudWatch Alarm State Change
        d = payload["detail"]
        st = d.get("state") or {}
        inner = {
            "AlarmName": d.get("alarmName") or "CloudWatch Alarm",
            "AlarmArn": (payload.get("resources") or [""])[0],
            "NewStateValue": st.get("value") or "ALARM",
            "NewStateReason": st.get("reason") or "",
            "StateChangeTime": st.get("timestamp") or payload.get("time") or received_at,
            "AWSAccountId": payload.get("account") or "",
            "Region": payload.get("region") or "",
            "Trigger": (d.get("configuration") or {}).get("metrics", [{}])[0] if isinstance(d.get("configuration"), dict) else {},
        }

    alarm_name = str(inner.get("AlarmName") or payload.get("AlarmName") or "CloudWatch Alarm")
    alarm_arn = str(inner.get("AlarmArn") or alarm_name)
    state_val = str(inner.get("NewStateValue") or inner.get("state") or "ALARM").upper()
    reason = str(inner.get("NewStateReason") or inner.get("reason") or "CloudWatch alarm threshold crossed.")
    account_id = str(inner.get("AWSAccountId") or payload.get("account") or "000000000000")
    region = str(inner.get("Region") or payload.get("region") or "us-east-1")
    occurred = str(inner.get("StateChangeTime") or payload.get("Timestamp") or received_at)

    trigger = inner.get("Trigger") or {}
    dims = trigger.get("Dimensions") or []
    service = "aws_cloudwatch"
    resource_id = alarm_name
    if isinstance(dims, list) and dims and isinstance(dims[0], dict):
        val = dims[0].get("value") or dims[0].get("Value")
        name = dims[0].get("name") or dims[0].get("Name")
        if val:
            service = str(val)
            resource_id = str(val)
        elif name:
            service = str(name)
    elif trigger.get("Namespace"):
        service = str(trigger["Namespace"])

    norm_state: Literal["open", "closed", "info"] = (
        "open" if state_val == "ALARM" else ("closed" if state_val == "OK" else "info")
    )
    dedupe_src = sns_id or f"{alarm_arn}:{state_val}:{occurred}:{reason[:60]}"
    dedupe_key = f"cw-{hashlib.sha256(dedupe_src.encode('utf-8')).hexdigest()[:16]}"

    return CloudAlertEvent(
        event_id=f"CLD-{uuid.uuid4().hex[:8].upper()}",
        source="cloudwatch",
        external_id=alarm_arn,
        dedupe_key=dedupe_key,
        state=norm_state,
        title=f"[AWS CloudWatch] {alarm_name} ({state_val})",
        service=service,
        severity=_map_severity_cw(alarm_name, state_val),
        cloud_provider="aws",
        account_or_project=account_id,
        region=region,
        resource_id=resource_id,
        occurred_at=occurred,
        received_at=received_at,
        metadata={
            "alarm_name": alarm_name,
            "reason": reason,
            "namespace": trigger.get("Namespace", ""),
            "metric_name": trigger.get("MetricName", ""),
            "sla_breach": norm_state == "open",
        },
    )


def _parse_azure_monitor(payload: dict[str, Any], received_at: str) -> CloudAlertEvent:
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    essentials = data.get("essentials") if isinstance(data.get("essentials"), dict) else data
    context = data.get("alertContext") if isinstance(data.get("alertContext"), dict) else {}

    alert_id = str(essentials.get("alertId") or essentials.get("originAlertId") or payload.get("id") or f"az-{uuid.uuid4().hex[:8]}")
    rule_name = str(essentials.get("alertRule") or essentials.get("name") or "Azure Monitor Alert")
    condition = str(essentials.get("monitorCondition") or payload.get("status") or "Fired").lower()
    raw_sev = str(essentials.get("severity") or "Sev2").upper()
    sev_map = {"SEV0": "SEV1", "SEV1": "SEV1", "SEV2": "SEV2", "SEV3": "SEV3", "SEV4": "SEV4"}
    severity = sev_map.get(raw_sev, "SEV2")

    targets = essentials.get("alertTargetIDs") or []
    first_target = str(targets[0]) if isinstance(targets, list) and targets else str(essentials.get("targetResource") or "")
    service = first_target.rsplit("/", 1)[-1] if first_target else str(essentials.get("monitoringService") or "azure_monitor")
    subscription = ""
    if "/subscriptions/" in first_target:
        subscription = first_target.split("/subscriptions/", 1)[1].split("/", 1)[0]

    occurred = str(
        essentials.get("resolvedDateTime")
        or essentials.get("firedDateTime")
        or payload.get("timestamp")
        or received_at
    )
    description = str(essentials.get("description") or context.get("conditionType") or f"Azure Monitor rule '{rule_name}' condition={condition}")
    norm_state: Literal["open", "closed", "info"] = (
        "closed" if condition in {"resolved", "ok", "closed"} else "open"
    )
    dedupe_key = f"az-{hashlib.sha256(f'{alert_id}:{norm_state}:{occurred}'.encode('utf-8')).hexdigest()[:16]}"

    return CloudAlertEvent(
        event_id=f"CLD-{uuid.uuid4().hex[:8].upper()}",
        source="azure_monitor",
        external_id=str(essentials.get("originAlertId") or essentials.get("alertRule") or alert_id),
        dedupe_key=dedupe_key,
        state=norm_state,
        title=f"[Azure Monitor] {rule_name} ({condition.title()})",
        service=service or "azure_resource",
        severity=severity if norm_state == "open" else "SEV4",
        cloud_provider="azure",
        account_or_project=subscription or "azure-subscription",
        region=str(essentials.get("location") or context.get("region") or "eastus"),
        resource_id=first_target or service,
        occurred_at=occurred,
        received_at=received_at,
        metadata={
            "rule_name": rule_name,
            "description": description,
            "monitoring_service": essentials.get("monitoringService", "Platform"),
            "alert_context": context,
            "sla_breach": norm_state == "open" and severity in {"SEV1", "SEV2"},
        },
    )


def _parse_gcp_monitoring(payload: dict[str, Any], received_at: str) -> CloudAlertEvent:
    inc = payload.get("incident") if isinstance(payload.get("incident"), dict) else payload
    ext_id = str(inc.get("incident_id") or inc.get("name") or f"gcp-{uuid.uuid4().hex[:8]}")
    state_raw = str(inc.get("state") or "open").lower()
    norm_state: Literal["open", "closed", "info"] = "closed" if state_raw in {"closed", "resolved", "ok"} else "open"

    policy = str(inc.get("policy_name") or inc.get("condition_name") or "GCP Monitoring Incident")
    summary = str(inc.get("summary") or f"GCP Cloud Monitoring incident {policy} is {state_raw}.")
    resource = inc.get("resource") if isinstance(inc.get("resource"), dict) else {}
    labels = resource.get("labels") if isinstance(resource.get("labels"), dict) else {}
    service = str(
        inc.get("resource_display_name")
        or labels.get("cluster_name")
        or labels.get("database_id")
        or labels.get("dataset_id")
        or inc.get("resource_name")
        or resource.get("type")
        or "gcp_service"
    )
    project = str(labels.get("project_id") or inc.get("scoping_project_id") or "prod-data")
    region = str(labels.get("location") or labels.get("region") or "us-central1")
    sev_raw = str(inc.get("severity") or "ERROR").upper()
    severity = "SEV1" if sev_raw in {"CRITICAL", "SEV1"} else ("SEV2" if sev_raw in {"ERROR", "HIGH", "SEV2"} else "SEV3")

    occurred = str(
        inc.get("ended_at")
        or inc.get("started_at")
        or payload.get("occurred_at")
        or received_at
    )
    if str(occurred).isdigit():
        occurred = utc_now_iso()

    dedupe_key = f"gcp-{hashlib.sha256(f'{ext_id}:{norm_state}:{occurred}'.encode('utf-8')).hexdigest()[:16]}"
    return CloudAlertEvent(
        event_id=f"CLD-{uuid.uuid4().hex[:8].upper()}",
        source="gcp_monitoring",
        external_id=ext_id,
        dedupe_key=dedupe_key,
        state=norm_state,
        title=f"[GCP Monitoring] {policy} ({state_raw.upper()})",
        service=service,
        severity=severity if norm_state == "open" else "SEV4",
        cloud_provider="gcp",
        account_or_project=project,
        region=region,
        resource_id=str(inc.get("resource_name") or service),
        occurred_at=str(occurred),
        received_at=received_at,
        metadata={
            "policy_name": policy,
            "condition_name": inc.get("condition_name", ""),
            "summary": summary,
            "resource_type": resource.get("type", ""),
            "resource_labels": labels,
            "sla_breach": norm_state == "open" and severity in {"SEV1", "SEV2"},
        },
    )


def build_bundle_from_cloud_alert(ev: CloudAlertEvent, raw_payload: dict[str, Any]) -> dict[str, Any]:
    """Convert normalized cloud alert + optional payload hints into a Nidhan incident bundle."""
    detail = str(
        ev.metadata.get("reason")
        or ev.metadata.get("description")
        or ev.metadata.get("summary")
        or ev.title
    )
    sev_label = "CRITICAL" if ev.severity == "SEV1" else ("HIGH" if ev.severity == "SEV2" else "MEDIUM")
    bundle: dict[str, Any] = {
        "title": ev.title,
        "description": f"{detail} (provider={ev.cloud_provider.upper()}, region={ev.region}, resource={ev.resource_id})",
        "external_alert_id": ev.external_id,
        "cloud_source": ev.source,
        "alerts": [
            {
                "alert_id": ev.event_id,
                "external_id": ev.external_id,
                "timestamp": ev.occurred_at,
                "component": ev.service,
                "severity": sev_label,
                "message": detail,
                "sla_breach": bool(ev.metadata.get("sla_breach", True)),
                "cloud_provider": ev.cloud_provider,
                "region": ev.region,
            }
        ],
        "logs": [
            {
                "timestamp": ev.occurred_at,
                "component": ev.service,
                "level": "ERROR" if ev.state == "open" else "INFO",
                "message": f"[{ev.source.upper()}] resource={ev.resource_id} ({ev.account_or_project}/{ev.region}): {detail}",
            }
        ],
        "cloud_events": [
            {
                "timestamp": ev.occurred_at,
                "service": ev.service,
                "resource": ev.resource_id or ev.service,
                "provider": ev.cloud_provider.upper(),
                "status": "DEGRADED" if ev.state == "open" else "HEALTHY",
                "detail": detail,
            }
        ],
        "metadata": {
            "cloud_provider": ev.cloud_provider,
            "region": ev.region,
            "account_or_project": ev.account_or_project,
            "dependencies": raw_payload.get("dependencies") or [],
        },
    }
    if isinstance(raw_payload.get("kubernetes"), dict):
        bundle["kubernetes"] = raw_payload["kubernetes"]
    if isinstance(raw_payload.get("metrics"), list):
        bundle["metrics"] = raw_payload["metrics"]
    if isinstance(raw_payload.get("configs"), list):
        bundle["configs"] = raw_payload["configs"]
    if isinstance(raw_payload.get("changes"), list):
        bundle["changes"] = raw_payload["changes"]
    return bundle


def process_cloud_alert_delivery(
    *,
    source: str,
    payload: dict[str, Any],
    persistence: ArtifactPersistence,
    open_incidents: dict[str, Any],
    create_incident_fn: Any,
    save_incident_fn: Any,
) -> dict[str, Any]:
    """
    Unified CloudWatch / Azure Monitor / GCP alert ingestion pipeline:
      1. Redact & normalize payload
      2. Deduplicate repeated webhook delivery
      3. Out-of-order closed check
      4. Correlate to open incident, open new investigation, or record recovery
    """
    event, clean_payload = normalize_cloud_alert(source, payload)

    existing = persistence.find_webhook_event(event.source, event.dedupe_key)
    if existing:
        existing_copy = existing.model_copy(update={"outcome": "duplicate"})
        return {"event": existing_copy.model_dump(), "incident": None, "status": "duplicate"}

    # Handle closing webhook ("OK" / "Resolved" / "closed")
    if event.state == "closed":
        matched_id = persistence.find_incident_id_for_external_alert(event.source, event.external_id)
        if not matched_id:
            # Also match active incident on same component that is still investigating/pending
            for inc_id, inc in open_incidents.items():
                if inc.first_affected_component == event.service and inc.status.value in {"QUEUED", "INVESTIGATING", "PENDING_APPROVAL"}:
                    matched_id = inc_id
                    break
        if matched_id and matched_id in open_incidents:
            inc = open_incidents[matched_id]
            inc.timeline.append(
                TimelineEvent(
                    timestamp=event.occurred_at,
                    event_type="ALERT",
                    component=event.service,
                    summary=f"Recovery signal received from {event.source}: {event.title}",
                    source_ref=f"alerts/{event.source}/{event.external_id}",
                    severity="INFO",
                )
            )
            inc.evidence_ledger.append(
                EvidenceItem(
                    evidence_id=f"EV-REC-{len(inc.evidence_ledger) + 1:02d}",
                    source_type="cloud_status",
                    source_ref=f"alerts/{event.source}/{event.external_id}",
                    timestamp=event.occurred_at,
                    title=event.title,
                    content=f"Platform closed/recovered alert {event.external_id} on {event.service}.",
                    component=event.service,
                    relevance_score=0.75,
                )
            )
            inc.updated_at = utc_now_iso()
            save_incident_fn(inc)
            event.outcome = "resolved"
            event.incident_id = matched_id
            persistence.store_webhook_event(event, clean_payload)
            return {"event": event.model_dump(), "incident": inc.model_dump(), "status": "resolved"}

        event.outcome = "nothing_to_resolve"
        persistence.store_webhook_event(event, clean_payload)
        return {"event": event.model_dump(), "incident": None, "status": "nothing_to_resolve"}

    if event.state == "info":
        event.outcome = "stored"
        persistence.store_webhook_event(event, clean_payload)
        return {"event": event.model_dump(), "incident": None, "status": "stored"}

    # state == "open"
    if persistence.has_closing_webhook_after(event.source, event.external_id, event.occurred_at):
        event.outcome = "already_closed"
        persistence.store_webhook_event(event, clean_payload)
        return {"event": event.model_dump(), "incident": None, "status": "already_closed"}

    # Correlate into existing active incident if same external_id or component is already open
    matched_open_id = persistence.find_incident_id_for_external_alert(event.source, event.external_id)
    if not matched_open_id:
        for inc_id, inc in open_incidents.items():
            if (
                inc.first_affected_component == event.service
                and inc.status.value in {"QUEUED", "DETECTING", "INVESTIGATING", "PENDING_APPROVAL"}
                and not inc.is_false_alarm
            ):
                matched_open_id = inc_id
                break

    if matched_open_id and matched_open_id in open_incidents:
        inc = open_incidents[matched_open_id]
        inc.correlated_alerts.append(
            {
                "alert_id": event.event_id,
                "external_id": event.external_id,
                "timestamp": event.occurred_at,
                "component": event.service,
                "severity": event.severity,
                "message": event.title,
                "cloud_provider": event.cloud_provider,
            }
        )
        inc.updated_at = utc_now_iso()
        save_incident_fn(inc)
        event.outcome = "correlated"
        event.incident_id = matched_open_id
        persistence.store_webhook_event(event, clean_payload)
        return {"event": event.model_dump(), "incident": inc.model_dump(), "status": "correlated"}

    # Open new incident and trigger 8-agent investigation synchronously (or async via caller)
    bundle = build_bundle_from_cloud_alert(event, clean_payload)
    inc = create_incident_fn(bundle, f"{event.source.upper()}-{event.event_id}")
    event.outcome = "opened"
    event.incident_id = inc.incident_id
    persistence.store_webhook_event(event, clean_payload)
    return {"event": event.model_dump(), "incident": inc.model_dump(), "status": "opened"}
