from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from pathlib import Path
from typing import Any, Optional

from backend.models import (
    AgentEvent,
    ApprovalDecisionRecord,
    AuditEntry,
    EvidenceItem,
    Hypothesis,
    IncidentRecord,
    RemediationRecommendation,
    RootCauseAnalysis,
    utc_now_iso,
)


class SqliteMemoryRepository:
    """
    SQLite repository implementing the normalized 13-table NIRNAY domain schema
    plus isolated workflow checkpoints for local/test parity with PostgreSQL/Supabase.
    """

    backend_name = "sqlite"

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute("PRAGMA synchronous=NORMAL;")
            cur.executescript(
                """
                CREATE TABLE IF NOT EXISTS incidents (
                    incident_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    status TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    failure_class_id TEXT NOT NULL DEFAULT 'unclassified',
                    first_affected_component TEXT NOT NULL DEFAULT 'unknown',
                    source_bundle_id TEXT,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS evidence (
                    incident_id TEXT NOT NULL,
                    evidence_id TEXT NOT NULL,
                    source_name TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    source_ref TEXT NOT NULL,
                    source_locator TEXT NOT NULL DEFAULT '{}',
                    component TEXT NOT NULL DEFAULT 'unknown',
                    event_time TEXT NOT NULL,
                    ingested_at TEXT NOT NULL,
                    content TEXT NOT NULL,
                    content_hash TEXT NOT NULL,
                    trust_level TEXT NOT NULL DEFAULT 'untrusted_external_data',
                    occurrence_count INTEGER NOT NULL DEFAULT 1,
                    prompt_injection_detected INTEGER NOT NULL DEFAULT 0,
                    redacted_count INTEGER NOT NULL DEFAULT 0,
                    relevance_score REAL NOT NULL DEFAULT 0.7,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    PRIMARY KEY (incident_id, evidence_id)
                );

                CREATE TABLE IF NOT EXISTS evidence_chunks (
                    chunk_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    evidence_id TEXT NOT NULL,
                    component TEXT NOT NULL DEFAULT 'unknown',
                    source_type TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS components (
                    incident_id TEXT NOT NULL,
                    component_name TEXT NOT NULL,
                    component_type TEXT NOT NULL DEFAULT 'service',
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    PRIMARY KEY (incident_id, component_name)
                );

                CREATE TABLE IF NOT EXISTS dependencies (
                    incident_id TEXT NOT NULL,
                    upstream TEXT NOT NULL,
                    downstream TEXT NOT NULL,
                    relationship TEXT NOT NULL DEFAULT 'feeds',
                    PRIMARY KEY (incident_id, upstream, downstream, relationship)
                );

                CREATE TABLE IF NOT EXISTS hypotheses (
                    incident_id TEXT NOT NULL,
                    hypothesis_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    suspected_component TEXT NOT NULL,
                    failure_class_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    challenger_notes TEXT NOT NULL DEFAULT '[]',
                    verifier_notes TEXT NOT NULL DEFAULT '[]',
                    supporting_evidence_ids TEXT NOT NULL DEFAULT '[]',
                    contradicting_evidence_ids TEXT NOT NULL DEFAULT '[]',
                    created_at_loop INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (incident_id, hypothesis_id)
                );

                CREATE TABLE IF NOT EXISTS hypothesis_evidence (
                    incident_id TEXT NOT NULL,
                    hypothesis_id TEXT NOT NULL,
                    evidence_id TEXT NOT NULL,
                    relation TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (incident_id, hypothesis_id, evidence_id, relation)
                );

                CREATE TABLE IF NOT EXISTS investigation_state (
                    incident_id TEXT PRIMARY KEY,
                    current_agent TEXT NOT NULL,
                    current_loop INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL,
                    confidence REAL NOT NULL DEFAULT 0.0,
                    evidence_coverage REAL NOT NULL DEFAULT 0.0,
                    missing_evidence TEXT NOT NULL DEFAULT '[]',
                    summary_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS agent_events (
                    event_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    agent TEXT NOT NULL,
                    phase TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    message TEXT NOT NULL,
                    loop_number INTEGER NOT NULL DEFAULT 1,
                    details_json TEXT NOT NULL DEFAULT '{}',
                    timestamp TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS rca_reports (
                    incident_id TEXT PRIMARY KEY,
                    root_cause_component TEXT NOT NULL,
                    failure_class_id TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    uncertainty_level TEXT NOT NULL,
                    report_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS remediation_proposals (
                    incident_id TEXT PRIMARY KEY,
                    fix_type TEXT NOT NULL,
                    applied INTEGER NOT NULL DEFAULT 0,
                    proposal_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS approval_records (
                    decision_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    decision TEXT NOT NULL,
                    reviewer TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    execution_performed INTEGER NOT NULL DEFAULT 0,
                    timestamp TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audit_records (
                    audit_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    category TEXT NOT NULL,
                    action TEXT NOT NULL,
                    status TEXT NOT NULL,
                    details_json TEXT NOT NULL DEFAULT '{}',
                    timestamp TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS nirnay_workflow_checkpoints (
                    incident_id TEXT PRIMARY KEY,
                    active_stage TEXT NOT NULL,
                    loop_number INTEGER NOT NULL DEFAULT 1,
                    state_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    def health_check(self) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT COUNT(*) AS cnt FROM incidents").fetchone()
        return {"backend": "sqlite", "ok": True, "incidents_count": int(row["cnt"])}

    def save_incident(self, incident: IncidentRecord, bundle_metadata: dict[str, Any] | None = None) -> None:
        meta = bundle_metadata or {}
        with self._lock:
            self._conn.execute(
                """INSERT INTO incidents
                   (incident_id, title, status, severity, failure_class_id, first_affected_component,
                    source_bundle_id, metadata_json, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(incident_id) DO UPDATE SET
                     title = excluded.title,
                     status = excluded.status,
                     severity = excluded.severity,
                     failure_class_id = excluded.failure_class_id,
                     first_affected_component = excluded.first_affected_component,
                     source_bundle_id = excluded.source_bundle_id,
                     metadata_json = excluded.metadata_json,
                     updated_at = excluded.updated_at""",
                (
                    incident.incident_id,
                    incident.title,
                    incident.status.value,
                    incident.severity.value,
                    incident.failure_class_id,
                    incident.first_affected_component,
                    incident.source_bundle_id,
                    json.dumps(meta, default=str),
                    incident.created_at,
                    incident.updated_at,
                ),
            )
            self._conn.commit()

    def get_incident(self, incident_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM incidents WHERE incident_id = ?", (incident_id,)).fetchone()
        if not row:
            return None
        return {
            "incident_id": row["incident_id"],
            "title": row["title"],
            "status": row["status"],
            "severity": row["severity"],
            "failure_class_id": row["failure_class_id"],
            "first_affected_component": row["first_affected_component"],
            "source_bundle_id": row["source_bundle_id"],
            "metadata": json.loads(row["metadata_json"] or "{}"),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def save_evidence(self, incident_id: str, items: list[EvidenceItem]) -> None:
        now = utc_now_iso()
        with self._lock:
            for item in items:
                meta = {
                    "title": item.title,
                    "redacted_types": item.redacted_types,
                    "injection_notes": item.injection_notes,
                }
                self._conn.execute(
                    """INSERT INTO evidence
                       (incident_id, evidence_id, source_name, source_type, source_ref, source_locator,
                        component, event_time, ingested_at, content, content_hash, trust_level,
                        occurrence_count, prompt_injection_detected, redacted_count, relevance_score, metadata_json)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                       ON CONFLICT(incident_id, evidence_id) DO UPDATE SET
                         content = excluded.content,
                         occurrence_count = excluded.occurrence_count,
                         source_locator = excluded.source_locator,
                         metadata_json = excluded.metadata_json""",
                    (
                        incident_id,
                        item.evidence_id,
                        item.source_ref.split("/")[0] if "/" in item.source_ref else item.source_type,
                        item.source_type,
                        item.source_ref,
                        json.dumps(item.source_locator or {"source_ref": item.source_ref}, default=str),
                        item.component or "unknown",
                        item.timestamp,
                        now,
                        item.content,
                        f"sha256:{item.sha256_prefix}",
                        item.trust_level,
                        item.occurrence_count,
                        1 if item.prompt_injection_detected else 0,
                        item.redacted_count,
                        item.relevance_score,
                        json.dumps(meta, default=str),
                    ),
                )
                self._conn.execute(
                    """INSERT OR REPLACE INTO evidence_chunks
                       (chunk_id, incident_id, evidence_id, component, source_type, content, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    (
                        f"{incident_id}:{item.evidence_id}",
                        incident_id,
                        item.evidence_id,
                        item.component or "unknown",
                        item.source_type,
                        f"{item.title}\n{item.content}",
                        now,
                    ),
                )
            self._conn.commit()

    def get_incident_evidence(self, incident_id: str) -> list[EvidenceItem]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM evidence WHERE incident_id = ? ORDER BY rowid ASC",
                (incident_id,),
            ).fetchall()
        out: list[EvidenceItem] = []
        for r in rows:
            meta = json.loads(r["metadata_json"] or "{}")
            out.append(
                EvidenceItem(
                    evidence_id=r["evidence_id"],
                    source_type=r["source_type"],
                    source_ref=r["source_ref"],
                    source_locator=json.loads(r["source_locator"] or "{}"),
                    timestamp=r["event_time"],
                    title=meta.get("title") or r["source_ref"],
                    content=r["content"],
                    redacted_count=int(r["redacted_count"]),
                    redacted_types=meta.get("redacted_types") or [],
                    prompt_injection_detected=bool(r["prompt_injection_detected"]),
                    injection_notes=meta.get("injection_notes") or [],
                    component=r["component"],
                    relevance_score=float(r["relevance_score"]),
                    sha256_prefix=str(r["content_hash"]).replace("sha256:", ""),
                    occurrence_count=int(r["occurrence_count"]),
                )
            )
        return out

    def search_evidence(
        self,
        incident_id: str,
        query: str = "",
        filters: dict[str, Any] | None = None,
        limit: int = 20,
    ) -> list[EvidenceItem]:
        flt = filters or {}
        items = self.get_incident_evidence(incident_id)
        comp = str(flt.get("component") or "").lower().strip()
        stype = str(flt.get("source_type") or "").lower().strip()
        terms = [t.lower() for t in query.split() if len(t) > 1]
        scored: list[tuple[int, EvidenceItem]] = []
        for ev in items:
            if comp and comp not in ev.component.lower() and comp not in ev.content.lower():
                continue
            if stype and ev.source_type.lower() != stype:
                continue
            hay = f"{ev.title} {ev.component} {ev.source_type} {ev.content}".lower()
            score = sum(1 for t in terms if t in hay)
            if not terms or score > 0:
                scored.append((score, ev))
        scored.sort(key=lambda x: x[0], reverse=True)
        return [ev for _, ev in scored[:limit]]

    def save_dependencies(self, incident_id: str, deps: list[dict[str, Any]]) -> None:
        with self._lock:
            for d in deps:
                u = str(d.get("upstream", "")).strip()
                v = str(d.get("downstream", "")).strip()
                rel = str(d.get("relationship", "feeds")).strip() or "feeds"
                if not u or not v:
                    continue
                for comp_name in (u, v):
                    self._conn.execute(
                        "INSERT OR IGNORE INTO components (incident_id, component_name, component_type, metadata_json) VALUES (?, ?, 'service', '{}')",
                        (incident_id, comp_name),
                    )
                self._conn.execute(
                    "INSERT OR IGNORE INTO dependencies (incident_id, upstream, downstream, relationship) VALUES (?, ?, ?, ?)",
                    (incident_id, u, v, rel),
                )
            self._conn.commit()

    def get_incident_dependencies(self, incident_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT upstream, downstream, relationship FROM dependencies WHERE incident_id = ?",
                (incident_id,),
            ).fetchall()
        return [{"upstream": r["upstream"], "downstream": r["downstream"], "relationship": r["relationship"]} for r in rows]

    def save_hypothesis(self, incident_id: str, hypothesis: Hypothesis) -> None:
        now = utc_now_iso()
        with self._lock:
            self._conn.execute(
                """INSERT INTO hypotheses
                   (incident_id, hypothesis_id, title, description, suspected_component, failure_class_id,
                    status, confidence, challenger_notes, verifier_notes, supporting_evidence_ids,
                    contradicting_evidence_ids, created_at_loop, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(incident_id, hypothesis_id) DO UPDATE SET
                     title = excluded.title,
                     description = excluded.description,
                     status = excluded.status,
                     confidence = excluded.confidence,
                     challenger_notes = excluded.challenger_notes,
                     verifier_notes = excluded.verifier_notes,
                     supporting_evidence_ids = excluded.supporting_evidence_ids,
                     contradicting_evidence_ids = excluded.contradicting_evidence_ids,
                     updated_at = excluded.updated_at""",
                (
                    incident_id,
                    hypothesis.hypothesis_id,
                    hypothesis.title,
                    hypothesis.description,
                    hypothesis.suspected_component,
                    hypothesis.failure_class_id,
                    hypothesis.status,
                    hypothesis.confidence,
                    json.dumps(hypothesis.challenger_notes),
                    json.dumps(hypothesis.verifier_notes),
                    json.dumps(hypothesis.supporting_evidence_ids),
                    json.dumps(hypothesis.contradicting_evidence_ids),
                    hypothesis.created_at_loop,
                    now,
                ),
            )
            self._conn.commit()
        for eid in hypothesis.supporting_evidence_ids:
            self.link_hypothesis_evidence(incident_id, hypothesis.hypothesis_id, eid, "supports")
        for eid in hypothesis.contradicting_evidence_ids:
            self.link_hypothesis_evidence(incident_id, hypothesis.hypothesis_id, eid, "contradicts")

    def get_hypotheses(self, incident_id: str) -> list[Hypothesis]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM hypotheses WHERE incident_id = ? ORDER BY confidence DESC",
                (incident_id,),
            ).fetchall()
        return [
            Hypothesis(
                hypothesis_id=r["hypothesis_id"],
                title=r["title"],
                description=r["description"],
                suspected_component=r["suspected_component"],
                failure_class_id=r["failure_class_id"],
                status=r["status"],
                confidence=float(r["confidence"]),
                supporting_evidence_ids=json.loads(r["supporting_evidence_ids"] or "[]"),
                contradicting_evidence_ids=json.loads(r["contradicting_evidence_ids"] or "[]"),
                challenger_notes=json.loads(r["challenger_notes"] or "[]"),
                verifier_notes=json.loads(r["verifier_notes"] or "[]"),
                created_at_loop=int(r["created_at_loop"]),
            )
            for r in rows
        ]

    def link_hypothesis_evidence(self, incident_id: str, hypothesis_id: str, evidence_id: str, relation: str) -> None:
        rel = "contradicts" if relation == "contradicts" else "supports"
        with self._lock:
            self._conn.execute(
                """INSERT OR IGNORE INTO hypothesis_evidence
                   (incident_id, hypothesis_id, evidence_id, relation, created_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (incident_id, hypothesis_id, evidence_id, rel, utc_now_iso()),
            )
            self._conn.commit()

    def get_hypothesis_links(self, incident_id: str) -> list[dict[str, str]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT hypothesis_id, evidence_id, relation FROM hypothesis_evidence WHERE incident_id = ?",
                (incident_id,),
            ).fetchall()
        return [{"hypothesis_id": r["hypothesis_id"], "evidence_id": r["evidence_id"], "relation": r["relation"]} for r in rows]

    def save_investigation_state(self, incident_id: str, state: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT INTO investigation_state
                   (incident_id, current_agent, current_loop, status, confidence, evidence_coverage,
                    missing_evidence, summary_json, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(incident_id) DO UPDATE SET
                     current_agent = excluded.current_agent,
                     current_loop = excluded.current_loop,
                     status = excluded.status,
                     confidence = excluded.confidence,
                     evidence_coverage = excluded.evidence_coverage,
                     missing_evidence = excluded.missing_evidence,
                     summary_json = excluded.summary_json,
                     updated_at = excluded.updated_at""",
                (
                    incident_id,
                    str(state.get("current_agent") or "DetectionAgent"),
                    int(state.get("current_loop") or 1),
                    str(state.get("status") or "QUEUED"),
                    float(state.get("confidence") or 0.0),
                    float(state.get("evidence_coverage") or 0.0),
                    json.dumps(state.get("missing_evidence") or []),
                    json.dumps(state, default=str),
                    utc_now_iso(),
                ),
            )
            self._conn.commit()

    def get_investigation_state(self, incident_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM investigation_state WHERE incident_id = ?",
                (incident_id,),
            ).fetchone()
        if not row:
            return None
        out = json.loads(row["summary_json"] or "{}")
        out.update(
            {
                "incident_id": row["incident_id"],
                "current_agent": row["current_agent"],
                "current_loop": int(row["current_loop"]),
                "status": row["status"],
                "confidence": float(row["confidence"]),
                "evidence_coverage": float(row["evidence_coverage"]),
                "missing_evidence": json.loads(row["missing_evidence"] or "[]"),
                "updated_at": row["updated_at"],
            }
        )
        return out

    def record_agent_event(self, incident_id: str, event: AgentEvent) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO agent_events
                   (event_id, incident_id, agent, phase, event_type, message, loop_number, details_json, timestamp)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    event.event_id,
                    incident_id,
                    event.agent,
                    event.phase,
                    event.event_type,
                    event.message,
                    event.loop_number,
                    json.dumps(event.details, default=str),
                    event.timestamp,
                ),
            )
            self._conn.commit()

    def get_agent_events(self, incident_id: str) -> list[AgentEvent]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM agent_events WHERE incident_id = ? ORDER BY timestamp ASC",
                (incident_id,),
            ).fetchall()
        return [
            AgentEvent(
                event_id=r["event_id"],
                timestamp=r["timestamp"],
                incident_id=r["incident_id"],
                agent=r["agent"],
                phase=r["phase"],
                event_type=r["event_type"],
                message=r["message"],
                loop_number=int(r["loop_number"]),
                details=json.loads(r["details_json"] or "{}"),
            )
            for r in rows
        ]

    def save_rca_report(self, incident_id: str, rca: RootCauseAnalysis) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO rca_reports
                   (incident_id, root_cause_component, failure_class_id, confidence, uncertainty_level, report_json, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    incident_id,
                    rca.root_cause_component,
                    rca.failure_class_id,
                    rca.confidence,
                    rca.uncertainty_level,
                    rca.model_dump_json(),
                    utc_now_iso(),
                ),
            )
            self._conn.commit()

    def get_rca_report(self, incident_id: str) -> Optional[RootCauseAnalysis]:
        with self._lock:
            row = self._conn.execute("SELECT report_json FROM rca_reports WHERE incident_id = ?", (incident_id,)).fetchone()
        return RootCauseAnalysis.model_validate_json(row["report_json"]) if row else None

    def save_remediation_proposal(self, incident_id: str, remediation: RemediationRecommendation) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO remediation_proposals
                   (incident_id, fix_type, applied, proposal_json, updated_at)
                   VALUES (?, ?, 0, ?, ?)""",
                (incident_id, remediation.fix_type, remediation.model_dump_json(), utc_now_iso()),
            )
            self._conn.commit()

    def save_approval_record(self, incident_id: str, decision: ApprovalDecisionRecord) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO approval_records
                   (decision_id, incident_id, decision, reviewer, notes, execution_performed, timestamp)
                   VALUES (?, ?, ?, ?, ?, 0, ?)""",
                (
                    decision.decision_id,
                    incident_id,
                    decision.decision.value,
                    decision.reviewer,
                    decision.notes,
                    decision.timestamp,
                ),
            )
            self._conn.commit()

    def save_audit_record(self, entry: AuditEntry) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO audit_records
                   (audit_id, incident_id, actor, category, action, status, details_json, timestamp)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    entry.audit_id or f"AUD-{uuid.uuid4().hex[:8]}",
                    entry.incident_id,
                    entry.actor,
                    entry.category,
                    entry.action,
                    entry.status,
                    json.dumps(entry.details, default=str),
                    entry.timestamp,
                ),
            )
            self._conn.commit()

    def save_checkpoint(self, incident_id: str, stage: str, loop_number: int, state: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO nirnay_workflow_checkpoints
                   (incident_id, active_stage, loop_number, state_json, updated_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (incident_id, stage, loop_number, json.dumps(state, default=str), utc_now_iso()),
            )
            self._conn.commit()

    def load_checkpoint(self, incident_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM nirnay_workflow_checkpoints WHERE incident_id = ?",
                (incident_id,),
            ).fetchone()
        if not row:
            return None
        return {
            "incident_id": row["incident_id"],
            "active_stage": row["active_stage"],
            "loop_number": int(row["loop_number"]),
            "state": json.loads(row["state_json"] or "{}"),
            "updated_at": row["updated_at"],
        }
