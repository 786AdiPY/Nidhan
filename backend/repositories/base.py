from __future__ import annotations

from typing import Any, Optional, Protocol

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


class PersistenceConnectionError(RuntimeError):
    """Raised when the configured durable store (e.g. Supabase/PostgreSQL) fails to connect or write."""


class AgentAccessError(PermissionError):
    """Raised when an agent attempts a write outside its scoped domain permissions."""


# Section 6 Agent Access Policy: scoped domain permissions per agent role.
# Writes to NIRNAY's investigation tables remain strictly separated from production infrastructure.
AGENT_WRITE_SCOPES: dict[str, set[str]] = {
    "DetectionAgent": {"incidents", "components", "dependencies", "investigation_state", "agent_events", "checkpoints", "audit"},
    "InvestigationAgent": {"evidence", "evidence_chunks", "components", "dependencies", "investigation_state", "agent_events", "checkpoints", "audit"},
    "InvestigationPlanner": {"investigation_state", "agent_events", "checkpoints", "audit"},
    "HypothesisGenerator": {"hypotheses", "hypothesis_evidence", "investigation_state", "agent_events", "checkpoints", "audit"},
    "ChallengerAgent": {"hypotheses", "hypothesis_evidence", "investigation_state", "agent_events", "checkpoints", "audit"},
    "VerifierAgent": {"hypotheses", "investigation_state", "agent_events", "checkpoints", "audit"},
    "RCAAgent": {"rca_reports", "investigation_state", "agent_events", "checkpoints", "audit"},
    "RemediationAgent": {"remediation_proposals", "investigation_state", "agent_events", "checkpoints", "audit"},
    "ApprovalAgent": {"approval_records", "investigation_state", "agent_events", "checkpoints", "audit"},
    "HumanGate": {"approval_records", "incidents", "investigation_state", "agent_events", "audit"},
    "System": {
        "incidents",
        "evidence",
        "evidence_chunks",
        "components",
        "dependencies",
        "hypotheses",
        "hypothesis_evidence",
        "investigation_state",
        "agent_events",
        "rca_reports",
        "remediation_proposals",
        "approval_records",
        "audit",
        "checkpoints",
    },
}


class AgentAccessPolicy:
    """Enforces scoped read/write permissions for each agent on NIRNAY's shared memory."""

    @staticmethod
    def assert_can_write(agent: str, table: str) -> None:
        base_agent = agent.split(" (")[0].strip()
        allowed = AGENT_WRITE_SCOPES.get(base_agent)
        if allowed is None:
            raise AgentAccessError(f"Unknown agent role '{agent}' denied write to '{table}'.")
        if table not in allowed:
            raise AgentAccessError(f"Agent '{agent}' is not permitted to write to table '{table}'.")


class IncidentMemoryRepository(Protocol):
    backend_name: str

    def health_check(self) -> dict[str, Any]: ...
    def save_incident(self, incident: IncidentRecord, bundle_metadata: dict[str, Any] | None = None) -> None: ...
    def get_incident(self, incident_id: str) -> Optional[dict[str, Any]]: ...
    def save_evidence(self, incident_id: str, items: list[EvidenceItem]) -> None: ...
    def get_incident_evidence(self, incident_id: str) -> list[EvidenceItem]: ...
    def search_evidence(self, incident_id: str, query: str = "", filters: dict[str, Any] | None = None, limit: int = 20) -> list[EvidenceItem]: ...
    def save_dependencies(self, incident_id: str, deps: list[dict[str, Any]]) -> None: ...
    def get_incident_dependencies(self, incident_id: str) -> list[dict[str, Any]]: ...
    def save_hypothesis(self, incident_id: str, hypothesis: Hypothesis) -> None: ...
    def get_hypotheses(self, incident_id: str) -> list[Hypothesis]: ...
    def link_hypothesis_evidence(self, incident_id: str, hypothesis_id: str, evidence_id: str, relation: str) -> None: ...
    def get_hypothesis_links(self, incident_id: str) -> list[dict[str, str]]: ...
    def save_investigation_state(self, incident_id: str, state: dict[str, Any]) -> None: ...
    def get_investigation_state(self, incident_id: str) -> Optional[dict[str, Any]]: ...
    def record_agent_event(self, incident_id: str, event: AgentEvent) -> None: ...
    def get_agent_events(self, incident_id: str) -> list[AgentEvent]: ...
    def save_rca_report(self, incident_id: str, rca: RootCauseAnalysis) -> None: ...
    def get_rca_report(self, incident_id: str) -> Optional[RootCauseAnalysis]: ...
    def save_remediation_proposal(self, incident_id: str, remediation: RemediationRecommendation) -> None: ...
    def save_approval_record(self, incident_id: str, decision: ApprovalDecisionRecord) -> None: ...
    def save_audit_record(self, entry: AuditEntry) -> None: ...
    def save_checkpoint(self, incident_id: str, stage: str, loop_number: int, state: dict[str, Any]) -> None: ...
    def load_checkpoint(self, incident_id: str) -> Optional[dict[str, Any]]: ...
