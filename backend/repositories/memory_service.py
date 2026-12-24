from __future__ import annotations

import os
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
)
from backend.repositories.base import AgentAccessPolicy, IncidentMemoryRepository, PersistenceConnectionError
from backend.repositories.postgres_repo import PostgresSupabaseRepository
from backend.repositories.sqlite_repo import SqliteMemoryRepository


class InvestigationMemory:
    """
    Shared domain service wrapping IncidentMemoryRepository (PostgreSQL/Supabase or SQLite)
    with incident isolation and per-agent read/write permission checks.
    """

    def __init__(self, repo: IncidentMemoryRepository) -> None:
        self.repo = repo

    @property
    def backend_name(self) -> str:
        return self.repo.backend_name

    def health_check(self) -> dict[str, Any]:
        return self.repo.health_check()

    def get_incident(self, incident_id: str) -> Optional[dict[str, Any]]:
        return self.repo.get_incident(incident_id)

    def save_incident(
        self,
        incident: IncidentRecord,
        bundle_metadata: dict[str, Any] | None = None,
        *,
        agent: str = "System",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "incidents")
        self.repo.save_incident(incident, bundle_metadata)

    def search_evidence(
        self,
        incident_id: str,
        query: str = "",
        filters: dict[str, Any] | None = None,
        limit: int = 20,
    ) -> list[EvidenceItem]:
        return self.repo.search_evidence(incident_id, query=query, filters=filters, limit=limit)

    def get_incident_evidence(self, incident_id: str) -> list[EvidenceItem]:
        return self.repo.get_incident_evidence(incident_id)

    def save_evidence(
        self,
        incident_id: str,
        evidence: list[EvidenceItem],
        *,
        agent: str = "InvestigationAgent",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "evidence")
        self.repo.save_evidence(incident_id, evidence)

    def save_dependencies(
        self,
        incident_id: str,
        deps: list[dict[str, Any]],
        *,
        agent: str = "DetectionAgent",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "dependencies")
        self.repo.save_dependencies(incident_id, deps)

    def get_incident_dependencies(self, incident_id: str) -> list[dict[str, Any]]:
        return self.repo.get_incident_dependencies(incident_id)

    def get_hypotheses(self, incident_id: str) -> list[Hypothesis]:
        return self.repo.get_hypotheses(incident_id)

    def save_hypothesis(
        self,
        incident_id: str,
        hypothesis: Hypothesis,
        *,
        agent: str = "HypothesisGenerator",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "hypotheses")
        self.repo.save_hypothesis(incident_id, hypothesis)

    def link_evidence(
        self,
        hypothesis_id: str,
        evidence_id: str,
        relation: str,
        *,
        incident_id: str,
        agent: str = "HypothesisGenerator",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "hypothesis_evidence")
        self.repo.link_hypothesis_evidence(incident_id, hypothesis_id, evidence_id, relation)

    def get_investigation_context(self, incident_id: str) -> dict[str, Any]:
        return {
            "incident": self.repo.get_incident(incident_id),
            "state": self.repo.get_investigation_state(incident_id),
            "evidence_count": len(self.repo.get_incident_evidence(incident_id)),
            "hypotheses": [h.model_dump() for h in self.repo.get_hypotheses(incident_id)],
            "dependencies": self.repo.get_incident_dependencies(incident_id),
            "checkpoint": self.repo.load_checkpoint(incident_id),
        }

    def save_investigation_state(
        self,
        incident_id: str,
        state: dict[str, Any],
        *,
        agent: str = "System",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "investigation_state")
        self.repo.save_investigation_state(incident_id, state)

    def record_agent_event(
        self,
        incident_id: str,
        event: AgentEvent,
        *,
        agent: str = "System",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "agent_events")
        self.repo.record_agent_event(incident_id, event)

    def save_rca_report(
        self,
        incident_id: str,
        rca: RootCauseAnalysis,
        *,
        agent: str = "RCAAgent",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "rca_reports")
        self.repo.save_rca_report(incident_id, rca)

    def save_remediation_proposal(
        self,
        incident_id: str,
        remediation: RemediationRecommendation,
        *,
        agent: str = "RemediationAgent",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "remediation_proposals")
        self.repo.save_remediation_proposal(incident_id, remediation)

    def save_approval_record(
        self,
        incident_id: str,
        decision: ApprovalDecisionRecord,
        *,
        agent: str = "HumanGate",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "approval_records")
        self.repo.save_approval_record(incident_id, decision)

    def save_audit_record(self, entry: AuditEntry, *, agent: str = "System") -> None:
        AgentAccessPolicy.assert_can_write(agent, "audit")
        self.repo.save_audit_record(entry)

    def save_checkpoint(
        self,
        incident_id: str,
        stage: str,
        loop_number: int,
        state: dict[str, Any],
        *,
        agent: str = "System",
    ) -> None:
        AgentAccessPolicy.assert_can_write(agent, "checkpoints")
        self.repo.save_checkpoint(incident_id, stage, loop_number, state)

    def load_checkpoint(self, incident_id: str) -> Optional[dict[str, Any]]:
        return self.repo.load_checkpoint(incident_id)


def build_investigation_memory(data_dir: Path, *, require_postgres: bool = False) -> InvestigationMemory:
    """
    Build the shared InvestigationMemory service.
    Uses Supabase/PostgreSQL when configured; falls back cleanly to SQLite locally
    unless `require_postgres=True`.
    """
    sb_url = (os.getenv("SUPABASE_URL") or "").strip()
    sb_key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY") or "").strip()
    db_url = (os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or "").strip()

    if (sb_url and sb_key) or db_url:
        pg_repo = PostgresSupabaseRepository(
            supabase_url=sb_url,
            supabase_key=sb_key,
            database_url=db_url,
        )
        pg_repo.health_check()
        return InvestigationMemory(pg_repo)

    if require_postgres:
        raise PersistenceConnectionError(
            "PostgreSQL/Supabase required but SUPABASE_URL+SUPABASE_SERVICE_ROLE_KEY or DATABASE_URL are unset."
        )

    return InvestigationMemory(SqliteMemoryRepository(Path(data_dir) / "nirnay.db"))
