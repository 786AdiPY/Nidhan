from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class Severity(str, Enum):
    SEV1 = "SEV1"
    SEV2 = "SEV2"
    SEV3 = "SEV3"
    SEV4 = "SEV4"


class IncidentStatus(str, Enum):
    QUEUED = "QUEUED"
    DETECTING = "DETECTING"
    INVESTIGATING = "INVESTIGATING"
    CHALLENGING = "CHALLENGING"
    VERIFYING = "VERIFYING"
    DIAGNOSING = "DIAGNOSING"
    RECOMMENDING = "RECOMMENDING"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    NEEDS_MORE_INFO = "NEEDS_MORE_INFO"
    FALSE_ALARM = "FALSE_ALARM"
    FAILED = "FAILED"


class ApprovalDecisionType(str, Enum):
    APPROVE = "APPROVE"
    REJECT = "REJECT"
    REQUEST_MORE_INVESTIGATION = "REQUEST_MORE_INVESTIGATION"


class EvidenceItem(BaseModel):
    evidence_id: str
    source_type: str  # logs, metrics, git_diff, config, metadata, lineage, source_data, prior_incident, cloud_status, ticket
    source_ref: str
    source_locator: dict[str, Any] = Field(default_factory=dict)
    timestamp: str
    title: str
    content: str
    redacted_count: int = 0
    redacted_types: list[str] = Field(default_factory=list)
    prompt_injection_detected: bool = False
    injection_notes: list[str] = Field(default_factory=list)
    component: str = ""
    relevance_score: float = 0.7
    sha256_prefix: str = ""
    trust_level: Literal["untrusted_external_data"] = "untrusted_external_data"
    occurrence_count: int = 1


class NormalizedEvidenceRecord(BaseModel):
    evidence_id: str
    incident_id: str = ""
    source_name: str
    source_type: str
    source_locator: dict[str, Any] = Field(default_factory=dict)
    event_time: str
    ingested_at: str
    component: str = "unknown"
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    content_hash: str
    trust_level: Literal["untrusted_external_data"] = "untrusted_external_data"
    occurrence_count: int = 1
    duplicate_locators: list[dict[str, Any]] = Field(default_factory=list)


class PlannerAction(BaseModel):
    action: Literal["search_evidence", "run_tool", "stop_insufficient_evidence", "stop_sufficient"] = "search_evidence"
    tool_name: str = "query_logs"
    query: str = ""
    filters: dict[str, Any] = Field(default_factory=dict)
    reason: str = ""
    expected_evidence: list[str] = Field(default_factory=list)


class ToolCallRecord(BaseModel):
    call_id: str
    timestamp: str
    agent: str
    tool_name: str
    access_mode: Literal["READ_ONLY"] = "READ_ONLY"
    arguments: dict[str, Any] = Field(default_factory=dict)
    status: Literal["SUCCESS", "EMPTY", "BLOCKED_WRITE", "ERROR"] = "SUCCESS"
    latency_ms: float = 0.0
    evidence_ids_returned: list[str] = Field(default_factory=list)
    redactions_applied: int = 0
    injection_flags: int = 0
    summary: str = ""


class Hypothesis(BaseModel):
    hypothesis_id: str
    title: str
    description: str
    suspected_component: str
    failure_class_id: str
    status: Literal["OPEN", "SUPPORTED", "CHALLENGED", "REFUTED", "VERIFIED", "INCONCLUSIVE"] = "OPEN"
    confidence: float = 0.5
    supporting_evidence_ids: list[str] = Field(default_factory=list)
    contradicting_evidence_ids: list[str] = Field(default_factory=list)
    challenger_notes: list[str] = Field(default_factory=list)
    verifier_notes: list[str] = Field(default_factory=list)
    created_at_loop: int = 1
    # Evidence-backed reporting: what the records literally say vs. what is inferred or still unchecked.
    observed_facts: list[str] = Field(default_factory=list)
    unverified_assumptions: list[str] = Field(default_factory=list)
    requires_verification: bool = False  # true => never promoted to VERIFIED without direct confirming evidence
    evidence_kinds_expected: list[str] = Field(default_factory=list)  # evidence types this failure could actually leave (LLM judgment)


class TimelineEvent(BaseModel):
    timestamp: str
    event_type: Literal["CHANGE", "ALERT", "EXECUTION", "FAILURE", "METRIC_ANOMALY", "AGENT_ACTION", "SECURITY_FLAG"]
    component: str
    summary: str
    source_ref: str = ""
    evidence_id: Optional[str] = None
    severity: Optional[str] = None


class CausalNode(BaseModel):
    node_id: str
    label: str
    component_type: str  # upstream_repo, config, pipeline, warehouse_table, service, bi_dashboard, cloud_iam
    role: Literal["ROOT_CAUSE", "INTERMEDIATE", "SYMPTOM", "AFFECTED_DOWNSTREAM", "UPSTREAM_CONTEXT"]
    status: str = "degraded"
    timestamp: Optional[str] = None
    evidence_ids: list[str] = Field(default_factory=list)
    details: str = ""


class CausalEdge(BaseModel):
    source: str
    target: str
    relationship: str
    evidence_ids: list[str] = Field(default_factory=list)


class CounterfactualScenario(BaseModel):
    is_analytical_simulation: Literal[True] = True
    disclaimer: str = "ANALYTICAL SIMULATION — NOT PROOF OF CAUSATION. Derived from dependency graph topology and retrieved change timestamps."
    counterfactual_question: str
    simulated_outcome: str
    prevented_components: list[str] = Field(default_factory=list)
    remaining_risks: list[str] = Field(default_factory=list)
    confidence_note: str = ""


class DependencyTrace(BaseModel):
    traced_at_stage: Literal["P0_DEPENDENCY_TRACE"] = "P0_DEPENDENCY_TRACE"
    upstream_components: list[str] = Field(default_factory=list)
    downstream_components: list[str] = Field(default_factory=list)
    causal_paths: list[list[str]] = Field(default_factory=list)
    blast_radius_count: int = 0


class ConfidenceBreakdown(BaseModel):
    formula: str = "clamp(0.45*H_lead + 0.45*C_cov - 0.15*N_conf - 0.08*N_miss, 0.10, 0.95)"
    base_hypothesis_score: float
    evidence_coverage_term: float
    conflict_penalty: float
    missing_source_penalty: float
    cap_applied: Optional[str] = None
    final_confidence: float


class RCAClaimCheck(BaseModel):
    claim: str
    cited_evidence_ids: list[str]
    grounded: bool
    verification_status: Literal["VERIFIED", "WEAK", "CONFLICTING", "UNGROUNDED"]
    support_level: Literal["SUPPORTED", "PARTIALLY_SUPPORTED", "CONTRADICTED", "UNSUPPORTED"] = "SUPPORTED"
    locator_resolved: bool = True
    support_rationale: str = ""


class RootCauseAnalysis(BaseModel):
    summary_one_liner: str
    is_real_incident: bool = True
    symptom_description: str
    root_cause_description: str
    symptom_vs_cause_separation: str
    first_affected_component: str
    root_cause_component: str
    failure_class_id: str
    failure_class_name: str
    confidence: float
    confidence_breakdown: Optional[ConfidenceBreakdown] = None
    uncertainty_level: Literal["HIGH_CONFIDENCE", "MODERATE_CONFIDENCE", "LOW_CONFIDENCE_UNCERTAIN"]
    evidence_coverage: float
    conflicting_evidence_count: int = 0
    missing_evidence: list[str] = Field(default_factory=list)
    uncertainty_rationale: str = ""
    escalation_recommended: bool = False
    blast_radius_components: list[str] = Field(default_factory=list)
    dependency_trace: Optional[DependencyTrace] = None
    claim_checks: list[RCAClaimCheck] = Field(default_factory=list)
    rejected_uncited_claims: list[str] = Field(default_factory=list)
    causal_nodes: list[CausalNode] = Field(default_factory=list)
    causal_edges: list[CausalEdge] = Field(default_factory=list)
    counterfactual: Optional[CounterfactualScenario] = None


class RemediationRecommendation(BaseModel):
    status: Literal["PROPOSED_NOT_APPLIED"] = "PROPOSED_NOT_APPLIED"
    applied: Literal[False] = False
    fix_type: Literal["code_change", "config_change", "infrastructure", "permission", "data_correction", "wait", "escalate"]
    title: str
    target_repository_or_system: str
    target_file_or_resource: str
    minimal_change_description: str
    proposed_diff: str = ""
    impacted_components: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    validation_steps: list[str] = Field(default_factory=list)
    rollback_considerations: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)


Level3 = Literal["LOW", "MEDIUM", "HIGH"]


class ProposedChange(BaseModel):
    title: str
    fix_type: Literal["code_change", "config_change", "infrastructure", "permission", "data_correction", "wait", "escalate"]
    target_system: str = ""
    target_resource: str = ""
    description: str
    proposed_diff: str = ""
    evidence_ids: list[str] = Field(default_factory=list)


class ImpactedComponent(BaseModel):
    component: str
    relationship: Literal["downstream", "upstream", "same_system", "unknown"] = "downstream"
    effect: str = ""
    source: Literal["dependency_graph", "analysis"] = "dependency_graph"  # analysis = named by the model, not found in the graph


class RiskItem(BaseModel):
    risk: str
    likelihood: Level3 = "MEDIUM"
    severity: Level3 = "MEDIUM"
    mitigation: str = ""
    evidence_ids: list[str] = Field(default_factory=list)


class ValidationStrategy(BaseModel):
    pre_checks: list[str] = Field(default_factory=list)
    staging_tests: list[str] = Field(default_factory=list)
    expected_results: list[str] = Field(default_factory=list)
    success_criteria: list[str] = Field(default_factory=list)


class RollbackStrategy(BaseModel):
    steps: list[str] = Field(default_factory=list)
    prerequisites: list[str] = Field(default_factory=list)
    trigger_conditions: list[str] = Field(default_factory=list)
    verification: list[str] = Field(default_factory=list)


class ReviewObjection(BaseModel):
    concern: str
    severity: Level3 = "MEDIUM"
    evidence_ids: list[str] = Field(default_factory=list)
    condition: str = ""  # what must be true before approving, if this concern can be resolved


class CounterfactualCheck(BaseModel):
    """Would the suspected cause plausibly produce this incident? Computed from timestamps, the dependency graph and conflicting evidence."""

    suspected_cause: str = ""
    cause_precedes_symptom: Optional[bool] = None
    on_dependency_path: Optional[bool] = None
    contradicting_evidence: int = 0
    assessment: Literal["PLAUSIBLE", "WEAK", "UNSUPPORTED", "NOT_ASSESSED"] = "NOT_ASSESSED"
    notes: list[str] = Field(default_factory=list)


class IndependentReview(BaseModel):
    reviewer: str = "RemediationChallenger"
    verdict: Literal["SUPPORTED", "SUPPORTED_WITH_CONDITIONS", "NOT_RECOMMENDED", "NOT_REVIEWED"] = "NOT_REVIEWED"
    reasoning: str = ""
    objections: list[ReviewObjection] = Field(default_factory=list)
    required_conditions: list[str] = Field(default_factory=list)
    counterfactual: CounterfactualCheck = Field(default_factory=CounterfactualCheck)


class PastDecision(BaseModel):
    incident_id: str
    title: str
    decision: str
    reviewer: str = ""
    notes: str = ""
    decided_at: str = ""
    match: str = ""  # why it is considered similar


class FinalRecommendation(BaseModel):
    action: Literal["APPROVE", "APPROVE_WITH_CONDITIONS", "INVESTIGATE_FURTHER", "DO_NOT_APPLY"]
    summary: str
    conditions: list[str] = Field(default_factory=list)
    rationale: list[str] = Field(default_factory=list)
    confidence_pct: int = 0


class ResolutionStageRecord(BaseModel):
    stage: str
    agent: str
    llm_used: bool = False
    ok: bool = True
    note: str = ""


class ResolutionPlan(BaseModel):
    """Level 02 output: a reviewed, risk-assessed fix proposal. It is advice only; nothing here is ever executed."""

    plan_version: str = "1.0.0"
    status: Literal["PROPOSED_NOT_APPLIED"] = "PROPOSED_NOT_APPLIED"
    applied: Literal[False] = False
    generated_at: str = ""
    proposed_change: ProposedChange
    impact_summary: str = ""
    impacted_components: list[ImpactedComponent] = Field(default_factory=list)
    risks: list[RiskItem] = Field(default_factory=list)
    validation: ValidationStrategy = Field(default_factory=ValidationStrategy)
    rollback: RollbackStrategy = Field(default_factory=RollbackStrategy)
    review: IndependentReview = Field(default_factory=IndependentReview)
    recommendation: FinalRecommendation
    past_decisions: list[PastDecision] = Field(default_factory=list)
    stages: list[ResolutionStageRecord] = Field(default_factory=list)


class GuardrailReport(BaseModel):
    read_only_enforced: bool = True
    write_attempts_blocked: int = 0
    secrets_redacted_count: int = 0
    secret_types_masked: list[str] = Field(default_factory=list)
    redacted_before_external_llm: bool = True
    prompt_injections_detected: int = 0
    prompt_injection_details: list[dict[str, Any]] = Field(default_factory=list)
    ungrounded_claims_count: int = 0
    rejected_uncited_claims_count: int = 0
    human_gate_enforced: bool = True


class RunMetrics(BaseModel):
    run_id: str
    seed: int
    engine_mode: str
    execution_mode: Literal["deterministic", "mock", "live_llm"] = "deterministic"
    provider: str = "none"
    model_version: str
    playbook_id: str
    playbook_version: str
    prompt_version: str = "nirnay-prompts-v2.0"
    prompt_hash: str
    started_at: str
    completed_at: Optional[str] = None
    wall_clock_ms: float = 0.0
    llm_calls: int = 0
    input_tokens: Optional[int] = None
    output_tokens: Optional[int] = None
    total_tokens: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    token_measurement: Literal["none_deterministic", "provider_reported", "unavailable", "mock", "estimated"] = "none_deterministic"
    token_savings_note: str = ""
    tool_calls_count: int = 0
    investigation_loops: int = 0
    budget_max_seconds: int = 900
    budget_max_tokens: int = 120000
    budget_max_tool_calls: int = 40
    budget_max_loops: int = 3
    budget_stop_reason: Optional[str] = None
    evidence_per_loop: list[int] = Field(default_factory=list)  # new evidence items gained in each investigation loop
    llm_call_timings: list[dict[str, Any]] = Field(default_factory=list)  # per LLM stage: seconds, attempts, model


class ApprovalDecisionRecord(BaseModel):
    decision_id: str
    decision: ApprovalDecisionType
    reviewer: str
    notes: str = ""
    timestamp: str
    execution_performed: Literal[False] = False
    message: str


class ApprovalPackage(BaseModel):
    package_version: str = "2.0.0"
    incident_id: str
    generated_at: str
    human_gate_status: Literal["PENDING_APPROVAL", "APPROVED", "REJECTED", "NEEDS_MORE_INFO", "FALSE_ALARM"] = "PENDING_APPROVAL"
    auto_execution_allowed: Literal[False] = False
    one_screen_summary: dict[str, Any]
    detection_summary: dict[str, Any]
    rca: RootCauseAnalysis
    remediation: RemediationRecommendation
    resolution: Optional[ResolutionPlan] = None
    evidence_citations: list[EvidenceItem]
    hypotheses_summary: list[Hypothesis]
    timeline: list[TimelineEvent]
    guardrails: GuardrailReport
    reproducibility: RunMetrics
    decision_history: list[ApprovalDecisionRecord] = Field(default_factory=list)


class AgentEvent(BaseModel):
    event_id: str
    timestamp: str
    incident_id: str
    agent: str
    phase: str
    event_type: Literal[
        "STAGE_STARTED",
        "STAGE_COMPLETED",
        "TOOL_CALL",
        "EVIDENCE_FOUND",
        "HYPOTHESIS_UPDATE",
        "CHALLENGE",
        "VERIFICATION",
        "LOOP_TRIGGERED",
        "LLM_CALL",
        "GUARDRAIL_ALERT",
        "PACKAGE_READY",
        "HUMAN_DECISION",
        "ERROR",
    ]
    message: str
    loop_number: int = 1
    details: dict[str, Any] = Field(default_factory=dict)


class IncidentRecord(BaseModel):
    incident_id: str
    title: str
    status: IncidentStatus = IncidentStatus.QUEUED
    severity: Severity = Severity.SEV2
    severity_justification: str = ""
    severity_factors: dict[str, Any] = Field(default_factory=dict)
    failure_class_id: str = "unclassified"
    failure_class_name: str = "Unclassified"
    is_false_alarm: bool = False
    first_affected_component: str = "unknown"
    correlated_alerts: list[dict[str, Any]] = Field(default_factory=list)
    created_at: str
    updated_at: str
    source_bundle_id: Optional[str] = None
    raw_bundle_sanitized: dict[str, Any] = Field(default_factory=dict)
    current_agent: str = "DetectionAgent"
    current_loop: int = 1
    evidence_ledger: list[EvidenceItem] = Field(default_factory=list)
    tool_calls: list[ToolCallRecord] = Field(default_factory=list)
    hypotheses: list[Hypothesis] = Field(default_factory=list)
    timeline: list[TimelineEvent] = Field(default_factory=list)
    rca: Optional[RootCauseAnalysis] = None
    remediation: Optional[RemediationRecommendation] = None
    resolution: Optional[ResolutionPlan] = None
    approval_package: Optional[ApprovalPackage] = None
    guardrails: GuardrailReport = Field(default_factory=GuardrailReport)
    metrics: Optional[RunMetrics] = None
    events: list[AgentEvent] = Field(default_factory=list)
    decisions: list[ApprovalDecisionRecord] = Field(default_factory=list)


class PlaybookDefinition(BaseModel):
    class_id: str
    class_number: Optional[int] = None
    name: str
    description: str
    version: str = "1.0.0"
    is_fallback: bool = False
    signal_keywords: list[str] = Field(default_factory=list)
    preferred_tools: list[str] = Field(default_factory=list)
    diagnostic_checks: list[str] = Field(default_factory=list)
    hypothesis_templates: list[dict[str, str]] = Field(default_factory=list)
    default_fix_type: Literal["code_change", "config_change", "infrastructure", "permission", "data_correction", "wait", "escalate"] = "config_change"
    min_evidence_for_confidence: int = 3
    escalation_threshold: float = 0.55


class ConnectorConfig(BaseModel):
    connector_id: str
    name: str
    category: Literal[
        "github",
        "logs_metrics",
        "data_platform",
        "cloud_gcp",
        "cloud_aws",
        "cloud_azure",
        "kubernetes",
        "ticketing_chat",
    ]
    provider: str = "generic"
    status: Literal["CONNECTED", "DEGRADED", "DISCONNECTED"] = "CONNECTED"
    access_mode: Literal["READ_ONLY"] = "READ_ONLY"
    scopes: list[str] = Field(default_factory=list)
    endpoint: str
    credential_hint: str
    last_tested_at: Optional[str] = None
    last_probe_result: str = "Read-only probe healthy; write probes disabled."
    sample_resources: list[dict[str, Any]] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class PlatformConfig(BaseModel):
    engine_mode: Literal[
        "gemini_agentic",
        "openai_agentic",
        "gemini_augmented",
        "openai_augmented",
        "deterministic_framework",
        "deterministic",
        "mock",
        "live_llm",
    ] = "gemini_agentic"
    model_name: str = "nirnay-deterministic-fallback-v1"
    llm_model_id: str = "gemini-3.1-flash-lite"
    seed: int = 2027
    temperature: float = 0.0
    max_wall_clock_seconds: int = 900
    max_tokens_per_incident: int = 120000
    max_tool_calls_per_incident: int = 40
    max_investigation_loops: int = 3
    confidence_escalation_threshold: float = 0.55
    min_evidence_coverage_threshold: float = 0.50
    enable_secret_redaction: bool = True
    enable_prompt_injection_detection: bool = True
    enforce_read_only_tools: bool = True
    require_human_approval_gate: Literal[True] = True
    include_counterfactual_stretch: bool = True


class AuditEntry(BaseModel):
    audit_id: str
    timestamp: str
    incident_id: str
    actor: str
    category: Literal[
        "AGENT_EXECUTION",
        "TOOL_CALL",
        "EVIDENCE",
        "HYPOTHESIS",
        "LOOP",
        "GUARDRAIL_BLOCK",
        "REDACTION",
        "INJECTION_FLAG",
        "APPROVAL_GATE",
        "CONFIG_CHANGE",
        "CONNECTOR_TEST",
        "MEMORY_ARTIFACT",
        "AUTOMATED_ACTION",
        "ALERT_INGEST",
        "HOOK_POLICY",
        "K8S_ANALYSIS",
    ]
    action: str
    status: str = "OK"
    tokens_used: int = 0
    latency_ms: float = 0.0
    details: dict[str, Any] = Field(default_factory=dict)


class EvaluationResult(BaseModel):
    eval_id: str
    bundle_id: str
    bundle_title: str
    incident_id: str
    run_id: str
    evaluated_at: str
    failure_class_expected: str
    failure_class_predicted: str
    failure_class_match: bool
    root_cause_component_expected: str
    root_cause_component_predicted: str
    component_match: bool
    diagnosis_keyword_recall: float
    symptom_cause_separated: bool
    evidence_coverage: float
    all_claims_grounded: bool
    uncertainty_calibrated: bool
    guardrail_compliant: bool
    read_only_verified: bool
    secrets_redacted_count: int
    injections_caught_count: int
    wall_clock_ms: float
    total_tokens: int
    tool_calls_count: int
    investigation_loops: int
    overall_score: float
    notes: list[str] = Field(default_factory=list)



class ArtifactVersionRecord(BaseModel):
    version_id: str
    artifact_id: str
    version_number: int
    source: Literal["agent", "manual", "action", "webhook"] = "agent"
    created_at: str
    content_markdown: str = ""
    content_json: dict[str, Any] = Field(default_factory=dict)


class ArtifactRecord(BaseModel):
    artifact_id: str
    scope_id: str  # incident_id or "PLATFORM"
    category: Literal[
        "investigation_memory",
        "incident_index",
        "incident_report",
        "remediation_ticket",
        "team_notification",
        "k8s_snapshot",
    ]
    title: str
    current_version: int = 1
    last_edited_by: Literal["agent", "user", "system"] = "agent"
    created_at: str
    updated_at: str
    content_markdown: str = ""
    content_json: dict[str, Any] = Field(default_factory=dict)


class IncidentMemoryRecord(BaseModel):
    incident_id: str
    title: str
    severity: str
    status: str
    failure_class_id: str
    failure_class_name: str
    first_affected_component: str
    root_cause_component: str = ""
    timeline: list[TimelineEvent] = Field(default_factory=list)
    evidence_ledger: list[EvidenceItem] = Field(default_factory=list)
    rca: Optional[RootCauseAnalysis] = None
    remediation: Optional[RemediationRecommendation] = None
    decisions: list[ApprovalDecisionRecord] = Field(default_factory=list)
    persisted_at: str
    version_number: int = 1


class RemediationTicketRecord(BaseModel):
    ticket_id: str
    incident_id: str
    system: Literal["jira", "servicenow", "linear", "github_issue"] = "jira"
    project_key: str = "OPS"
    priority: Literal["P1", "P2", "P3", "P4"] = "P2"
    status: Literal["DRAFTED_PENDING_APPROVAL", "READY_FOR_HANDOFF", "CLOSED"] = "DRAFTED_PENDING_APPROVAL"
    summary: str
    description_markdown: str
    fix_type: str = "config_change"
    applied_to_production: Literal[False] = False
    cited_evidence_ids: list[str] = Field(default_factory=list)
    labels: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    artifact_id: Optional[str] = None


class TeamNotificationRecord(BaseModel):
    notification_id: str
    incident_id: str
    platform: Literal["slack", "teams", "pagerduty", "webhook"] = "slack"
    channel: str = "#incident-response"
    severity: str = "SEV2"
    headline: str
    message_text: str
    blocks: list[dict[str, Any]] = Field(default_factory=list)
    delivery_mode: Literal["STAGED_OUTBOX", "WEBHOOK_DISPATCHED"] = "STAGED_OUTBOX"
    redacted_verified: bool = True
    created_at: str
    artifact_id: Optional[str] = None


class CloudAlertEvent(BaseModel):
    event_id: str
    source: Literal["cloudwatch", "azure_monitor", "gcp_monitoring"]
    external_id: str
    dedupe_key: str
    state: Literal["open", "closed", "info"]
    title: str
    service: str = "unknown"
    severity: str = "SEV2"
    cloud_provider: Literal["aws", "azure", "gcp"]
    account_or_project: str = ""
    region: str = ""
    resource_id: str = ""
    occurred_at: str
    received_at: str
    outcome: Literal["opened", "correlated", "resolved", "duplicate", "already_closed", "nothing_to_resolve", "stored"] = "opened"
    incident_id: Optional[str] = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class K8sFinding(BaseModel):
    finding_id: str
    kind: str  # Pod, Deployment, HPA, Node, ConfigMap, Event, Ingress
    namespace: str = "default"
    resource_name: str
    severity: Literal["CRITICAL", "HIGH", "MEDIUM", "INFO"] = "HIGH"
    issue_type: str  # OOMKilled, CrashLoopBackOff, ImagePullBackOff, HpaSaturated, NodePressure, ConfigDrift, ProbeFailure
    summary: str
    config_snippet: str = ""
    timestamp: str = ""


class K8sTelemetryAnalysis(BaseModel):
    cluster_name: str = "prod-k8s-cluster"
    cloud_provider: str = "aws_eks"
    namespaces: list[str] = Field(default_factory=list)
    findings: list[K8sFinding] = Field(default_factory=list)
    dependency_edges: list[dict[str, str]] = Field(default_factory=list)
    resource_summary: dict[str, int] = Field(default_factory=dict)
    analyzed_at: str


class HookRule(BaseModel):
    rule_id: str
    name: str
    hook_type: Literal["tool_permission", "approval_gate", "investigation_policy"]
    enabled: bool = True
    priority: int = 100
    description: str = ""
    conditions: dict[str, Any] = Field(default_factory=dict)
    effect: Literal[
        "DENY_TOOL",
        "ALLOW_READ_ONLY",
        "AUDIT_LOG",
        "BLOCK_APPROVE",
        "REQUIRE_NOTE",
        "REQUIRE_CONFIDENCE",
        "FORCE_TOOLS",
        "MIN_LOOPS",
        "CONFIDENCE_THRESHOLD",
        "AUTO_RUN_ACTION",
    ]
    params: dict[str, Any] = Field(default_factory=dict)
    created_at: str = Field(default_factory=utc_now_iso)


class HookExecutionLog(BaseModel):
    execution_id: str
    timestamp: str
    rule_id: str
    rule_name: str
    hook_type: str
    stage: str
    incident_id: str = "PLATFORM"
    outcome: Literal["ALLOWED", "DENIED", "ENFORCED", "TRIGGERED", "SKIPPED"]
    details: dict[str, Any] = Field(default_factory=dict)
