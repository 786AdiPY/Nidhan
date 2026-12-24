from __future__ import annotations

import json
import os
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
from backend.repositories.base import PersistenceConnectionError


class PostgresSupabaseRepository:
    """
    Supabase / PostgreSQL repository implementing the exact same IncidentMemoryRepository
    interface as SqliteMemoryRepository.

    Supports Supabase PostgREST (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) or
    direct PostgreSQL (`DATABASE_URL` / `POSTGRES_URL` with psycopg/psycopg2 if installed).
    Never silently suppresses connection or write failures.
    """

    backend_name = "postgres_supabase"

    def __init__(
        self,
        *,
        supabase_url: str | None = None,
        supabase_key: str | None = None,
        database_url: str | None = None,
        client_override: Any = None,
    ) -> None:
        self.supabase_url = (supabase_url or os.getenv("SUPABASE_URL") or "").strip()
        self.supabase_key = (
            supabase_key
            or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
            or os.getenv("SUPABASE_KEY")
            or ""
        ).strip()
        self.database_url = (database_url or os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or "").strip()
        self._sb = client_override
        self._pg_conn = None

        if self._sb is None and self.supabase_url and self.supabase_key:
            try:
                from supabase import create_client  # type: ignore

                self._sb = create_client(self.supabase_url, self.supabase_key)
            except Exception as exc:
                raise PersistenceConnectionError(f"Failed to initialize Supabase client: {exc}") from exc

        if self._sb is None and self.database_url:
            self._pg_conn = self._connect_pg(self.database_url)
            self._apply_migrations()

        if self._sb is None and self._pg_conn is None:
            raise PersistenceConnectionError(
                "Supabase/PostgreSQL credentials missing (set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or DATABASE_URL)."
            )

    def _apply_migrations(self) -> None:
        """Create the memory tables on first connect. The migration is idempotent (IF NOT EXISTS throughout)."""
        from pathlib import Path

        sql_path = Path(__file__).resolve().parent.parent / "migrations" / "001_nirnay_postgres.sql"
        try:
            with self._pg_conn.cursor() as cur:
                cur.execute(sql_path.read_text(encoding="utf-8"))
            self._pg_conn.commit()
        except Exception as exc:
            try:
                self._pg_conn.rollback()
            except Exception:
                pass
            raise PersistenceConnectionError(f"Could not apply the Postgres migration {sql_path.name}: {exc}") from exc

    @staticmethod
    def _connect_pg(dsn: str) -> Any:
        try:
            import psycopg  # type: ignore

            # autocommit: a failed statement can never leave the shared connection in an aborted transaction,
            # and no idle transaction is held open on the pooler. prepare_threshold=None: the Supabase
            # transaction pooler does not support server-side prepared statements.
            from backend.pg_compat import normalize_dsn

            return psycopg.connect(normalize_dsn(dsn), autocommit=True, prepare_threshold=None, connect_timeout=15)
        except ImportError:
            pass
        try:
            import psycopg2  # type: ignore

            conn = psycopg2.connect(dsn)
            conn.autocommit = True
            return conn
        except ImportError as exc:
            raise PersistenceConnectionError(
                "DATABASE_URL set but neither psycopg nor psycopg2 is installed; use SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or install psycopg."
            ) from exc

    def _sb_upsert(self, table: str, rows: list[dict[str, Any]] | dict[str, Any], on_conflict: str) -> None:
        assert self._sb is not None
        try:
            self._sb.table(table).upsert(rows, on_conflict=on_conflict).execute()
        except Exception as exc:
            raise PersistenceConnectionError(f"Supabase write failed on '{table}': {exc}") from exc

    def _sb_select(self, table: str, filters: dict[str, Any]) -> list[dict[str, Any]]:
        assert self._sb is not None
        try:
            q = self._sb.table(table).select("*")
            for k, v in filters.items():
                q = q.eq(k, v)
            resp = q.execute()
            return list(resp.data or [])
        except Exception as exc:
            raise PersistenceConnectionError(f"Supabase read failed on '{table}': {exc}") from exc

    def health_check(self) -> dict[str, Any]:
        if self._sb is not None:
            try:
                self._sb.table("incidents").select("incident_id").limit(1).execute()
                return {"backend": "supabase", "ok": True}
            except Exception as exc:
                raise PersistenceConnectionError(f"Supabase health check failed: {exc}") from exc
        assert self._pg_conn is not None
        try:
            with self._pg_conn.cursor() as cur:
                cur.execute("SELECT 1")
            return {"backend": "postgres", "ok": True}
        except Exception as exc:
            raise PersistenceConnectionError(f"PostgreSQL health check failed: {exc}") from exc

    def save_incident(self, incident: IncidentRecord, bundle_metadata: dict[str, Any] | None = None) -> None:
        row = {
            "incident_id": incident.incident_id,
            "title": incident.title,
            "status": incident.status.value,
            "severity": incident.severity.value,
            "failure_class_id": incident.failure_class_id,
            "first_affected_component": incident.first_affected_component,
            "source_bundle_id": incident.source_bundle_id,
            "metadata_json": bundle_metadata or {},
            "created_at": incident.created_at,
            "updated_at": incident.updated_at,
        }
        if self._sb is not None:
            self._sb_upsert("incidents", row, "incident_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO incidents (incident_id, title, status, severity, failure_class_id,
                   first_affected_component, source_bundle_id, metadata_json, created_at, updated_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s)
                   ON CONFLICT (incident_id) DO UPDATE SET
                     title=EXCLUDED.title, status=EXCLUDED.status, severity=EXCLUDED.severity,
                     failure_class_id=EXCLUDED.failure_class_id,
                     first_affected_component=EXCLUDED.first_affected_component,
                     metadata_json=EXCLUDED.metadata_json, updated_at=EXCLUDED.updated_at""",
                (
                    row["incident_id"], row["title"], row["status"], row["severity"], row["failure_class_id"],
                    row["first_affected_component"], row["source_bundle_id"], json.dumps(row["metadata_json"], default=str),
                    row["created_at"], row["updated_at"],
                ),
            )
            self._pg_conn.commit()

    def get_incident(self, incident_id: str) -> Optional[dict[str, Any]]:
        if self._sb is not None:
            rows = self._sb_select("incidents", {"incident_id": incident_id})
            if not rows:
                return None
            r = dict(rows[0])
            r["metadata"] = r.pop("metadata_json", {}) or {}
            return r
        with self._pg_conn.cursor() as cur:
            cur.execute(
                "SELECT incident_id, title, status, severity, failure_class_id, first_affected_component, source_bundle_id, metadata_json, created_at, updated_at FROM incidents WHERE incident_id = %s",
                (incident_id,),
            )
            r = cur.fetchone()
            if not r:
                return None
            return {
                "incident_id": r[0], "title": r[1], "status": r[2], "severity": r[3],
                "failure_class_id": r[4], "first_affected_component": r[5], "source_bundle_id": r[6],
                "metadata": r[7] or {}, "created_at": str(r[8]), "updated_at": str(r[9]),
            }

    def save_evidence(self, incident_id: str, items: list[EvidenceItem]) -> None:
        if not items:
            return
        now = utc_now_iso()
        if self._sb is not None:
            ev_rows = []
            chunk_rows = []
            for item in items:
                ev_rows.append(
                    {
                        "incident_id": incident_id,
                        "evidence_id": item.evidence_id,
                        "source_name": item.source_ref.split("/")[0] if "/" in item.source_ref else item.source_type,
                        "source_type": item.source_type,
                        "source_ref": item.source_ref,
                        "source_locator": item.source_locator or {"source_ref": item.source_ref},
                        "component": item.component or "unknown",
                        "event_time": item.timestamp,
                        "ingested_at": now,
                        "content": item.content,
                        "content_hash": f"sha256:{item.sha256_prefix}",
                        "trust_level": item.trust_level,
                        "occurrence_count": item.occurrence_count,
                        "prompt_injection_detected": item.prompt_injection_detected,
                        "redacted_count": item.redacted_count,
                        "relevance_score": item.relevance_score,
                        "metadata_json": {
                            "title": item.title,
                            "redacted_types": item.redacted_types,
                            "injection_notes": item.injection_notes,
                        },
                    }
                )
                chunk_rows.append(
                    {
                        "chunk_id": f"{incident_id}:{item.evidence_id}",
                        "incident_id": incident_id,
                        "evidence_id": item.evidence_id,
                        "component": item.component or "unknown",
                        "source_type": item.source_type,
                        "content": f"{item.title}\n{item.content}",
                    }
                )
            self._sb_upsert("evidence", ev_rows, "incident_id,evidence_id")
            self._sb_upsert("evidence_chunks", chunk_rows, "chunk_id")
            return

        with self._pg_conn.cursor() as cur:
            for item in items:
                cur.execute(
                    """INSERT INTO evidence (incident_id, evidence_id, source_name, source_type, source_ref,
                       source_locator, component, event_time, ingested_at, content, content_hash, trust_level,
                       occurrence_count, prompt_injection_detected, redacted_count, relevance_score, metadata_json)
                       VALUES (%s,%s,%s,%s,%s,%s::jsonb,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb)
                       ON CONFLICT (incident_id, evidence_id) DO UPDATE SET
                         content=EXCLUDED.content, occurrence_count=EXCLUDED.occurrence_count""",
                    (
                        incident_id, item.evidence_id, item.source_type, item.source_type, item.source_ref,
                        json.dumps(item.source_locator or {"source_ref": item.source_ref}, default=str),
                        item.component or "unknown", item.timestamp, now, item.content,
                        f"sha256:{item.sha256_prefix}", item.trust_level, item.occurrence_count,
                        item.prompt_injection_detected, item.redacted_count, item.relevance_score,
                        json.dumps({"title": item.title, "redacted_types": item.redacted_types, "injection_notes": item.injection_notes}),
                    ),
                )
                cur.execute(
                    """INSERT INTO evidence_chunks (chunk_id, incident_id, evidence_id, component, source_type, content)
                       VALUES (%s,%s,%s,%s,%s,%s)
                       ON CONFLICT (chunk_id) DO UPDATE SET content=EXCLUDED.content""",
                    (f"{incident_id}:{item.evidence_id}", incident_id, item.evidence_id, item.component or "unknown", item.source_type, f"{item.title}\n{item.content}"),
                )
            self._pg_conn.commit()

    def get_incident_evidence(self, incident_id: str) -> list[EvidenceItem]:
        if self._sb is not None:
            rows = self._sb_select("evidence", {"incident_id": incident_id})
        else:
            with self._pg_conn.cursor() as cur:
                cur.execute(
                    "SELECT evidence_id, source_type, source_ref, source_locator, event_time, content, redacted_count, prompt_injection_detected, component, relevance_score, content_hash, occurrence_count, metadata_json FROM evidence WHERE incident_id = %s",
                    (incident_id,),
                )
                cols = ["evidence_id", "source_type", "source_ref", "source_locator", "event_time", "content", "redacted_count", "prompt_injection_detected", "component", "relevance_score", "content_hash", "occurrence_count", "metadata_json"]
                rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        out: list[EvidenceItem] = []
        for r in rows:
            meta = r.get("metadata_json") or {}
            out.append(
                EvidenceItem(
                    evidence_id=r["evidence_id"],
                    source_type=r["source_type"],
                    source_ref=r["source_ref"],
                    source_locator=r.get("source_locator") or {},
                    timestamp=r["event_time"],
                    title=meta.get("title") or r["source_ref"],
                    content=r["content"],
                    redacted_count=int(r.get("redacted_count") or 0),
                    redacted_types=meta.get("redacted_types") or [],
                    prompt_injection_detected=bool(r.get("prompt_injection_detected")),
                    injection_notes=meta.get("injection_notes") or [],
                    component=r.get("component") or "unknown",
                    relevance_score=float(r.get("relevance_score") or 0.7),
                    sha256_prefix=str(r.get("content_hash") or "").replace("sha256:", ""),
                    occurrence_count=int(r.get("occurrence_count") or 1),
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
            sc = sum(1 for t in terms if t in hay)
            if not terms or sc > 0:
                scored.append((sc, ev))
        scored.sort(key=lambda x: x[0], reverse=True)
        return [ev for _, ev in scored[:limit]]

    def save_dependencies(self, incident_id: str, deps: list[dict[str, Any]]) -> None:
        comp_rows = []
        dep_rows = []
        seen_c = set()
        for d in deps:
            u = str(d.get("upstream", "")).strip()
            v = str(d.get("downstream", "")).strip()
            rel = str(d.get("relationship", "feeds")).strip() or "feeds"
            if not u or not v:
                continue
            for c in (u, v):
                if c not in seen_c:
                    seen_c.add(c)
                    comp_rows.append({"incident_id": incident_id, "component_name": c, "component_type": "service", "metadata_json": {}})
            dep_rows.append({"incident_id": incident_id, "upstream": u, "downstream": v, "relationship": rel})
        if self._sb is not None:
            if comp_rows:
                self._sb_upsert("components", comp_rows, "incident_id,component_name")
            if dep_rows:
                self._sb_upsert("dependencies", dep_rows, "incident_id,upstream,downstream,relationship")
            return
        with self._pg_conn.cursor() as cur:
            for c in comp_rows:
                cur.execute(
                    "INSERT INTO components (incident_id, component_name, component_type, metadata_json) VALUES (%s,%s,'service','{}'::jsonb) ON CONFLICT DO NOTHING",
                    (incident_id, c["component_name"]),
                )
            for d in dep_rows:
                cur.execute(
                    "INSERT INTO dependencies (incident_id, upstream, downstream, relationship) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                    (incident_id, d["upstream"], d["downstream"], d["relationship"]),
                )
            self._pg_conn.commit()

    def get_incident_dependencies(self, incident_id: str) -> list[dict[str, Any]]:
        if self._sb is not None:
            rows = self._sb_select("dependencies", {"incident_id": incident_id})
            return [{"upstream": r["upstream"], "downstream": r["downstream"], "relationship": r["relationship"]} for r in rows]
        with self._pg_conn.cursor() as cur:
            cur.execute("SELECT upstream, downstream, relationship FROM dependencies WHERE incident_id = %s", (incident_id,))
            return [{"upstream": r[0], "downstream": r[1], "relationship": r[2]} for r in cur.fetchall()]

    def save_hypothesis(self, incident_id: str, hypothesis: Hypothesis) -> None:
        row = {
            "incident_id": incident_id,
            "hypothesis_id": hypothesis.hypothesis_id,
            "title": hypothesis.title,
            "description": hypothesis.description,
            "suspected_component": hypothesis.suspected_component,
            "failure_class_id": hypothesis.failure_class_id,
            "status": hypothesis.status,
            "confidence": hypothesis.confidence,
            "challenger_notes": hypothesis.challenger_notes,
            "verifier_notes": hypothesis.verifier_notes,
            "created_at_loop": hypothesis.created_at_loop,
        }
        if self._sb is not None:
            self._sb_upsert("hypotheses", row, "incident_id,hypothesis_id")
        else:
            with self._pg_conn.cursor() as cur:
                cur.execute(
                    """INSERT INTO hypotheses (incident_id, hypothesis_id, title, description, suspected_component,
                       failure_class_id, status, confidence, challenger_notes, verifier_notes, created_at_loop)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s::jsonb,%s)
                       ON CONFLICT (incident_id, hypothesis_id) DO UPDATE SET
                         status=EXCLUDED.status, confidence=EXCLUDED.confidence,
                         challenger_notes=EXCLUDED.challenger_notes, verifier_notes=EXCLUDED.verifier_notes""",
                    (
                        incident_id, hypothesis.hypothesis_id, hypothesis.title, hypothesis.description,
                        hypothesis.suspected_component, hypothesis.failure_class_id, hypothesis.status,
                        hypothesis.confidence, json.dumps(hypothesis.challenger_notes),
                        json.dumps(hypothesis.verifier_notes), hypothesis.created_at_loop,
                    ),
                )
                self._pg_conn.commit()
        for eid in hypothesis.supporting_evidence_ids:
            self.link_hypothesis_evidence(incident_id, hypothesis.hypothesis_id, eid, "supports")
        for eid in hypothesis.contradicting_evidence_ids:
            self.link_hypothesis_evidence(incident_id, hypothesis.hypothesis_id, eid, "contradicts")

    def get_hypotheses(self, incident_id: str) -> list[Hypothesis]:
        links = self.get_hypothesis_links(incident_id)
        sup_map: dict[str, list[str]] = {}
        con_map: dict[str, list[str]] = {}
        for lk in links:
            if lk["relation"] == "contradicts":
                con_map.setdefault(lk["hypothesis_id"], []).append(lk["evidence_id"])
            else:
                sup_map.setdefault(lk["hypothesis_id"], []).append(lk["evidence_id"])

        if self._sb is not None:
            rows = self._sb_select("hypotheses", {"incident_id": incident_id})
        else:
            with self._pg_conn.cursor() as cur:
                cur.execute(
                    "SELECT hypothesis_id, title, description, suspected_component, failure_class_id, status, confidence, challenger_notes, verifier_notes, created_at_loop FROM hypotheses WHERE incident_id = %s",
                    (incident_id,),
                )
                cols = ["hypothesis_id", "title", "description", "suspected_component", "failure_class_id", "status", "confidence", "challenger_notes", "verifier_notes", "created_at_loop"]
                rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        return [
            Hypothesis(
                hypothesis_id=r["hypothesis_id"],
                title=r["title"],
                description=r["description"],
                suspected_component=r["suspected_component"],
                failure_class_id=r["failure_class_id"],
                status=r["status"],
                confidence=float(r["confidence"]),
                supporting_evidence_ids=sup_map.get(r["hypothesis_id"], []),
                contradicting_evidence_ids=con_map.get(r["hypothesis_id"], []),
                challenger_notes=r.get("challenger_notes") or [],
                verifier_notes=r.get("verifier_notes") or [],
                created_at_loop=int(r.get("created_at_loop") or 1),
            )
            for r in rows
        ]

    def link_hypothesis_evidence(self, incident_id: str, hypothesis_id: str, evidence_id: str, relation: str) -> None:
        rel = "contradicts" if relation == "contradicts" else "supports"
        if self._sb is not None:
            self._sb_upsert(
                "hypothesis_evidence",
                {"incident_id": incident_id, "hypothesis_id": hypothesis_id, "evidence_id": evidence_id, "relation": rel},
                "incident_id,hypothesis_id,evidence_id,relation",
            )
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                "INSERT INTO hypothesis_evidence (incident_id, hypothesis_id, evidence_id, relation) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                (incident_id, hypothesis_id, evidence_id, rel),
            )
            self._pg_conn.commit()

    def get_hypothesis_links(self, incident_id: str) -> list[dict[str, str]]:
        if self._sb is not None:
            rows = self._sb_select("hypothesis_evidence", {"incident_id": incident_id})
            return [{"hypothesis_id": r["hypothesis_id"], "evidence_id": r["evidence_id"], "relation": r["relation"]} for r in rows]
        with self._pg_conn.cursor() as cur:
            cur.execute("SELECT hypothesis_id, evidence_id, relation FROM hypothesis_evidence WHERE incident_id = %s", (incident_id,))
            return [{"hypothesis_id": r[0], "evidence_id": r[1], "relation": r[2]} for r in cur.fetchall()]

    def save_investigation_state(self, incident_id: str, state: dict[str, Any]) -> None:
        row = {
            "incident_id": incident_id,
            "current_agent": str(state.get("current_agent") or "DetectionAgent"),
            "current_loop": int(state.get("current_loop") or 1),
            "status": str(state.get("status") or "QUEUED"),
            "confidence": float(state.get("confidence") or 0.0),
            "evidence_coverage": float(state.get("evidence_coverage") or 0.0),
            "missing_evidence": state.get("missing_evidence") or [],
            "summary_json": state,
        }
        if self._sb is not None:
            self._sb_upsert("investigation_state", row, "incident_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO investigation_state (incident_id, current_agent, current_loop, status, confidence, evidence_coverage, missing_evidence, summary_json)
                   VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb,%s::jsonb)
                   ON CONFLICT (incident_id) DO UPDATE SET
                     current_agent=EXCLUDED.current_agent, current_loop=EXCLUDED.current_loop, status=EXCLUDED.status,
                     confidence=EXCLUDED.confidence, evidence_coverage=EXCLUDED.evidence_coverage,
                     missing_evidence=EXCLUDED.missing_evidence, summary_json=EXCLUDED.summary_json""",
                (incident_id, row["current_agent"], row["current_loop"], row["status"], row["confidence"], row["evidence_coverage"], json.dumps(row["missing_evidence"]), json.dumps(state, default=str)),
            )
            self._pg_conn.commit()

    def get_investigation_state(self, incident_id: str) -> Optional[dict[str, Any]]:
        if self._sb is not None:
            rows = self._sb_select("investigation_state", {"incident_id": incident_id})
            if not rows:
                return None
            r = rows[0]
            out = dict(r.get("summary_json") or {})
            out.update({k: r[k] for k in ("incident_id", "current_agent", "current_loop", "status", "confidence", "evidence_coverage", "missing_evidence")})
            return out
        with self._pg_conn.cursor() as cur:
            cur.execute("SELECT current_agent, current_loop, status, confidence, evidence_coverage, missing_evidence, summary_json FROM investigation_state WHERE incident_id = %s", (incident_id,))
            r = cur.fetchone()
            if not r:
                return None
            out = dict(r[6] or {})
            out.update({"incident_id": incident_id, "current_agent": r[0], "current_loop": r[1], "status": r[2], "confidence": r[3], "evidence_coverage": r[4], "missing_evidence": r[5] or []})
            return out

    def record_agent_event(self, incident_id: str, event: AgentEvent) -> None:
        row = {
            "event_id": event.event_id,
            "incident_id": incident_id,
            "agent": event.agent,
            "phase": event.phase,
            "event_type": event.event_type,
            "message": event.message,
            "loop_number": event.loop_number,
            "details_json": event.details,
            "timestamp": event.timestamp,
        }
        if self._sb is not None:
            self._sb_upsert("agent_events", row, "event_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO agent_events (event_id, incident_id, agent, phase, event_type, message, loop_number, details_json, timestamp)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s) ON CONFLICT (event_id) DO NOTHING""",
                (row["event_id"], incident_id, row["agent"], row["phase"], row["event_type"], row["message"], row["loop_number"], json.dumps(row["details_json"], default=str), row["timestamp"]),
            )
            self._pg_conn.commit()

    def get_agent_events(self, incident_id: str) -> list[AgentEvent]:
        if self._sb is not None:
            rows = self._sb_select("agent_events", {"incident_id": incident_id})
            rows.sort(key=lambda r: str(r.get("timestamp") or ""))
        else:
            with self._pg_conn.cursor() as cur:
                cur.execute("SELECT event_id, timestamp, incident_id, agent, phase, event_type, message, loop_number, details_json FROM agent_events WHERE incident_id = %s ORDER BY timestamp ASC", (incident_id,))
                cols = ["event_id", "timestamp", "incident_id", "agent", "phase", "event_type", "message", "loop_number", "details_json"]
                rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        return [
            AgentEvent(
                event_id=r["event_id"],
                timestamp=r["timestamp"],
                incident_id=r["incident_id"],
                agent=r["agent"],
                phase=r["phase"],
                event_type=r["event_type"],
                message=r["message"],
                loop_number=int(r.get("loop_number") or 1),
                details=r.get("details_json") or {},
            )
            for r in rows
        ]

    def save_rca_report(self, incident_id: str, rca: RootCauseAnalysis) -> None:
        row = {
            "incident_id": incident_id,
            "root_cause_component": rca.root_cause_component,
            "failure_class_id": rca.failure_class_id,
            "confidence": rca.confidence,
            "uncertainty_level": rca.uncertainty_level,
            "report_json": rca.model_dump(),
        }
        if self._sb is not None:
            self._sb_upsert("rca_reports", row, "incident_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO rca_reports (incident_id, root_cause_component, failure_class_id, confidence, uncertainty_level, report_json)
                   VALUES (%s,%s,%s,%s,%s,%s::jsonb)
                   ON CONFLICT (incident_id) DO UPDATE SET
                     root_cause_component=EXCLUDED.root_cause_component, confidence=EXCLUDED.confidence,
                     uncertainty_level=EXCLUDED.uncertainty_level, report_json=EXCLUDED.report_json""",
                (incident_id, row["root_cause_component"], row["failure_class_id"], row["confidence"], row["uncertainty_level"], rca.model_dump_json()),
            )
            self._pg_conn.commit()

    def get_rca_report(self, incident_id: str) -> Optional[RootCauseAnalysis]:
        if self._sb is not None:
            rows = self._sb_select("rca_reports", {"incident_id": incident_id})
            return RootCauseAnalysis(**rows[0]["report_json"]) if rows else None
        with self._pg_conn.cursor() as cur:
            cur.execute("SELECT report_json FROM rca_reports WHERE incident_id = %s", (incident_id,))
            r = cur.fetchone()
            return RootCauseAnalysis(**r[0]) if r else None

    def save_remediation_proposal(self, incident_id: str, remediation: RemediationRecommendation) -> None:
        row = {
            "incident_id": incident_id,
            "fix_type": remediation.fix_type,
            "applied": False,
            "proposal_json": remediation.model_dump(),
        }
        if self._sb is not None:
            self._sb_upsert("remediation_proposals", row, "incident_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO remediation_proposals (incident_id, fix_type, applied, proposal_json)
                   VALUES (%s,%s,FALSE,%s::jsonb)
                   ON CONFLICT (incident_id) DO UPDATE SET fix_type=EXCLUDED.fix_type, proposal_json=EXCLUDED.proposal_json""",
                (incident_id, row["fix_type"], remediation.model_dump_json()),
            )
            self._pg_conn.commit()

    def save_approval_record(self, incident_id: str, decision: ApprovalDecisionRecord) -> None:
        row = {
            "decision_id": decision.decision_id,
            "incident_id": incident_id,
            "decision": decision.decision.value,
            "reviewer": decision.reviewer,
            "notes": decision.notes,
            "execution_performed": False,
            "timestamp": decision.timestamp,
        }
        if self._sb is not None:
            self._sb_upsert("approval_records", row, "decision_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO approval_records (decision_id, incident_id, decision, reviewer, notes, execution_performed, timestamp)
                   VALUES (%s,%s,%s,%s,%s,FALSE,%s) ON CONFLICT (decision_id) DO NOTHING""",
                (row["decision_id"], incident_id, row["decision"], row["reviewer"], row["notes"], row["timestamp"]),
            )
            self._pg_conn.commit()

    def save_audit_record(self, entry: AuditEntry) -> None:
        row = {
            "audit_id": entry.audit_id,
            "incident_id": entry.incident_id,
            "actor": entry.actor,
            "category": entry.category,
            "action": entry.action,
            "status": entry.status,
            "details_json": entry.details,
            "timestamp": entry.timestamp,
        }
        if self._sb is not None:
            self._sb_upsert("audit_records", row, "audit_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO audit_records (audit_id, incident_id, actor, category, action, status, details_json, timestamp)
                   VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb,%s) ON CONFLICT (audit_id) DO NOTHING""",
                (row["audit_id"], row["incident_id"], row["actor"], row["category"], row["action"], row["status"], json.dumps(row["details_json"], default=str), row["timestamp"]),
            )
            self._pg_conn.commit()

    def save_checkpoint(self, incident_id: str, stage: str, loop_number: int, state: dict[str, Any]) -> None:
        row = {"incident_id": incident_id, "active_stage": stage, "loop_number": loop_number, "state_json": state}
        if self._sb is not None:
            self._sb_upsert("nirnay_workflow_checkpoints", row, "incident_id")
            return
        with self._pg_conn.cursor() as cur:
            cur.execute(
                """INSERT INTO nirnay_workflow_checkpoints (incident_id, active_stage, loop_number, state_json)
                   VALUES (%s,%s,%s,%s::jsonb)
                   ON CONFLICT (incident_id) DO UPDATE SET
                     active_stage=EXCLUDED.active_stage, loop_number=EXCLUDED.loop_number, state_json=EXCLUDED.state_json""",
                (incident_id, stage, loop_number, json.dumps(state, default=str)),
            )
            self._pg_conn.commit()

    def load_checkpoint(self, incident_id: str) -> Optional[dict[str, Any]]:
        if self._sb is not None:
            rows = self._sb_select("nirnay_workflow_checkpoints", {"incident_id": incident_id})
            if not rows:
                return None
            r = rows[0]
            return {"incident_id": r["incident_id"], "active_stage": r["active_stage"], "loop_number": int(r["loop_number"]), "state": r.get("state_json") or {}, "updated_at": r.get("updated_at")}
        with self._pg_conn.cursor() as cur:
            cur.execute("SELECT incident_id, active_stage, loop_number, state_json, updated_at FROM nirnay_workflow_checkpoints WHERE incident_id = %s", (incident_id,))
            r = cur.fetchone()
            if not r:
                return None
            return {"incident_id": r[0], "active_stage": r[1], "loop_number": int(r[2]), "state": r[3] or {}, "updated_at": str(r[4])}
