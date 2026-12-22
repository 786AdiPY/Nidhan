from __future__ import annotations

import asyncio
import threading
import uuid
from pathlib import Path
from typing import Any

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
        status="CONNECTED",
        scopes=["contents:read", "pull_requests:read", "commits:read", "metadata:read"],
        endpoint="https://api.github.com/orgs/shaastra-data-platform",
        credential_hint="ghp_[REDACTED:MASKED_SECRET_REF]",
        last_tested_at="2026-12-22T08:00:00Z",
        last_probe_result="GET /repos OK (200). Write scope PUT/POST/MERGE blocked at connector proxy.",
        sample_resources=[
            {"repo": "data-ingestion-cdc", "default_branch": "main", "latest_commit": "a94c21f8"},
            {"repo": "analytics-sql-models", "default_branch": "main", "latest_commit": "c71e80b1"},
            {"repo": "cloud-iam-terraform", "default_branch": "main", "latest_commit": "f4019ab3"},
        ],
    ),
    ConnectorConfig(
        connector_id="conn-logs-metrics",
        name="Cloud Logging & Prometheus Telemetry",
        category="logs_metrics",
        status="CONNECTED",
        scopes=["logging.entries:list", "monitoring.timeSeries:read", "alertmanager.alerts:read"],
        endpoint="https://monitoring.googleapis.com/v3/projects/prod-data",
        credential_hint="sa-ro-telemetry@[REDACTED]",
        last_tested_at="2026-12-22T08:00:00Z",
        last_probe_result="TimeSeries & log sink read probes healthy; alert mutation disabled.",
        sample_resources=[
            {"stream": "k8s-container-logs", "retention_days": 30, "status": "ACTIVE"},
            {"stream": "dbt-cloud-run-logs", "retention_days": 90, "status": "ACTIVE"},
            {"stream": "prometheus-pipeline-metrics", "scrape_interval": "15s", "status": "ACTIVE"},
        ],
    ),
    ConnectorConfig(
        connector_id="conn-data-platform",
        name="Data Platform Lineage & Catalog (Airflow / dbt / BigQuery)",
        category="data_platform",
        status="CONNECTED",
        scopes=["bigquery.metadata:get", "bigquery.tables:list", "airflow.dags:read", "dbt.manifest:read"],
        endpoint="https://datacatalog.googleapis.com/v1/projects/prod-data",
        credential_hint="sa-ro-catalog@[REDACTED]",
        last_tested_at="2026-12-22T08:00:00Z",
        last_probe_result="Metadata catalog & DAG lineage graph readable; DDL/DML writes disabled.",
        sample_resources=[
            {"asset": "orders_raw", "type": "BigQuery Table", "owner": "cdc-team"},
            {"asset": "dbt_finance_orders_mart", "type": "dbt Model", "owner": "analytics-eng"},
            {"asset": "clickstream_enrichment_dag", "type": "Airflow DAG", "owner": "data-infra"},
        ],
    ),
    ConnectorConfig(
        connector_id="conn-gcp-iam",
        name="GCP Services, Cloud SQL & IAM Audit",
        category="cloud_gcp",
        status="CONNECTED",
        scopes=["cloudsql.instances:get", "serviceusage.quotas:get", "iam.auditLogs:read"],
        endpoint="https://cloudresourcemanager.googleapis.com/v1/projects/prod-data",
        credential_hint="sa-ro-auditor@[REDACTED]",
        last_tested_at="2026-12-22T08:00:00Z",
        last_probe_result="IAM policy audit & quota telemetry read-only; SetIamPolicy strictly denied.",
        sample_resources=[
            {"resource": "orders-sql-01", "service": "Cloud SQL", "region": "asia-south1"},
            {"resource": "svc-etl-runner", "service": "IAM Principal", "status": "Monitored"},
        ],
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
        "approved_by": "r.sharma@shaastra.ops",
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
        "approved_by": "k.patel@shaastra.ops",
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
        "approved_by": "a.menon@shaastra.ops",
    },
]


class PlatformStore:
    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.registry = PlaybookRegistry(persist_path=self.data_dir / "playbooks.json")
        self.config = PlatformConfig()
        self.connectors: dict[str, ConnectorConfig] = {c.connector_id: c for c in INITIAL_CONNECTORS}
        self.incidents: dict[str, IncidentRecord] = {}
        self.bundles_by_incident: dict[str, dict[str, Any]] = {}
        self.prior_incidents: list[dict[str, Any]] = list(SEED_HISTORICAL_INCIDENTS)
        self.audit_log: list[AuditEntry] = []
        self.evaluations: list[EvaluationResult] = []
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]]] = {}

        self._bootstrap_initial_incidents()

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
        orchestrator = AgentOrchestrator(
            registry=self.registry,
            on_event=self._publish_event,
            on_audit=self._append_audit,
        )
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
    ) -> IncidentRecord:
        inc_num = len(self.incidents) + 1
        inc_id = f"INC-2027-{inc_num:03d}-{uuid.uuid4().hex[:4].upper()}"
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

        def worker() -> None:
            orch = AgentOrchestrator(
                registry=self.registry,
                on_event=self._publish_event,
                on_audit=self._append_audit,
            )
            orch.run_incident(
                incident=inc,
                bundle=bundle,
                prior_incidents=self.prior_incidents,
                config=self.config,
                step_delay_s=step_delay_s if run_async else 0.0,
            )
            if record_evaluation and source_bundle_id and source_bundle_id in GROUND_TRUTH_CATALOG:
                ev = evaluate_against_ground_truth(
                    inc,
                    source_bundle_id,
                    title,
                    GROUND_TRUTH_CATALOG[source_bundle_id],
                )
                with self._lock:
                    self.evaluations.insert(0, ev)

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
            orch = AgentOrchestrator(
                registry=self.registry,
                on_event=self._publish_event,
                on_audit=self._append_audit,
            )
            orch.run_incident(
                incident=inc,
                bundle=bundle,
                prior_incidents=self.prior_incidents,
                config=self.config,
                step_delay_s=step_delay_s if run_async else 0.0,
            )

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
    ) -> IncidentRecord:
        with self._lock:
            inc = self.incidents.get(incident_id)
            bundle = self.bundles_by_incident.get(incident_id)
        if not inc:
            raise KeyError(f"Incident {incident_id} not found")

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
                orch = AgentOrchestrator(
                    registry=self.registry,
                    on_event=self._publish_event,
                    on_audit=self._append_audit,
                )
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
        return inc
