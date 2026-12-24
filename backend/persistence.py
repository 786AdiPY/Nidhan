from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from pathlib import Path
from typing import Any, Optional

from backend.models import (
    ArtifactRecord,
    ArtifactVersionRecord,
    AuditEntry,
    CloudAlertEvent,
    ConnectorConfig,
    EvaluationResult,
    HookExecutionLog,
    HookRule,
    IncidentMemoryRecord,
    IncidentRecord,
    PlatformConfig,
    RemediationTicketRecord,
    TeamNotificationRecord,
    utc_now_iso,
)

def _postgres_dsn() -> str:
    """Connection string of the shared Postgres (Supabase) database, or '' to use the local SQLite file."""
    from backend.orchestrator import llm_client  # noqa: F401  (importing it loads the git-ignored .env into the environment)

    return (os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or "").strip()


_MAX_SYNOPSIS_CHARS = 160
_MAX_INDEX_LINES = 180


class ArtifactPersistence:
    """
    Aurora-inspired SQLite + JSON artifact & investigation memory store.

    Implements atomic versioned artifact upserts (`artifacts` + `artifact_versions`
    with serialized version_number allocation), compact `IncidentIndex` memory,
    idempotent cloud webhook alert storage, automated action records, and
    extensibility hook storage.
    """

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.artifacts_dir = self.data_dir / "artifacts"
        self.artifacts_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "nirnay.db"
        self._lock = threading.RLock()
        dsn = _postgres_dsn()
        self.is_postgres = bool(dsn)
        if dsn:
            from backend.pg_compat import PgConnection, redacted_label

            self._conn = PgConnection(dsn)
            self.db_path = redacted_label(dsn)  # type: ignore[assignment]  # shown in status text only
        else:
            self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
            self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        if self.is_postgres:
            from backend.pg_compat import POSTGRES_SCHEMA

            with self._lock:
                self._conn.executescript(POSTGRES_SCHEMA)
            return
        with self._lock:
            cur = self._conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute("PRAGMA synchronous=NORMAL;")
            cur.executescript(
                """
                CREATE TABLE IF NOT EXISTS incidents_state (
                    incident_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    source_bundle_id TEXT,
                    bundle_json TEXT NOT NULL,
                    incident_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS artifacts (
                    artifact_id TEXT PRIMARY KEY,
                    scope_id TEXT NOT NULL,
                    category TEXT NOT NULL,
                    title TEXT NOT NULL,
                    current_version INTEGER NOT NULL DEFAULT 1,
                    last_edited_by TEXT NOT NULL DEFAULT 'agent',
                    content_markdown TEXT NOT NULL DEFAULT '',
                    content_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE (scope_id, category, title)
                );

                CREATE TABLE IF NOT EXISTS artifact_versions (
                    version_id TEXT PRIMARY KEY,
                    artifact_id TEXT NOT NULL,
                    version_number INTEGER NOT NULL,
                    source TEXT NOT NULL DEFAULT 'agent',
                    content_markdown TEXT NOT NULL DEFAULT '',
                    content_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (artifact_id) REFERENCES artifacts(artifact_id)
                );

                CREATE TABLE IF NOT EXISTS webhook_alert_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_id TEXT NOT NULL,
                    source TEXT NOT NULL,
                    external_id TEXT NOT NULL,
                    dedupe_key TEXT NOT NULL,
                    state TEXT NOT NULL,
                    title TEXT NOT NULL,
                    service TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    cloud_provider TEXT NOT NULL,
                    account_or_project TEXT NOT NULL DEFAULT '',
                    region TEXT NOT NULL DEFAULT '',
                    resource_id TEXT NOT NULL DEFAULT '',
                    outcome TEXT NOT NULL,
                    incident_id TEXT,
                    occurred_at TEXT NOT NULL,
                    received_at TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    payload_json TEXT NOT NULL DEFAULT '{}',
                    UNIQUE (source, dedupe_key)
                );

                CREATE TABLE IF NOT EXISTS remediation_tickets (
                    ticket_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    system TEXT NOT NULL,
                    project_key TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    status TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    record_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS team_notifications (
                    notification_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    record_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS hook_policies (
                    rule_id TEXT PRIMARY KEY,
                    hook_type TEXT NOT NULL,
                    priority INTEGER NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    rule_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS hook_executions (
                    execution_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    rule_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    record_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audit_entries (
                    audit_id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    incident_id TEXT NOT NULL,
                    category TEXT NOT NULL,
                    entry_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS evaluations (
                    eval_id TEXT PRIMARY KEY,
                    evaluated_at TEXT NOT NULL,
                    eval_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS platform_kv (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    # ------------------------------------------------------------------
    # Versioned Artifact Upsert (Aurora artifacts/store.py pattern)
    # ------------------------------------------------------------------

    def upsert_artifact(
        self,
        *,
        scope_id: str,
        category: str,
        title: str,
        content_json: dict[str, Any] | None = None,
        content_markdown: str = "",
        source: str = "agent",
    ) -> ArtifactRecord:
        now = utc_now_iso()
        last_edited_by = "user" if source == "manual" else ("system" if source == "webhook" else "agent")
        payload_dict = content_json or {}
        payload_str = json.dumps(payload_dict, default=str)

        with self._lock:
            cur = self._conn.cursor()
            cur.execute(
                "SELECT artifact_id, created_at FROM artifacts WHERE scope_id = ? AND category = ? AND title = ?",
                (scope_id, category, title),
            )
            existing = cur.fetchone()
            if existing:
                artifact_id = str(existing["artifact_id"])
                created_at = str(existing["created_at"])
            else:
                artifact_id = f"ART-{uuid.uuid4().hex[:10].upper()}"
                created_at = now
                cur.execute(
                    """INSERT INTO artifacts
                       (artifact_id, scope_id, category, title, current_version, last_edited_by,
                        content_markdown, content_json, created_at, updated_at)
                       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)""",
                    (artifact_id, scope_id, category, title, last_edited_by, content_markdown, payload_str, created_at, now),
                )

            cur.execute(
                "SELECT COALESCE(MAX(version_number), 0) + 1 AS next_ver FROM artifact_versions WHERE artifact_id = ?",
                (artifact_id,),
            )
            next_ver = int(cur.fetchone()["next_ver"])
            version_id = f"VER-{uuid.uuid4().hex[:10].upper()}"
            cur.execute(
                """INSERT INTO artifact_versions
                   (version_id, artifact_id, version_number, source, content_markdown, content_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (version_id, artifact_id, next_ver, source, content_markdown, payload_str, now),
            )
            cur.execute(
                """UPDATE artifacts
                   SET current_version = ?, last_edited_by = ?, content_markdown = ?,
                       content_json = ?, updated_at = ?
                   WHERE artifact_id = ?""",
                (next_ver, last_edited_by, content_markdown, payload_str, now, artifact_id),
            )
            self._conn.commit()

        return ArtifactRecord(
            artifact_id=artifact_id,
            scope_id=scope_id,
            category=category,  # type: ignore[arg-type]
            title=title,
            current_version=next_ver,
            last_edited_by=last_edited_by,  # type: ignore[arg-type]
            created_at=created_at,
            updated_at=now,
            content_markdown=content_markdown,
            content_json=payload_dict,
        )

    def list_artifacts(self, scope_id: Optional[str] = None, category: Optional[str] = None) -> list[ArtifactRecord]:
        with self._lock:
            query = "SELECT * FROM artifacts WHERE 1=1"
            params: list[Any] = []
            if scope_id:
                query += " AND scope_id = ?"
                params.append(scope_id)
            if category:
                query += " AND category = ?"
                params.append(category)
            query += " ORDER BY updated_at DESC"
            rows = self._conn.execute(query, params).fetchall()
        return [
            ArtifactRecord(
                artifact_id=r["artifact_id"],
                scope_id=r["scope_id"],
                category=r["category"],
                title=r["title"],
                current_version=int(r["current_version"]),
                last_edited_by=r["last_edited_by"],
                created_at=r["created_at"],
                updated_at=r["updated_at"],
                content_markdown=r["content_markdown"],
                content_json=json.loads(r["content_json"] or "{}"),
            )
            for r in rows
        ]

    def get_artifact_versions(self, artifact_id: str) -> list[ArtifactVersionRecord]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM artifact_versions WHERE artifact_id = ? ORDER BY version_number DESC",
                (artifact_id,),
            ).fetchall()
        return [
            ArtifactVersionRecord(
                version_id=r["version_id"],
                artifact_id=r["artifact_id"],
                version_number=int(r["version_number"]),
                source=r["source"],
                created_at=r["created_at"],
                content_markdown=r["content_markdown"],
                content_json=json.loads(r["content_json"] or "{}"),
            )
            for r in rows
        ]

    # ------------------------------------------------------------------
    # Investigation Memory & Compact IncidentIndex (Aurora memory pattern)
    # ------------------------------------------------------------------

    def save_investigation_memory(self, incident: IncidentRecord) -> IncidentMemoryRecord:
        now = utc_now_iso()
        memory = IncidentMemoryRecord(
            incident_id=incident.incident_id,
            title=incident.title,
            severity=incident.severity.value,
            status=incident.status.value,
            failure_class_id=incident.failure_class_id,
            failure_class_name=incident.failure_class_name,
            first_affected_component=incident.first_affected_component,
            root_cause_component=incident.rca.root_cause_component if incident.rca else "",
            timeline=list(incident.timeline),
            evidence_ledger=list(incident.evidence_ledger),
            rca=incident.rca,
            remediation=incident.remediation,
            decisions=list(incident.decisions),
            persisted_at=now,
            version_number=1,
        )

        md_lines = [
            f"# Investigation Memory — {incident.incident_id}",
            f"- **Title:** {incident.title}",
            f"- **Severity:** {incident.severity.value} | **Status:** {incident.status.value}",
            f"- **Failure Class:** {incident.failure_class_name} | **First Affected:** `{incident.first_affected_component}`",
        ]
        if incident.rca:
            md_lines.extend(
                [
                    f"- **Root Cause (`{incident.rca.root_cause_component}`):** {incident.rca.root_cause_description}",
                    f"- **Confidence:** {int(incident.rca.confidence * 100)}% ({incident.rca.uncertainty_level})",
                ]
            )
        if incident.remediation:
            md_lines.append(
                f"- **Proposed Fix (NOT APPLIED):** {incident.remediation.minimal_change_description}"
            )
        md_lines.append(f"- **Evidence Count:** {len(incident.evidence_ledger)} | **Timeline Events:** {len(incident.timeline)}")

        artifact = self.upsert_artifact(
            scope_id=incident.incident_id,
            category="investigation_memory",
            title=f"Investigation Memory: {incident.incident_id}",
            content_json=memory.model_dump(),
            content_markdown="\n".join(md_lines),
            source="agent",
        )
        memory.version_number = artifact.current_version

        # Mirror JSON memory artifact to disk for external auditability
        mem_file = self.artifacts_dir / f"{incident.incident_id}-memory.json"
        mem_file.write_text(memory.model_dump_json(indent=2), encoding="utf-8")

        self._update_incident_index(incident)
        return memory

    def _update_incident_index(self, incident: IncidentRecord) -> None:
        synopsis_src = incident.rca.summary_one_liner if incident.rca else incident.title
        synopsis = " ".join(str(synopsis_src).split())[:_MAX_SYNOPSIS_CHARS]
        root = incident.rca.root_cause_component if incident.rca else incident.first_affected_component
        fix = incident.remediation.fix_type if incident.remediation else "pending"
        line = (
            f"[{incident.incident_id}] ({incident.severity.value} · {incident.status.value} · "
            f"root={root} · fix={fix}) {synopsis}"
        )

        with self._lock:
            existing = self.list_artifacts(scope_id="PLATFORM", category="incident_index")
            lines: list[str] = []
            if existing and existing[0].content_markdown:
                lines = [ln for ln in existing[0].content_markdown.splitlines() if ln.strip()]
            prefix = f"[{incident.incident_id}]"
            lines = [ln for ln in lines if not ln.startswith(prefix)]
            lines.insert(0, line)
            lines = lines[:_MAX_INDEX_LINES]
            entries = [
                {
                    "incident_id": ln.split("]", 1)[0].lstrip("["),
                    "line": ln,
                }
                for ln in lines
                if ln.startswith("[") and "]" in ln
            ]
            self.upsert_artifact(
                scope_id="PLATFORM",
                category="incident_index",
                title="Incident Index",
                content_json={"entries": entries, "count": len(lines)},
                content_markdown="\n".join(lines),
                source="agent",
            )

    def get_investigation_memory(self, incident_id: str) -> Optional[IncidentMemoryRecord]:
        arts = self.list_artifacts(scope_id=incident_id, category="investigation_memory")
        if not arts:
            return None
        try:
            return IncidentMemoryRecord(**arts[0].content_json)
        except Exception:
            return None

    def get_incident_index(self) -> ArtifactRecord | None:
        arts = self.list_artifacts(scope_id="PLATFORM", category="incident_index")
        return arts[0] if arts else None

    def search_investigation_memory(self, query: str, exclude_incident_id: str = "", limit: int = 4) -> list[dict[str, Any]]:
        terms = [t.strip(",.:;") for t in query.lower().split() if len(t.strip(",.:;")) > 3]
        memories = self.list_artifacts(category="investigation_memory")
        scored: list[tuple[int, dict[str, Any]]] = []
        for art in memories:
            if exclude_incident_id and art.scope_id == exclude_incident_id:
                continue
            data = art.content_json or {}
            rca = data.get("rca") or {}
            rem = data.get("remediation") or {}
            haystack = (
                f"{data.get('title', '')} {data.get('failure_class_name', '')} "
                f"{data.get('first_affected_component', '')} {rca.get('root_cause_component', '')} "
                f"{rca.get('root_cause_description', '')} {rem.get('minimal_change_description', '')}"
            ).lower()
            score = sum(1 for term in terms if term in haystack)
            if score > 0 or not terms:
                scored.append(
                    (
                        score,
                        {
                            "incident_id": data.get("incident_id", art.scope_id),
                            "title": data.get("title", art.title),
                            "failure_class_name": data.get("failure_class_name", ""),
                            "first_affected_component": data.get("first_affected_component", ""),
                            "root_cause_component": rca.get("root_cause_component", ""),
                            "root_cause_summary": str(rca.get("root_cause_description", ""))[:220],
                            "remediation_summary": str(rem.get("minimal_change_description", ""))[:220],
                            "outcome": data.get("status", ""),
                            "confidence": float(rca.get("confidence", 0.0)),
                            "created_at": data.get("persisted_at", art.updated_at),
                            "evidence_count": len(data.get("evidence_ledger") or []),
                            "timeline_count": len(data.get("timeline") or []),
                        },
                    )
                )
        scored.sort(key=lambda x: x[0], reverse=True)
        return [item for _, item in scored[:limit]]

    # ------------------------------------------------------------------
    # Full Incident & Platform State Persistence
    # ------------------------------------------------------------------

    def save_incident_state(self, incident: IncidentRecord, bundle: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT INTO incidents_state
                   (incident_id, status, severity, source_bundle_id, bundle_json, incident_json, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (incident_id) DO UPDATE SET
                     status = excluded.status,
                     severity = excluded.severity,
                     source_bundle_id = excluded.source_bundle_id,
                     bundle_json = excluded.bundle_json,
                     incident_json = excluded.incident_json,
                     updated_at = excluded.updated_at""",
                (
                    incident.incident_id,
                    incident.status.value,
                    incident.severity.value,
                    incident.source_bundle_id,
                    json.dumps(bundle, default=str),
                    incident.model_dump_json(),
                    incident.created_at,
                    incident.updated_at,
                ),
            )
            self._conn.commit()
        if incident.timeline or incident.evidence_ledger or incident.rca or incident.remediation:
            self.save_investigation_memory(incident)

    def load_all_incidents(self) -> tuple[dict[str, IncidentRecord], dict[str, dict[str, Any]]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT incident_id, bundle_json, incident_json FROM incidents_state ORDER BY created_at DESC"
            ).fetchall()
        incidents: dict[str, IncidentRecord] = {}
        bundles: dict[str, dict[str, Any]] = {}
        for r in rows:
            try:
                inc = IncidentRecord.model_validate_json(r["incident_json"])
                bnd = json.loads(r["bundle_json"] or "{}")
                incidents[inc.incident_id] = inc
                bundles[inc.incident_id] = bnd
            except Exception:
                continue
        return incidents, bundles

    def incident_stamps(self) -> dict[str, str]:
        """incident_id -> updated_at for every stored incident (cheap; used to detect writes by other processes)."""
        with self._lock:
            rows = self._conn.execute("SELECT incident_id, updated_at FROM incidents_state").fetchall()
        return {r["incident_id"]: (r["updated_at"] or "") for r in rows}

    def load_incidents_by_ids(self, ids: list[str]) -> tuple[dict[str, IncidentRecord], dict[str, dict[str, Any]]]:
        incidents: dict[str, IncidentRecord] = {}
        bundles: dict[str, dict[str, Any]] = {}
        for iid in ids:
            with self._lock:
                r = self._conn.execute(
                    "SELECT bundle_json, incident_json FROM incidents_state WHERE incident_id = ?", (iid,)
                ).fetchone()
            if not r:
                continue
            try:
                incidents[iid] = IncidentRecord.model_validate_json(r["incident_json"])
                bundles[iid] = json.loads(r["bundle_json"] or "{}")
            except Exception:
                continue
        return incidents, bundles

    def save_config(self, cfg: PlatformConfig) -> None:
        self._kv_set("platform_config", cfg.model_dump())

    def load_config(self) -> Optional[PlatformConfig]:
        data = self._kv_get("platform_config")
        return PlatformConfig(**data) if data else None

    def save_connector(self, conn_cfg: ConnectorConfig) -> None:
        with self._lock:
            existing = self._kv_get("connectors_map") or {}
            existing[conn_cfg.connector_id] = conn_cfg.model_dump()
            self._kv_set("connectors_map", existing)

    def load_connectors(self) -> dict[str, ConnectorConfig]:
        raw = self._kv_get("connectors_map") or {}
        out: dict[str, ConnectorConfig] = {}
        for k, v in raw.items():
            try:
                out[k] = ConnectorConfig(**v)
            except Exception:
                continue
        return out

    def append_audit(self, entry: AuditEntry) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO audit_entries (audit_id, timestamp, incident_id, category, entry_json)
                   VALUES (?, ?, ?, ?, ?)""",
                (entry.audit_id, entry.timestamp, entry.incident_id, entry.category, entry.model_dump_json()),
            )
            self._conn.commit()

    def load_audit(self, limit: int = 1000) -> list[AuditEntry]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT entry_json FROM audit_entries ORDER BY timestamp DESC LIMIT ?",
                (limit,),
            ).fetchall()
        out: list[AuditEntry] = []
        for r in rows:
            try:
                out.append(AuditEntry.model_validate_json(r["entry_json"]))
            except Exception:
                continue
        return out

    def save_evaluation(self, ev: EvaluationResult) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT OR REPLACE INTO evaluations (eval_id, evaluated_at, eval_json) VALUES (?, ?, ?)",
                (ev.eval_id, ev.evaluated_at, ev.model_dump_json()),
            )
            self._conn.commit()

    def load_evaluations(self, limit: int = 200) -> list[EvaluationResult]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT eval_json FROM evaluations ORDER BY evaluated_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        out: list[EvaluationResult] = []
        for r in rows:
            try:
                out.append(EvaluationResult.model_validate_json(r["eval_json"]))
            except Exception:
                continue
        return out

    # ------------------------------------------------------------------
    # Cloud Webhook Alert Events (Aurora ingest.py persistence)
    # ------------------------------------------------------------------

    def find_webhook_event(self, source: str, dedupe_key: str) -> Optional[CloudAlertEvent]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM webhook_alert_events WHERE source = ? AND dedupe_key = ?",
                (source, dedupe_key),
            ).fetchone()
        return self._row_to_alert_event(row) if row else None

    def has_closing_webhook_after(self, source: str, external_id: str, occurred_at: str) -> bool:
        with self._lock:
            row = self._conn.execute(
                """SELECT 1 FROM webhook_alert_events
                   WHERE source = ? AND external_id = ? AND state = 'closed' AND occurred_at >= ?
                   LIMIT 1""",
                (source, external_id, occurred_at),
            ).fetchone()
        return row is not None

    def find_incident_id_for_external_alert(self, source: str, external_id: str) -> Optional[str]:
        with self._lock:
            row = self._conn.execute(
                """SELECT incident_id FROM webhook_alert_events
                   WHERE source = ? AND external_id = ? AND state = 'open' AND incident_id IS NOT NULL
                   ORDER BY id DESC LIMIT 1""",
                (source, external_id),
            ).fetchone()
        return str(row["incident_id"]) if row and row["incident_id"] else None

    def store_webhook_event(self, ev: CloudAlertEvent, payload: dict[str, Any]) -> bool:
        with self._lock:
            try:
                self._conn.execute(
                    """INSERT INTO webhook_alert_events
                       (event_id, source, external_id, dedupe_key, state, title, service, severity,
                        cloud_provider, account_or_project, region, resource_id, outcome, incident_id,
                        occurred_at, received_at, metadata_json, payload_json)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        ev.event_id,
                        ev.source,
                        ev.external_id,
                        ev.dedupe_key,
                        ev.state,
                        ev.title,
                        ev.service,
                        ev.severity,
                        ev.cloud_provider,
                        ev.account_or_project,
                        ev.region,
                        ev.resource_id,
                        ev.outcome,
                        ev.incident_id,
                        ev.occurred_at,
                        ev.received_at,
                        json.dumps(ev.metadata, default=str),
                        json.dumps(payload, default=str),
                    ),
                )
                self._conn.commit()
                return True
            except sqlite3.IntegrityError:
                return False

    def list_webhook_events(self, limit: int = 100) -> list[CloudAlertEvent]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM webhook_alert_events ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [self._row_to_alert_event(r) for r in rows]

    @staticmethod
    def _row_to_alert_event(row: sqlite3.Row) -> CloudAlertEvent:
        return CloudAlertEvent(
            event_id=row["event_id"],
            source=row["source"],
            external_id=row["external_id"],
            dedupe_key=row["dedupe_key"],
            state=row["state"],
            title=row["title"],
            service=row["service"],
            severity=row["severity"],
            cloud_provider=row["cloud_provider"],
            account_or_project=row["account_or_project"],
            region=row["region"],
            resource_id=row["resource_id"],
            occurred_at=row["occurred_at"],
            received_at=row["received_at"],
            outcome=row["outcome"],
            incident_id=row["incident_id"],
            metadata=json.loads(row["metadata_json"] or "{}"),
        )

    # ------------------------------------------------------------------
    # Tickets, Notifications, Hook Policies
    # ------------------------------------------------------------------

    def save_ticket(self, ticket: RemediationTicketRecord) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO remediation_tickets
                   (ticket_id, incident_id, system, project_key, priority, status, summary, record_json, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    ticket.ticket_id,
                    ticket.incident_id,
                    ticket.system,
                    ticket.project_key,
                    ticket.priority,
                    ticket.status,
                    ticket.summary,
                    ticket.model_dump_json(),
                    ticket.created_at,
                    ticket.updated_at,
                ),
            )
            self._conn.commit()

    def list_tickets(self, incident_id: Optional[str] = None) -> list[RemediationTicketRecord]:
        with self._lock:
            if incident_id:
                rows = self._conn.execute(
                    "SELECT record_json FROM remediation_tickets WHERE incident_id = ? ORDER BY created_at DESC",
                    (incident_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT record_json FROM remediation_tickets ORDER BY created_at DESC"
                ).fetchall()
        return [RemediationTicketRecord.model_validate_json(r["record_json"]) for r in rows]

    def save_notification(self, notif: TeamNotificationRecord) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO team_notifications
                   (notification_id, incident_id, platform, channel, record_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (
                    notif.notification_id,
                    notif.incident_id,
                    notif.platform,
                    notif.channel,
                    notif.model_dump_json(),
                    notif.created_at,
                ),
            )
            self._conn.commit()

    def list_notifications(self, incident_id: Optional[str] = None) -> list[TeamNotificationRecord]:
        with self._lock:
            if incident_id:
                rows = self._conn.execute(
                    "SELECT record_json FROM team_notifications WHERE incident_id = ? ORDER BY created_at DESC",
                    (incident_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT record_json FROM team_notifications ORDER BY created_at DESC"
                ).fetchall()
        return [TeamNotificationRecord.model_validate_json(r["record_json"]) for r in rows]

    def save_hook_rule(self, rule: HookRule) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO hook_policies
                   (rule_id, hook_type, priority, enabled, rule_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (
                    rule.rule_id,
                    rule.hook_type,
                    rule.priority,
                    1 if rule.enabled else 0,
                    rule.model_dump_json(),
                    rule.created_at,
                ),
            )
            self._conn.commit()

    def delete_hook_rule(self, rule_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM hook_policies WHERE rule_id = ?", (rule_id,))
            self._conn.commit()
            return cur.rowcount > 0

    def list_hook_rules(self) -> list[HookRule]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT rule_json FROM hook_policies ORDER BY priority ASC, created_at ASC"
            ).fetchall()
        return [HookRule.model_validate_json(r["rule_json"]) for r in rows]

    def append_hook_execution(self, rec: HookExecutionLog) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO hook_executions
                   (execution_id, incident_id, rule_id, timestamp, record_json)
                   VALUES (?, ?, ?, ?, ?)""",
                (rec.execution_id, rec.incident_id, rec.rule_id, rec.timestamp, rec.model_dump_json()),
            )
            self._conn.commit()

    def list_hook_executions(self, incident_id: Optional[str] = None, limit: int = 200) -> list[HookExecutionLog]:
        with self._lock:
            if incident_id:
                rows = self._conn.execute(
                    "SELECT record_json FROM hook_executions WHERE incident_id = ? ORDER BY timestamp DESC LIMIT ?",
                    (incident_id, limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT record_json FROM hook_executions ORDER BY timestamp DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        return [HookExecutionLog.model_validate_json(r["record_json"]) for r in rows]

    def _kv_set(self, key: str, value: Any) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO platform_kv (key, value_json, updated_at)
                   VALUES (?, ?, ?)""",
                (key, json.dumps(value, default=str), utc_now_iso()),
            )
            self._conn.commit()

    def _kv_get(self, key: str) -> Any:
        with self._lock:
            row = self._conn.execute("SELECT value_json FROM platform_kv WHERE key = ?", (key,)).fetchone()
        if not row:
            return None
        return json.loads(row["value_json"])
