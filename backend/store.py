from __future__ import annotations

import asyncio
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable

from backend.bundles.samples import GROUND_TRUTH_CATALOG, SAMPLE_BUNDLES
from backend.evaluator import evaluate_against_ground_truth
from backend.models import (
    AgentEvent,
    ApprovalDecisionRecord,
    ApprovalDecisionType,
    AuditEntry,
    ConnectorConfig,
    EvaluationResult,
    IncidentRecord,
    IncidentStatus,
    PastDecision,
    PlatformConfig,
    Severity,
    utc_now_iso,
)
from backend.orchestrator.engine import AgentOrchestrator
from backend.playbooks.registry import PlaybookRegistry


INITIAL_CONNECTORS: list[ConnectorConfig] = [
    ConnectorConfig(
        connector_id="conn-github",
        name="GitHub Enterprise (Read-Only)",
        category="github",
        status="DISCONNECTED",
        scopes=["contents:read", "pull_requests:read", "commits:read", "metadata:read"],
        endpoint="https://api.github.com",
        credential_hint="Not configured (GITHUB_TOKEN unset)",
        last_tested_at=None,
        last_probe_result="Not connected — set GITHUB_TOKEN to inspect live repositories.",
        sample_resources=[],
    ),
    ConnectorConfig(
        connector_id="conn-logs-metrics",
        name="Cloud Logging & Prometheus Telemetry",
        category="logs_metrics",
        status="DISCONNECTED",
        scopes=["logging.entries:list", "monitoring.timeSeries:read", "alertmanager.alerts:read"],
        endpoint="Not configured (PROMETHEUS_URL unset)",
        credential_hint="Not configured (PROMETHEUS_URL unset)",
        last_tested_at=None,
        last_probe_result="Not connected — set PROMETHEUS_URL or GOOGLE_APPLICATION_CREDENTIALS.",
        sample_resources=[],
    ),
    ConnectorConfig(
        connector_id="conn-data-platform",
        name="Data Platform Lineage & Catalog (Airflow / dbt / BigQuery)",
        category="data_platform",
        status="DISCONNECTED",
        scopes=["bigquery.metadata:get", "bigquery.tables:list", "airflow.dags:read", "dbt.manifest:read"],
        endpoint="Not configured (DATA_CATALOG_DSN unset)",
        credential_hint="Not configured (DATA_CATALOG_DSN unset)",
        last_tested_at=None,
        last_probe_result="Not connected — set DATA_CATALOG_DSN, BIGQUERY_PROJECT, or AIRFLOW_BASE_URL.",
        sample_resources=[],
    ),
    ConnectorConfig(
        connector_id="conn-gcp-iam",
        name="GCP Services, Cloud SQL & IAM Audit",
        category="cloud_gcp",
        status="DISCONNECTED",
        scopes=["cloudsql.instances:get", "serviceusage.quotas:get", "iam.auditLogs:read"],
        endpoint="https://cloudresourcemanager.googleapis.com/v1",
        credential_hint="Not configured (GOOGLE_APPLICATION_CREDENTIALS unset)",
        last_tested_at=None,
        last_probe_result="Not connected — set GOOGLE_APPLICATION_CREDENTIALS or GCP_PROJECT_ID.",
        sample_resources=[],
    ),
]


SEED_HISTORICAL_INCIDENTS: list[dict[str, Any]] = [
    {
        "incident_id": "INC-2026-089",
        "title": "Revenue Fact Table Delayed After Upstream Avro Decimal Precision Change",
        "failure_class_id": "schema_contract_changes",
        "failure_class_name": "Schema or Data-Contract Changes",
        "severity": "SEV1",
        "first_affected_component": "orders_cdc_ingest",
        "root_cause_summary": "Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.",
        "remediation_summary": "Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).",
        "outcome": "APPROVED",
        "confidence": 0.91,
        "created_at": "2026-12-18T11:20:00Z",
        "approved_by": "r.sharma@nirnay.ops",
    },
    {
        "incident_id": "INC-2026-094",
        "title": "BigQuery Slot Contention During Backfill Window",
        "failure_class_id": "gcp_service_degradation",
        "failure_class_name": "GCP Service Degradation or Misconfiguration",
        "severity": "SEV2",
        "first_affected_component": "nightly_backfill_dag",
        "root_cause_summary": "Unthrottled historical backfill exhausted shared BI BigQuery reservation slots.",
        "remediation_summary": "Moved backfill DAG to isolated batch reservation slot pool.",
        "outcome": "APPROVED",
        "confidence": 0.87,
        "created_at": "2026-12-20T02:40:00Z",
        "approved_by": "k.patel@nirnay.ops",
    },
    {
        "incident_id": "INC-2026-097",
        "title": "Partner Webhook Ingest Throttled (HTTP 429) After Polling Interval Reduction",
        "failure_class_id": "api_rate_limits_dependencies",
        "failure_class_name": "API Failures, Rate Limits, Dependency Issues",
        "severity": "SEV2",
        "first_affected_component": "partner_webhook_poller",
        "root_cause_summary": "Polling cadence lowered from 60s to 5s exceeded partner quota of 120 req/min.",
        "remediation_summary": "Restored 60s poll interval and added exponential jitter backoff.",
        "outcome": "APPROVED",
        "confidence": 0.89,
        "created_at": "2026-12-21T16:05:00Z",
        "approved_by": "a.menon@nirnay.ops",
    },
]


class PlatformStore:
    def __init__(self, data_dir: Path, *, seed_demo_incidents: bool = True) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        from backend.connectors_cloud import build_default_connectors, probe_connector_status
        from backend.discovery import EvidenceDiscovery
        from backend.hooks import HookEngine
        from backend.persistence import ArtifactPersistence
        from backend.repositories.memory_service import build_investigation_memory

        self.registry = PlaybookRegistry(persist_path=self.data_dir / "playbooks.json")
        self.persistence = ArtifactPersistence(self.data_dir)
        self.memory = build_investigation_memory(self.data_dir)
        self.discovery = EvidenceDiscovery(self.memory)
        self.hook_engine = HookEngine(self.persistence)

        saved_cfg = self.persistence.load_config()
        self.config = saved_cfg if saved_cfg is not None else PlatformConfig()

        default_conns = build_default_connectors()
        conn_map = {c.connector_id: c for c in default_conns}
        for c in INITIAL_CONNECTORS:
            conn_map.setdefault(c.connector_id, probe_connector_status(c))
        for saved_c in self.persistence.load_connectors().values():
            conn_map[saved_c.connector_id] = probe_connector_status(saved_c)
        self.connectors: dict[str, ConnectorConfig] = conn_map

        self.incidents: dict[str, IncidentRecord] = {}
        self.bundles_by_incident: dict[str, dict[str, Any]] = {}
        self.prior_incidents: list[dict[str, Any]] = list(SEED_HISTORICAL_INCIDENTS)
        self.audit_log: list[AuditEntry] = self.persistence.load_audit()
        self.evaluations: list[EvaluationResult] = self.persistence.load_evaluations()
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]]] = {}

        loaded_inc, loaded_bundles = self.persistence.load_all_incidents()
        if loaded_inc:
            self.incidents = loaded_inc
            self.bundles_by_incident = loaded_bundles
        elif seed_demo_incidents:
            self._bootstrap_initial_incidents()
            for iid, inc in self.incidents.items():
                self.persistence.save_incident_state(inc, self.bundles_by_incident.get(iid, {}))
            for entry in self.audit_log:
                self.persistence.append_audit(entry)
            for ev in self.evaluations:
                self.persistence.save_evaluation(ev)

    def sync_from_disk(self, min_interval_s: float = 0.5) -> int:
        """
        Pull incidents written to the shared SQLite file by another process (e.g. the `nirnay` CLI) or updated
        there since this process last saw them. Incidents running in this process are never overwritten: their
        in-memory `updated_at` is at least as new as the stored one. Returns the number of incidents refreshed.
        """
        now = time.monotonic()
        with self._lock:
            if now - getattr(self, "_last_sync", 0.0) < min_interval_s:
                return 0
            self._last_sync = now
            known = {iid: (inc.updated_at or "") for iid, inc in self.incidents.items()}
        try:
            stamps = self.persistence.incident_stamps()
            stale = [iid for iid, ts in stamps.items() if iid not in known or ts > known[iid]]
            fresh, bundles = self.persistence.load_incidents_by_ids(stale) if stale else ({}, {})
        except Exception:
            return 0
        settled = {"PENDING_APPROVAL", "APPROVED", "REJECTED", "NEEDS_MORE_INFO", "FALSE_ALARM", "FAILED"}
        with self._lock:
            # Deleted from the shared store (cleanup, another instance): drop it here too. Runs still in progress in
            # this process are kept, since they may not have been written yet.
            gone = [] if not stamps else [  # an empty answer is more likely a glitch than a wiped store: keep everything
                iid for iid, inc in self.incidents.items()
                if iid not in stamps and getattr(inc.status, "value", str(inc.status)) in settled
            ]
            for iid in gone:
                self.incidents.pop(iid, None)
                self.bundles_by_incident.pop(iid, None)
        if not stale:
            return len(gone)
        with self._lock:
            for iid, inc in fresh.items():
                cur = self.incidents.get(iid)
                if cur is None or (cur.updated_at or "") < (inc.updated_at or ""):
                    self.incidents[iid] = inc
                    self.bundles_by_incident[iid] = bundles.get(iid, {})
        return len(fresh)

    def _publish_event(self, ev: AgentEvent) -> None:
        payload = ev.model_dump()
        with self._lock:
            subs = list(self._subscribers.get(ev.incident_id, []))
        for loop, q in subs:
            try:
                loop.call_soon_threadsafe(q.put_nowait, payload)
            except Exception:
                pass

    def _append_audit(self, entry: AuditEntry) -> None:
        with self._lock:
            self.audit_log.insert(0, entry)
            if len(self.audit_log) > 2000:
                self.audit_log = self.audit_log[:2000]
        self.persistence.append_audit(entry)
        if getattr(self, "memory", None) is not None:
            try:
                self.memory.save_audit_record(entry, agent="System")
            except Exception:
                pass

    def _make_orchestrator(self, extra_on_event: Callable[[AgentEvent], None] | None = None) -> AgentOrchestrator:
        def _on_event(ev: AgentEvent) -> None:
            self._publish_event(ev)
            if extra_on_event is not None:
                extra_on_event(ev)

        orch = AgentOrchestrator(
            registry=self.registry,
            on_event=_on_event,
            on_audit=self._append_audit,
            persistence=self.persistence,
            hook_engine=self.hook_engine,
            connectors=list(self.connectors.values()),
            memory=getattr(self, "memory", None),
            discovery=getattr(self, "discovery", None),
        )
        orch.decision_lookup = self.similar_decisions  # type: ignore[attr-defined]
        return orch

    def similar_decisions(self, incident: IncidentRecord, rca: Any, limit: int = 4) -> list[PastDecision]:
        """What engineers decided on earlier incidents of the same failure class or root-cause component.
        Context for the reviewer only: it is never treated as evidence about the current incident."""
        cls = (getattr(rca, "failure_class_name", "") or "").strip().lower()
        comp = (getattr(rca, "root_cause_component", "") or "").strip().lower()
        with self._lock:
            others = [i for i in self.incidents.values() if i.incident_id != incident.incident_id and i.decisions]
        out: list[PastDecision] = []
        for other in others:
            orca = other.rca
            if not orca:
                continue
            reasons = []
            if cls and (orca.failure_class_name or "").strip().lower() == cls:
                reasons.append(f"same failure class ({orca.failure_class_name})")
            if comp and (orca.root_cause_component or "").strip().lower() == comp:
                reasons.append(f"same root-cause component ({orca.root_cause_component})")
            if not reasons:
                continue
            last = other.decisions[-1]
            out.append(PastDecision(
                incident_id=other.incident_id, title=other.title, decision=last.decision.value,
                reviewer=last.reviewer, notes=(last.notes or "")[:240], decided_at=last.timestamp, match="; ".join(reasons),
            ))
        out.sort(key=lambda d: d.decided_at, reverse=True)
        return out[:limit]

    def resume_incident(self, incident_id: str) -> IncidentRecord:
        """Resume an investigation cleanly from persisted checkpoint + memory without losing provenance."""
        with self._lock:
            inc = self.incidents.get(incident_id)
            bundle = self.bundles_by_incident.get(incident_id) or {}
        if not inc:
            raise KeyError(f"Incident {incident_id} not found")
        orch = self._make_orchestrator()
        orch.run_incident(
            incident=inc,
            bundle=bundle,
            prior_incidents=self.prior_incidents,
            config=self.config,
            step_delay_s=0.0,
            resume_from_checkpoint=True,
        )
        self.persistence.save_incident_state(inc, bundle)
        return inc

    def subscribe(self, incident_id: str, loop: asyncio.AbstractEventLoop) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        with self._lock:
            self._subscribers.setdefault(incident_id, []).append((loop, q))
        return q

    def unsubscribe(self, incident_id: str, q: asyncio.Queue[dict[str, Any]]) -> None:
        with self._lock:
            subs = self._subscribers.get(incident_id, [])
            self._subscribers[incident_id] = [(lp, qq) for lp, qq in subs if qq is not q]

    def _bootstrap_initial_incidents(self) -> None:
        """Seed active dashboard with 3 realistic investigated incidents + evaluations."""
        orchestrator = self._make_orchestrator()
        for idx, bundle_id in enumerate(["BUNDLE-001", "BUNDLE-004", "BUNDLE-005"], start=1):
            bundle = next(b for b in SAMPLE_BUNDLES if b["bundle_id"] == bundle_id)
            inc_id = f"INC-2027-{idx:03d}"
            inc = IncidentRecord(
                incident_id=inc_id,
                title=bundle["title"],
                created_at=utc_now_iso(),
                updated_at=utc_now_iso(),
                source_bundle_id=bundle_id,
            )
            with self._lock:
                self.incidents[inc_id] = inc
                self.bundles_by_incident[inc_id] = bundle
            orchestrator.run_incident(
                incident=inc,
                bundle=bundle,
                prior_incidents=self.prior_incidents,
                config=self.config,
                step_delay_s=0.0,
            )
            gt = GROUND_TRUTH_CATALOG.get(bundle_id)
            if gt:
                self.evaluations.append(
                    evaluate_against_ground_truth(inc, bundle_id, bundle["title"], gt)
                )

    def create_and_run_incident(
        self,
        bundle: dict[str, Any],
        source_bundle_id: str | None = None,
        run_async: bool = True,
        step_delay_s: float = 0.25,
        record_evaluation: bool = False,
        on_event: Callable[[AgentEvent], None] | None = None,
        incident_id: str | None = None,
    ) -> IncidentRecord:
        inc_num = len(self.incidents) + 1
        inc_id = incident_id or f"INC-2027-{inc_num:03d}-{uuid.uuid4().hex[:4].upper()}"
        title = str(bundle.get("title") or bundle.get("description") or f"Abnormal Signal {inc_id}")
        inc = IncidentRecord(
            incident_id=inc_id,
            title=title[:140],
            status=IncidentStatus.QUEUED,
            severity=Severity.SEV2,
            created_at=utc_now_iso(),
            updated_at=utc_now_iso(),
            source_bundle_id=source_bundle_id,
        )
        with self._lock:
            self.incidents[inc_id] = inc
            self.bundles_by_incident[inc_id] = bundle
        self.persistence.save_incident_state(inc, bundle)

        def worker() -> None:
            orch = self._make_orchestrator(on_event)
            try:
                orch.run_incident(
                    incident=inc,
                    bundle=bundle,
                    prior_incidents=self.prior_incidents,
                    config=self.config,
                    step_delay_s=step_delay_s if run_async else 0.0,
                )
            except Exception as exc:
                from backend.models import AgentEvent

                inc.status = IncidentStatus.FAILED
                from backend.errors import explain_failure

                msg = f"Investigation stopped: {explain_failure(exc)}"
                if not any(e.event_type == "ERROR" and e.message == msg for e in inc.events[-3:]):
                    inc.events.append(
                        AgentEvent(
                            event_id=f"EVT-{uuid.uuid4().hex[:8]}",
                            timestamp=utc_now_iso(),
                            incident_id=inc.incident_id,
                            agent="Orchestrator",
                            phase=inc.events[-1].phase if inc.events else "DETECTION",
                            event_type="ERROR",
                            message=msg,
                        )
                    )
                inc.updated_at = utc_now_iso()
                self.persistence.save_incident_state(inc, bundle)
                if not run_async:
                    raise
                return
            self.persistence.save_incident_state(inc, bundle)
            if record_evaluation and source_bundle_id and source_bundle_id in GROUND_TRUTH_CATALOG:
                ev = evaluate_against_ground_truth(
                    inc,
                    source_bundle_id,
                    title,
                    GROUND_TRUTH_CATALOG[source_bundle_id],
                )
                with self._lock:
                    self.evaluations.insert(0, ev)
                self.persistence.save_evaluation(ev)

        if run_async:
            t = threading.Thread(target=worker, daemon=True)
            t.start()
        else:
            worker()
        return inc

    def replay_incident(self, incident_id: str, run_async: bool = True, step_delay_s: float = 0.2) -> IncidentRecord:
        with self._lock:
            inc = self.incidents.get(incident_id)
            bundle = self.bundles_by_incident.get(incident_id)
        if not inc or not bundle:
            raise KeyError(f"Incident {incident_id} not found")

        def worker() -> None:
            orch = self._make_orchestrator()
            orch.run_incident(
                incident=inc,
                bundle=bundle,
                prior_incidents=self.prior_incidents,
                config=self.config,
                step_delay_s=step_delay_s if run_async else 0.0,
            )
            self.persistence.save_incident_state(inc, bundle)

        if run_async:
            threading.Thread(target=worker, daemon=True).start()
        else:
            worker()
        return inc

    def record_human_decision(
        self,
        incident_id: str,
        decision: ApprovalDecisionType,
        reviewer: str,
        notes: str,
        on_event: Callable[[AgentEvent], None] | None = None,
    ) -> IncidentRecord:
        with self._lock:
            inc = self.incidents.get(incident_id)
            bundle = self.bundles_by_incident.get(incident_id)
        if not inc:
            raise KeyError(f"Incident {incident_id} not found")

        allowed, gate_reason, matched_rules = self.hook_engine.evaluate_approval_gate(
            incident=inc,
            decision=decision.value,
            reviewer=reviewer or "oncall-engineer",
            notes=notes,
        )
        if not allowed:
            self._append_audit(
                AuditEntry(
                    audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                    timestamp=utc_now_iso(),
                    incident_id=inc.incident_id,
                    actor=reviewer or "oncall-engineer",
                    category="HOOK_POLICY",
                    action=f"Blocked decision={decision.value} by approval gate policy: {gate_reason}",
                    status="BLOCKED",
                    details={"matched_rules": matched_rules, "decision": decision.value},
                )
            )
            raise PermissionError(gate_reason)

        msg_map = {
            ApprovalDecisionType.APPROVE: "Human approval recorded in audit log. No automated execution performed (read-only gate enforced).",
            ApprovalDecisionType.REJECT: "Diagnosis/remediation rejected by human engineer. No changes applied.",
            ApprovalDecisionType.REQUEST_MORE_INVESTIGATION: "Engineer requested additional investigation loop. Re-engaging InvestigationAgent.",
        }
        rec = ApprovalDecisionRecord(
            decision_id=f"DEC-{uuid.uuid4().hex[:8]}",
            decision=decision,
            reviewer=reviewer or "oncall-engineer",
            notes=notes,
            timestamp=utc_now_iso(),
            execution_performed=False,
            message=msg_map[decision],
        )
        inc.decisions.append(rec)
        inc.updated_at = rec.timestamp
        if getattr(self, "memory", None) is not None:
            self.memory.save_approval_record(inc.incident_id, rec, agent="HumanGate")

        if decision == ApprovalDecisionType.APPROVE:
            inc.status = IncidentStatus.APPROVED
            if inc.approval_package:
                inc.approval_package.human_gate_status = "APPROVED"
                inc.approval_package.decision_history = inc.decisions
            if inc.rca:
                self.prior_incidents.insert(
                    0,
                    {
                        "incident_id": inc.incident_id,
                        "title": inc.title,
                        "failure_class_id": inc.failure_class_id,
                        "failure_class_name": inc.failure_class_name,
                        "severity": inc.severity.value,
                        "first_affected_component": inc.first_affected_component,
                        "root_cause_summary": inc.rca.root_cause_description[:200],
                        "remediation_summary": inc.remediation.minimal_change_description[:200] if inc.remediation else "",
                        "outcome": "APPROVED",
                        "confidence": inc.rca.confidence,
                        "created_at": inc.created_at,
                        "approved_by": reviewer,
                    },
                )
        elif decision == ApprovalDecisionType.REJECT:
            inc.status = IncidentStatus.REJECTED
            if inc.approval_package:
                inc.approval_package.human_gate_status = "REJECTED"
                inc.approval_package.decision_history = inc.decisions
        else:
            inc.status = IncidentStatus.NEEDS_MORE_INFO
            if inc.approval_package:
                inc.approval_package.human_gate_status = "NEEDS_MORE_INFO"
                inc.approval_package.decision_history = inc.decisions
            if bundle:
                orch = self._make_orchestrator(on_event)
                orch.run_incident(
                    incident=inc,
                    bundle=bundle,
                    prior_incidents=self.prior_incidents,
                    config=self.config,
                    additional_loop_request=True,
                    reviewer_guidance=notes or "Additional investigation requested by human reviewer.",
                    step_delay_s=0.0,
                )

        self._append_audit(
            AuditEntry(
                audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                timestamp=rec.timestamp,
                incident_id=inc.incident_id,
                actor=reviewer or "oncall-engineer",
                category="APPROVAL_GATE",
                action=f"Decision={decision.value} (execution_performed=False): {notes or 'No notes'}",
                status=inc.status.value,
            )
        )
        self._publish_event(
            AgentEvent(
                event_id=f"EVT-{uuid.uuid4().hex[:8]}",
                timestamp=rec.timestamp,
                incident_id=inc.incident_id,
                agent="HumanGate",
                phase="APPROVAL_GATE",
                event_type="HUMAN_DECISION",
                message=rec.message,
                loop_number=inc.current_loop,
                details={"decision": decision.value, "reviewer": reviewer},
            )
        )
        self.persistence.save_incident_state(inc, bundle if bundle is not None else self.bundles_by_incident.get(inc.incident_id, {}))
        return inc

    # ------------------------------------------------------------------
    # Persistent Artifacts, Automated Actions, Multi-Cloud Alerts, K8s & Hooks
    # ------------------------------------------------------------------

    def generate_report_action(self, incident_id: str, custom_instructions: str | None = None):
        from backend.actions import generate_incident_report

        inc = self.incidents.get(incident_id)
        if not inc:
            raise KeyError(f"Incident {incident_id} not found")
        artifact = generate_incident_report(inc, self.persistence, custom_instructions=custom_instructions)
        self._append_audit(
            AuditEntry(
                audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                timestamp=utc_now_iso(),
                incident_id=incident_id,
                actor="ActionsEngine",
                category="AUTOMATED_ACTION",
                action=f"Generated Incident Report artifact {artifact.artifact_id} (v{artifact.current_version})",
                status="COMPLETED",
                details={"artifact_id": artifact.artifact_id, "version": artifact.current_version},
            )
        )
        return artifact

    def create_ticket_action(self, incident_id: str, system: str = "jira", project_key: str = "OPS"):
        from backend.actions import create_remediation_ticket

        inc = self.incidents.get(incident_id)
        if not inc:
            raise KeyError(f"Incident {incident_id} not found")
        ticket = create_remediation_ticket(
            inc,
            self.persistence,
            system=system,  # type: ignore[arg-type]
            project_key=project_key,
        )
        self._append_audit(
            AuditEntry(
                audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                timestamp=utc_now_iso(),
                incident_id=incident_id,
                actor="ActionsEngine",
                category="AUTOMATED_ACTION",
                action=f"Created staged {system.upper()} ticket {ticket.ticket_id} (applied_to_production=False)",
                status="COMPLETED",
                details={"ticket_id": ticket.ticket_id, "priority": ticket.priority},
            )
        )
        return ticket

    def notify_teams_action(
        self,
        incident_id: str,
        platform: str = "slack",
        channel: str = "#incident-response",
        custom_note: str | None = None,
    ):
        from backend.actions import notify_teams

        inc = self.incidents.get(incident_id)
        if not inc:
            raise KeyError(f"Incident {incident_id} not found")
        notif = notify_teams(
            inc,
            self.persistence,
            platform=platform,  # type: ignore[arg-type]
            channel=channel,
            custom_note=custom_note,
        )
        self._append_audit(
            AuditEntry(
                audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                timestamp=utc_now_iso(),
                incident_id=incident_id,
                actor="ActionsEngine",
                category="AUTOMATED_ACTION",
                action=f"Staged {platform.upper()} notification {notif.notification_id} for {channel} (redacted_verified=True)",
                status="COMPLETED",
                details={"notification_id": notif.notification_id, "channel": channel},
            )
        )
        return notif

    def ingest_cloud_alert(self, source: str, payload: dict[str, Any]) -> dict[str, Any]:
        from backend.alert_ingestion import process_cloud_alert_delivery

        result = process_cloud_alert_delivery(
            source=source,
            payload=payload,
            persistence=self.persistence,
            open_incidents=self.incidents,
            create_incident_fn=lambda b, src_id: self.create_and_run_incident(
                bundle=b,
                source_bundle_id=src_id,
                run_async=False,
                step_delay_s=0.0,
            ),
            save_incident_fn=lambda inc: self.persistence.save_incident_state(
                inc, self.bundles_by_incident.get(inc.incident_id, {})
            ),
        )
        ev = result.get("event") or {}
        self._append_audit(
            AuditEntry(
                audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                timestamp=utc_now_iso(),
                incident_id=str(ev.get("incident_id") or "PLATFORM"),
                actor=f"AlertIngest:{source}",
                category="ALERT_INGEST",
                action=f"Cloud webhook {source} -> outcome={result.get('status')} ({ev.get('title', 'alert')})",
                status="COMPLETED",
                details={"event_id": ev.get("event_id"), "external_id": ev.get("external_id"), "state": ev.get("state")},
            )
        )
        return result

    def analyze_kubernetes_target(
        self,
        *,
        incident_id: str | None = None,
        k8s_payload: dict[str, Any] | None = None,
    ):
        from backend.k8s import analyze_kubernetes_cluster

        if incident_id:
            if incident_id not in self.incidents:
                raise KeyError(f"Incident {incident_id} not found")
            bundle = self.bundles_by_incident.get(incident_id) or {}
        elif k8s_payload is not None:
            bundle = k8s_payload if ("kubernetes" in k8s_payload or "k8s" in k8s_payload) else {"kubernetes": k8s_payload}
        else:
            # Aggregate sample K8s cluster telemetry from connected incidents or baseline snapshot
            k8s_bundles = [
                b for b in self.bundles_by_incident.values()
                if isinstance(b, dict) and (b.get("kubernetes") or b.get("k8s"))
            ]
            bundle = k8s_bundles[0] if k8s_bundles else {}

        analysis = analyze_kubernetes_cluster(bundle)
        scope = incident_id or "PLATFORM"
        md_lines = [
            f"# Kubernetes Telemetry Analysis: {analysis.cluster_name}",
            f"- **Provider:** {analysis.cloud_provider} | **Namespaces:** {', '.join(analysis.namespaces)}",
            f"- **Findings:** {len(analysis.findings)} | **Edges:** {len(analysis.dependency_edges)}",
        ] + [f"- **[{f.severity}] {f.kind}/{f.namespace}/{f.resource_name}** (`{f.issue_type}`): {f.summary}" for f in analysis.findings]
        self.persistence.upsert_artifact(
            scope_id=scope,
            category="k8s_snapshot",
            title=f"K8s Analysis: {analysis.cluster_name}",
            content_json=analysis.model_dump(),
            content_markdown="\n".join(md_lines),
            source="agent",
        )
        self._append_audit(
            AuditEntry(
                audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                timestamp=utc_now_iso(),
                incident_id=scope,
                actor="KubernetesAnalyzer",
                category="K8S_ANALYSIS",
                action=f"Analyzed cluster '{analysis.cluster_name}' ({len(analysis.findings)} finding(s), read-only)",
                status="COMPLETED",
                details=analysis.resource_summary,
            )
        )
        return analysis
