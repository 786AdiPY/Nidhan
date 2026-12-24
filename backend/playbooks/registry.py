from __future__ import annotations

import json
from pathlib import Path
from typing import Dict

from backend.models import PlaybookDefinition


DEFAULT_PLAYBOOKS: list[PlaybookDefinition] = [
    PlaybookDefinition(
        class_id="data_pipeline_failures",
        class_number=1,
        name="Data Pipeline Failures",
        description="Stalled DAGs, executor OOMs, partition skew, task retries exhausted, or ingestion worker crashes.",
        version="1.1.0",
        signal_keywords=["oom", "out of memory", "executor", "airflow", "spark", "dag", "stalled", "skew", "shuffle", "batch", "worker", "task failed", "backfill", "pipeline", "execution_timeout", "retries", "retry", "merge", "insert", "load_", "killed", "timeout"],
        preferred_tools=["query_logs", "fetch_metrics", "inspect_pipeline_metadata", "fetch_config_history", "trace_lineage", "read_git_diff"],
        diagnostic_checks=[
            "Verify pipeline execution failure or memory/latency anomaly",
            "Correlate failure onset with recent pipeline config or code changes",
            "Trace upstream/downstream DAG lineage and SLA impact",
        ],
        hypothesis_templates=[
            {
                "title": "Resource exhaustion triggered by config or batch-size change",
                "description": "Recent configuration or batch sizing change overloaded executor memory/CPU during shuffle or ingestion.",
            },
            {
                "title": "Upstream data volume spike or partition skew",
                "description": "Skewed key distribution or sudden volume surge exhausted worker slots without recent config edits.",
            },
        ],
        default_fix_type="config_change",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="schema_contract_changes",
        class_number=2,
        name="Schema or Data-Contract Changes",
        description="Column drops/renames, incompatible type changes, breaking Protobuf/Avro/JSON contract migrations.",
        version="1.1.0",
        signal_keywords=["schema", "column", "contract", "type mismatch", "missing field", "unknown field", "cannot cast", "dbt", "migration", "alter table", "breaking change", "avro", "parquet", "type error", "data type", "dtype", "format change", "changed format", "new format", "string amount"],
        preferred_tools=["query_logs", "read_git_diff", "inspect_pipeline_metadata", "trace_lineage", "inspect_source_data", "fetch_metrics"],
        diagnostic_checks=[
            "Identify schema mismatch or missing column in consumer logs",
            "Locate upstream migration or git diff altering the schema contract",
            "Confirm downstream warehouse/BI impact via lineage graph",
        ],
        hypothesis_templates=[
            {
                "title": "Unannounced upstream schema/contract migration broke downstream consumer",
                "description": "An upstream table/model PR renamed, dropped, or changed a column type without updating downstream transforms.",
            },
            {
                "title": "Producer emitted malformed records violating data contract",
                "description": "Source ingestion emitted unexpected schema payloads without an explicit DDL migration.",
            },
        ],
        default_fix_type="code_change",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="sql_transformation_errors",
        class_number=3,
        name="SQL or Transformation Errors",
        description="Division by zero, null propagation, faulty join cardinality, window function bugs, or duplicate primary keys.",
        version="1.1.0",
        signal_keywords=["sql", "division by zero", "null", "duplicate key", "unique constraint", "join", "syntax", "aggregation", "transform", "dbt", "merge", "cardinality", "zero_divide", "fan-out", "fanout", "join expansion", "join explosion", "many-to-many", "idempotent"],
        preferred_tools=["query_logs", "read_git_diff", "inspect_pipeline_metadata", "inspect_source_data", "trace_lineage"],
        diagnostic_checks=[
            "Locate failing SQL/transformation statement and error trace",
            "Check recent SQL/model commits or source-data edge cases (NULL/0/duplicates)",
            "Verify downstream metric or table corruption scope",
        ],
        hypothesis_templates=[
            {
                "title": "Transformation logic regression in recent SQL/model commit",
                "description": "Recent transformation change introduced unsafe cast, join fan-out, or unguarded division/null logic.",
            },
            {
                "title": "Unexpected edge-case rows triggered latent SQL bug",
                "description": "Existing SQL failed when encountering zeros, nulls, or duplicate keys in incoming partition.",
            },
        ],
        default_fix_type="code_change",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="gcp_service_degradation",
        class_number=4,
        name="GCP Service Degradation or Misconfiguration",
        description="BigQuery slot starvation, Cloud SQL connection exhaustion, Pub/Sub backlog, GCS outage, or Dataflow quota limits.",
        version="1.1.0",
        signal_keywords=["gcp", "bigquery", "cloud sql", "pubsub", "pub/sub", "dataflow", "gcs", "cloud run", "cloud monitoring", "quota", "slot", "region", "service unavailable", "connection pool", "503"],
        preferred_tools=["check_cloud_status", "fetch_metrics", "query_logs", "fetch_config_history", "trace_lineage"],
        diagnostic_checks=[
            "Check cloud service status, quota saturation, and regional incidents",
            "Correlate connection/slot metrics with downstream timeouts",
            "Separate transient provider outage from Terraform/service misconfiguration",
        ],
        hypothesis_templates=[
            {
                "title": "Cloud service quota saturation or regional degradation",
                "description": "Managed GCP service hit quota/connection limits or experienced regional latency degradation.",
            },
            {
                "title": "Infrastructure pool or timeout misconfiguration",
                "description": "Service configuration under-provisioned connection pools, slots, or concurrency limits.",
            },
        ],
        default_fix_type="infrastructure",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="auth_permissions_connectivity",
        class_number=5,
        name="Authentication, Permissions, Connectivity",
        description="Expired service-account tokens, IAM role revocation, VPC firewall blocks, TLS/DNS errors, or 401/403 denials.",
        version="1.1.0",
        signal_keywords=["401", "403", "permission", "iam", "unauthorized", "forbidden", "token", "expired", "credential", "service account", "firewall", "vpc", "dns", "tls", "access denied", "password", "incorrect username", "authentication failed", "login failed", "invalid credentials", "rotated", "rotation", "secret", "authentication"],
        preferred_tools=["query_logs", "check_cloud_status", "fetch_config_history", "read_git_diff", "trace_lineage"],
        diagnostic_checks=[
            "Inspect authentication/authorization failure codes and target principal",
            "Check IAM policy audit changes, secret rotation timestamps, or network/VPC updates",
            "Verify blast radius across pipelines sharing the principal or endpoint",
        ],
        hypothesis_templates=[
            {
                "title": "IAM permission revocation or policy drift on service principal",
                "description": "Recent IAM/role change removed required read/query permissions for a pipeline service account.",
            },
            {
                "title": "Credential expiration or network connectivity block",
                "description": "Expired token/key or VPC/firewall rule prevented connection to upstream service.",
            },
        ],
        default_fix_type="permission",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="infrastructure_config_changes",
        class_number=6,
        name="Infrastructure or Configuration Changes",
        description="Terraform/Helm drift, environment variable overrides, memory limits, concurrency flags, or routing misconfigurations.",
        version="1.1.0",
        signal_keywords=["terraform", "helm", "config", "env", "flag", "yaml", "memory limit", "memory_limit", "previous_memory_limit", "cpu limit", "concurrency", "timeout", "rollback", "deployment", "k8s", "kubernetes", "eks", "aks", "gke", "pod", "pods", "crashloopbackoff", "oomkilled", "imagepullbackoff", "hpa", "configmap", "kubelet", "ingress", "ready_replicas", "exit_code"],
        preferred_tools=["fetch_config_history", "read_git_diff", "query_logs", "fetch_metrics", "inspect_k8s_telemetry", "analyze_k8s_config", "trace_lineage"],
        diagnostic_checks=[
            "Inspect recent infrastructure/configuration diffs prior to failure onset",
            "Verify resource saturation or timeout metrics against config changes",
            "Confirm temporal ordering between deployment and first symptom",
        ],
        hypothesis_templates=[
            {
                "title": "Recent configuration or infrastructure deployment introduced regression",
                "description": "A config/env/Terraform update altered limits, endpoints, or flags immediately before incident onset.",
            },
            {
                "title": "Drift between environment manifests and runtime load",
                "description": "Static resource limits became insufficient under changing workload traffic.",
            },
        ],
        default_fix_type="config_change",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="api_rate_limits_dependencies",
        class_number=7,
        name="API Failures, Rate Limits, Dependency Issues",
        description="Upstream SaaS/HTTP 429 rate limiting, 502/504 dependency timeouts, circuit-breaker trips, or retry storms.",
        version="1.1.0",
        signal_keywords=["429", "rate limit", "throttle", "api", "502", "504", "timeout", "retry", "circuit breaker", "upstream", "webhook", "endpoint", "backoff"],
        preferred_tools=["query_logs", "fetch_metrics", "fetch_config_history", "read_git_diff", "trace_lineage"],
        diagnostic_checks=[
            "Verify HTTP status codes (429/5xx) and retry/latency spikes in logs and metrics",
            "Check polling frequency, batch concurrency, or missing backoff configuration",
            "Assess downstream ingestion staleness caused by API throttling",
        ],
        hypothesis_templates=[
            {
                "title": "External/upstream API rate-limit exhaustion or retry storm",
                "description": "Connector concurrency or lack of exponential backoff triggered HTTP 429 throttling and cascading timeouts.",
            },
            {
                "title": "Upstream dependency outage degrading ingestion connector",
                "description": "Third-party/internal API became unhealthy independently of local caller changes.",
            },
        ],
        default_fix_type="config_change",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="data_quality_source_conditions",
        class_number=8,
        name="Data-Quality or Unexpected Source-Data Conditions",
        description="Null spikes, anomalous row counts, late-arriving partitions, duplicate events, encoding issues, or freshness SLA misses.",
        version="1.1.0",
        signal_keywords=["freshness", "stale", "row count", "null rate", "anomalous", "duplicate", "corrupt", "encoding", "utf-8", "empty partition", "data quality", "completeness", "sla", "below", "baseline", "rows_loaded", "missing rows", "dropped rows", "timezone", "serialize", "silent", "partition missing", "missing partition", "late data"],
        preferred_tools=["inspect_source_data", "fetch_metrics", "inspect_pipeline_metadata", "query_logs", "trace_lineage"],
        diagnostic_checks=[
            "Compare source row counts, null ratios, and partition timestamps against baseline",
            "Distinguish upstream source drop/corruption from downstream pipeline bug",
            "Identify affected reporting tables and stale KPI surfaces",
        ],
        hypothesis_templates=[
            {
                "title": "Upstream source emitted corrupted, empty, or duplicated records",
                "description": "Source partition failed completeness/uniqueness checks before reaching warehouse transforms.",
            },
            {
                "title": "Delayed upstream arrival breached freshness SLA",
                "description": "Upstream delivery lagged past scheduled pipeline window without hard job failure.",
            },
        ],
        default_fix_type="data_correction",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="framework_application_defects",
        class_number=9,
        name="Framework or Application-Code Defects",
        description="Unhandled exceptions, serialization bugs, concurrency deadlocks, memory leaks, or SDK regressions in application code.",
        version="1.1.0",
        signal_keywords=["exception", "traceback", "nullpointer", "keyerror", "typeerror", "attributeerror", "serialization", "deadlock", "bug", "regression", "crash", "stacktrace", "code"],
        preferred_tools=["query_logs", "read_git_diff", "fetch_metrics", "inspect_pipeline_metadata", "trace_lineage"],
        diagnostic_checks=[
            "Extract stack trace and exception class from application logs",
            "Match stack trace file/symbol against recent application code commits",
            "Confirm failure onset correlates with code deploy timestamp",
        ],
        hypothesis_templates=[
            {
                "title": "Application code regression introduced in recent commit",
                "description": "Recent PR modified code path triggering unhandled exception under production inputs.",
            },
            {
                "title": "Library/framework dependency incompatibility",
                "description": "Version bump or runtime flag altered serialization or concurrency semantics.",
            },
        ],
        default_fix_type="code_change",
        min_evidence_for_confidence=3,
        escalation_threshold=0.55,
    ),
    PlaybookDefinition(
        class_id="generic_fallback",
        class_number=None,
        name="Generic Fallback Investigation Strategy",
        description="Domain-agnostic multi-source correlation strategy for novel or cross-cutting failure classes not matching classes 1-9.",
        version="1.0.0",
        is_fallback=True,
        signal_keywords=[],
        preferred_tools=["query_logs", "fetch_metrics", "trace_lineage", "inspect_pipeline_metadata"],
        diagnostic_checks=[
            "Sweep all available telemetry sources (logs, metrics, metadata, git, config, cloud)",
            "Establish earliest anomalous timestamp and upstream-to-downstream lineage order",
            "Explicitly report confidence and missing telemetry if causal link remains weak",
        ],
        hypothesis_templates=[
            {
                "title": "Unclassified upstream change or dependency degradation",
                "description": "Investigate temporal correlation between earliest upstream anomaly/change and downstream alert.",
            },
            {
                "title": "Intermittent or under-instrumented failure requiring additional evidence",
                "description": "Available telemetry may be insufficient to isolate a single deterministic root cause.",
            },
        ],
        default_fix_type="escalate",
        min_evidence_for_confidence=4,
        escalation_threshold=0.60,
    ),
]


class PlaybookRegistry:
    """Extensible registry enabling new failure-class playbooks to be added without changing agent code."""

    def __init__(self, persist_path: Path | None = None) -> None:
        self._persist_path = persist_path
        self._playbooks: Dict[str, PlaybookDefinition] = {pb.class_id: pb.model_copy(deep=True) for pb in DEFAULT_PLAYBOOKS}
        if self._persist_path and self._persist_path.exists():
            try:
                raw = json.loads(self._persist_path.read_text(encoding="utf-8"))
                for item in raw:
                    pb = PlaybookDefinition(**item)
                    if pb.class_id not in self._playbooks:
                        self._playbooks[pb.class_id] = pb
            except Exception:
                pass

    def list_all(self) -> list[PlaybookDefinition]:
        return sorted(
            self._playbooks.values(),
            key=lambda p: (1 if p.is_fallback else 0, p.class_number if p.class_number is not None else 999, p.name),
        )

    def get(self, class_id: str) -> PlaybookDefinition:
        return self._playbooks.get(class_id) or self._playbooks["generic_fallback"]

    def upsert(self, playbook: PlaybookDefinition) -> PlaybookDefinition:
        if not playbook.preferred_tools:
            playbook.preferred_tools = ["query_logs", "fetch_metrics", "trace_lineage", "read_git_diff", "fetch_config_history"]
        if not playbook.hypothesis_templates:
            playbook.hypothesis_templates = [
                {
                    "title": f"Primary failure pattern in {playbook.name}",
                    "description": f"Investigate upstream change or resource anomaly consistent with {playbook.name}.",
                }
            ]
        self._playbooks[playbook.class_id] = playbook
        self._save()
        return playbook

    def delete_custom(self, class_id: str) -> bool:
        default_ids = {pb.class_id for pb in DEFAULT_PLAYBOOKS}
        if class_id in default_ids or class_id not in self._playbooks:
            return False
        del self._playbooks[class_id]
        self._save()
        return True

    def classify_text(self, corpus: str) -> tuple[PlaybookDefinition, float, dict[str, int]]:
        """Score playbooks purely from signal/telemetry corpus keywords; fallback when unseen."""
        import re

        lower = corpus.lower()
        scores: dict[str, int] = {}
        best_pb: PlaybookDefinition | None = None
        best_score = 0

        for pb in self._playbooks.values():
            if pb.is_fallback:
                continue
            score = 0
            for kw in pb.signal_keywords:
                kw_l = kw.lower().strip()
                if not kw_l:
                    continue
                if re.search(rf"\b{re.escape(kw_l)}\b", lower):
                    # Multi-word phrases carry higher specificity
                    score += 2 if " " in kw_l else 1
            scores[pb.class_id] = score
            if score > best_score:
                best_score = score
                best_pb = pb

        if best_pb is None or best_score < 2:
            fallback = self._playbooks["generic_fallback"]
            return fallback, 0.35, scores

        confidence = min(0.92, 0.45 + best_score * 0.07)
        return best_pb, round(confidence, 2), scores

    def _save(self) -> None:
        if not self._persist_path:
            return
        self._persist_path.parent.mkdir(parents=True, exist_ok=True)
        payload = [pb.model_dump() for pb in self.list_all()]
        self._persist_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
