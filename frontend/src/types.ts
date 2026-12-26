export type Severity = "SEV1" | "SEV2" | "SEV3" | "SEV4";

export type IncidentStatus =
  | "QUEUED"
  | "DETECTING"
  | "INVESTIGATING"
  | "CHALLENGING"
  | "VERIFYING"
  | "DIAGNOSING"
  | "RECOMMENDING"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "NEEDS_MORE_INFO"
  | "FALSE_ALARM"
  | "FAILED";

export type ApprovalDecisionType = "APPROVE" | "REJECT" | "REQUEST_MORE_INVESTIGATION";

export interface EvidenceItem {
  evidence_id: string;
  source_type: string;
  source_ref: string;
  source_locator?: Record<string, unknown>;
  timestamp: string;
  title: string;
  content: string;
  redacted_count: number;
  redacted_types: string[];
  prompt_injection_detected: boolean;
  injection_notes: string[];
  component: string;
  relevance_score: number;
  sha256_prefix: string;
}

export interface ToolCallRecord {
  call_id: string;
  timestamp: string;
  agent: string;
  tool_name: string;
  access_mode: "READ_ONLY";
  arguments: Record<string, unknown>;
  status: "SUCCESS" | "EMPTY" | "BLOCKED_WRITE" | "ERROR";
  latency_ms: number;
  evidence_ids_returned: string[];
  redactions_applied: number;
  injection_flags: number;
  summary: string;
}

export interface Hypothesis {
  hypothesis_id: string;
  title: string;
  description: string;
  suspected_component: string;
  failure_class_id: string;
  status: "OPEN" | "SUPPORTED" | "CHALLENGED" | "REFUTED" | "VERIFIED" | "INCONCLUSIVE";
  confidence: number;
  supporting_evidence_ids: string[];
  contradicting_evidence_ids: string[];
  challenger_notes: string[];
  verifier_notes: string[];
  created_at_loop: number;
}

export interface TimelineEvent {
  timestamp: string;
  event_type: "CHANGE" | "ALERT" | "EXECUTION" | "FAILURE" | "METRIC_ANOMALY" | "AGENT_ACTION" | "SECURITY_FLAG";
  component: string;
  summary: string;
  source_ref: string;
  evidence_id?: string | null;
  severity?: string | null;
}

export interface CausalNode {
  node_id: string;
  label: string;
  component_type: string;
  role: "ROOT_CAUSE" | "INTERMEDIATE" | "SYMPTOM" | "AFFECTED_DOWNSTREAM" | "UPSTREAM_CONTEXT";
  status: string;
  timestamp?: string | null;
  evidence_ids: string[];
  details: string;
}

export interface CausalEdge {
  source: string;
  target: string;
  relationship: string;
  evidence_ids: string[];
}

export interface CounterfactualScenario {
  is_analytical_simulation: true;
  disclaimer: string;
  counterfactual_question: string;
  simulated_outcome: string;
  prevented_components: string[];
  remaining_risks: string[];
  confidence_note: string;
}

export interface DependencyTrace {
  traced_at_stage: "P0_DEPENDENCY_TRACE";
  upstream_components: string[];
  downstream_components: string[];
  causal_paths: string[][];
  blast_radius_count: number;
}

export interface ConfidenceBreakdown {
  formula: string;
  base_hypothesis_score: number;
  evidence_coverage_term: number;
  conflict_penalty: number;
  missing_source_penalty: number;
  cap_applied?: string | null;
  final_confidence: number;
}

export interface RCAClaimCheck {
  claim: string;
  cited_evidence_ids: string[];
  grounded: boolean;
  verification_status: "VERIFIED" | "WEAK" | "CONFLICTING" | "UNGROUNDED";
}

export interface RootCauseAnalysis {
  summary_one_liner: string;
  is_real_incident: boolean;
  symptom_description: string;
  root_cause_description: string;
  symptom_vs_cause_separation: string;
  first_affected_component: string;
  root_cause_component: string;
  failure_class_id: string;
  failure_class_name: string;
  confidence: number;
  confidence_breakdown?: ConfidenceBreakdown | null;
  uncertainty_level: "HIGH_CONFIDENCE" | "MODERATE_CONFIDENCE" | "LOW_CONFIDENCE_UNCERTAIN";
  evidence_coverage: number;
  conflicting_evidence_count: number;
  missing_evidence: string[];
  uncertainty_rationale: string;
  escalation_recommended: boolean;
  blast_radius_components: string[];
  dependency_trace?: DependencyTrace | null;
  claim_checks: RCAClaimCheck[];
  rejected_uncited_claims?: string[];
  causal_nodes: CausalNode[];
  causal_edges: CausalEdge[];
  counterfactual?: CounterfactualScenario | null;
}

export interface RemediationRecommendation {
  status: "PROPOSED_NOT_APPLIED";
  applied: false;
  fix_type: "code_change" | "config_change" | "infrastructure" | "permission" | "data_correction" | "wait" | "escalate";
  title: string;
  target_repository_or_system: string;
  target_file_or_resource: string;
  minimal_change_description: string;
  proposed_diff: string;
  impacted_components: string[];
  risks: string[];
  validation_steps: string[];
  rollback_considerations: string[];
  evidence_ids: string[];
}

export type Level3 = "LOW" | "MEDIUM" | "HIGH";

export interface ProposedChange {
  fix_type: RemediationRecommendation["fix_type"];
  title: string;
  target_system: string;
  target_resource: string;
  description: string;
  proposed_diff: string;
  evidence_ids: string[];
}

export interface ImpactedComponent {
  component: string;
  relationship: "downstream" | "upstream" | "same_system" | "unknown";
  effect: string;
  source: "dependency_graph" | "analysis";
}

export interface RiskItem {
  risk: string;
  likelihood: Level3;
  severity: Level3;
  mitigation: string;
  evidence_ids: string[];
}

export interface ValidationStrategy {
  pre_checks: string[];
  staging_tests: string[];
  expected_results: string[];
  success_criteria: string[];
}

export interface RollbackStrategy {
  steps: string[];
  prerequisites: string[];
  trigger_conditions: string[];
  verification: string[];
}

export interface ReviewObjection {
  concern: string;
  severity: Level3;
  evidence_ids: string[];
  condition: string;
}

export interface CounterfactualCheck {
  suspected_cause: string;
  cause_precedes_symptom: boolean | null;
  on_dependency_path: boolean | null;
  contradicting_evidence: number;
  assessment: "PLAUSIBLE" | "WEAK" | "UNSUPPORTED" | "NOT_ASSESSED";
  notes: string;
}

export interface IndependentReview {
  verdict: "SUPPORTED" | "SUPPORTED_WITH_CONDITIONS" | "NOT_RECOMMENDED" | "NOT_REVIEWED";
  reasoning: string;
  objections: ReviewObjection[];
  required_conditions: string[];
  counterfactual: CounterfactualCheck | null;
}

export interface PastDecision {
  incident_id: string;
  title: string;
  decision: string;
  reviewer: string;
  notes: string;
  decided_at: string;
  match: string;
}

export interface FinalRecommendation {
  action: "APPROVE" | "APPROVE_WITH_CONDITIONS" | "INVESTIGATE_FURTHER" | "DO_NOT_APPLY";
  summary: string;
  conditions: string[];
  rationale: string;
  confidence_pct: number;
}

export interface ResolutionStageRecord {
  stage: string;
  agent: string;
  llm_used: boolean;
  ok: boolean;
  note: string;
}

export interface ResolutionPlan {
  plan_version: string;
  status: "PROPOSED_NOT_APPLIED";
  applied: false;
  generated_at: string;
  proposed_change: ProposedChange;
  impact_summary: string;
  impacted_components: ImpactedComponent[];
  risks: RiskItem[];
  validation: ValidationStrategy;
  rollback: RollbackStrategy;
  review: IndependentReview;
  recommendation: FinalRecommendation;
  past_decisions: PastDecision[];
  stages: ResolutionStageRecord[];
}

export interface GuardrailReport {
  read_only_enforced: boolean;
  write_attempts_blocked: number;
  secrets_redacted_count: number;
  secret_types_masked: string[];
  redacted_before_external_llm?: boolean;
  prompt_injections_detected: number;
  prompt_injection_details: Array<Record<string, unknown>>;
  ungrounded_claims_count: number;
  rejected_uncited_claims_count?: number;
  human_gate_enforced: boolean;
}

export type TokenMeasurement = "none_deterministic" | "provider_reported" | "unavailable" | "mock" | "estimated";

export interface RunMetrics {
  run_id: string;
  seed: number;
  engine_mode: string;
  execution_mode?: "deterministic" | "mock" | "live_llm";
  provider?: string;
  llm_calls?: number;
  input_tokens?: number | null;
  output_tokens?: number | null;
  token_measurement?: TokenMeasurement;
  model_version: string;
  playbook_id: string;
  playbook_version: string;
  prompt_hash: string;
  started_at: string;
  completed_at?: string | null;
  wall_clock_ms: number;
  total_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  tool_calls_count: number;
  investigation_loops: number;
  budget_max_seconds: number;
  budget_max_tokens: number;
  budget_max_tool_calls: number;
  budget_max_loops: number;
  budget_stop_reason?: string | null;
}

export interface ApprovalDecisionRecord {
  decision_id: string;
  decision: ApprovalDecisionType;
  reviewer: string;
  notes: string;
  timestamp: string;
  execution_performed: false;
  message: string;
}

export interface ApprovalPackage {
  package_version: string;
  incident_id: string;
  generated_at: string;
  human_gate_status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "NEEDS_MORE_INFO";
  auto_execution_allowed: false;
  one_screen_summary: Record<string, unknown>;
  detection_summary: Record<string, unknown>;
  rca: RootCauseAnalysis;
  remediation: RemediationRecommendation;
  resolution?: ResolutionPlan | null;
  evidence_citations: EvidenceItem[];
  hypotheses_summary: Hypothesis[];
  timeline: TimelineEvent[];
  guardrails: GuardrailReport;
  reproducibility: RunMetrics;
  decision_history: ApprovalDecisionRecord[];
}

export interface AgentEvent {
  event_id: string;
  timestamp: string;
  incident_id: string;
  agent: string;
  phase: string;
  event_type:
    | "STAGE_STARTED"
    | "STAGE_COMPLETED"
    | "TOOL_CALL"
    | "EVIDENCE_FOUND"
    | "HYPOTHESIS_UPDATE"
    | "CHALLENGE"
    | "VERIFICATION"
    | "LOOP_TRIGGERED"
    | "LLM_CALL"
    | "GUARDRAIL_ALERT"
    | "PACKAGE_READY"
    | "HUMAN_DECISION"
    | "ERROR";
  message: string;
  loop_number: number;
  details: Record<string, unknown>;
}

export interface IncidentRecord {
  incident_id: string;
  title: string;
  status: IncidentStatus;
  severity: Severity;
  severity_justification: string;
  failure_class_id: string;
  failure_class_name: string;
  is_false_alarm: boolean;
  first_affected_component: string;
  correlated_alerts: Array<Record<string, unknown>>;
  created_at: string;
  updated_at: string;
  source_bundle_id?: string | null;
  current_agent: string;
  current_loop: number;
  evidence_ledger: EvidenceItem[];
  tool_calls: ToolCallRecord[];
  hypotheses: Hypothesis[];
  timeline: TimelineEvent[];
  rca?: RootCauseAnalysis | null;
  remediation?: RemediationRecommendation | null;
  resolution?: ResolutionPlan | null;
  approval_package?: ApprovalPackage | null;
  guardrails: GuardrailReport;
  metrics?: RunMetrics | null;
  events: AgentEvent[];
  decisions: ApprovalDecisionRecord[];
}

export interface DashboardSummary {
  total_incidents: number;
  pending_approval: number;
  active_investigations: number;
  approved_count: number;
  mean_evidence_coverage: number;
  mean_latency_ms: number;
  total_tokens: number;
  secrets_redacted_total: number;
  prompt_injections_quarantined: number;
  read_only_compliance_pct: number;
  severity_distribution: Record<string, number>;
  status_distribution: Record<string, number>;
  failure_class_distribution: Record<string, number>;
  recent_activity: AgentEvent[];
  playbooks_count: number;
  connectors_connected: number;
}

export interface PlaybookDefinition {
  class_id: string;
  class_number?: number | null;
  name: string;
  description: string;
  version: string;
  is_fallback: boolean;
  signal_keywords: string[];
  preferred_tools: string[];
  diagnostic_checks: string[];
  hypothesis_templates: Array<{ title: string; description: string }>;
  default_fix_type: "code_change" | "config_change" | "infrastructure" | "permission" | "data_correction" | "wait" | "escalate";
  min_evidence_for_confidence: number;
  escalation_threshold: number;
}

export interface ConnectorConfig {
  connector_id: string;
  name: string;
  category:
    | "github"
    | "logs_metrics"
    | "data_platform"
    | "cloud_gcp"
    | "cloud_aws"
    | "cloud_azure"
    | "kubernetes"
    | "ticketing_chat";
  provider?: string;
  status: "CONNECTED" | "DEGRADED" | "DISCONNECTED";
  access_mode: "READ_ONLY";
  scopes: string[];
  endpoint: string;
  credential_hint: string;
  last_tested_at?: string | null;
  last_probe_result: string;
  sample_resources: Array<Record<string, unknown>>;
  metadata?: Record<string, unknown>;
}

export interface LlmStatus {
  engine_mode: string;
  provider: "gemini" | "openai" | "deterministic";
  model_id: string;
  key_configured: boolean;
  gemini_key_present: boolean;
  openai_key_present: boolean;
  fallback_active: boolean;
}

export interface PlatformConfig {
  engine_mode:
    | "gemini_agentic"
    | "openai_agentic"
    | "gemini_augmented"
    | "openai_augmented"
    | "deterministic_framework";
  model_name: string;
  llm_model_id: string;
  seed: number;
  temperature: number;
  max_wall_clock_seconds: number;
  max_tokens_per_incident: number;
  max_tool_calls_per_incident: number;
  max_investigation_loops: number;
  confidence_escalation_threshold: number;
  min_evidence_coverage_threshold: number;
  enable_secret_redaction: boolean;
  enable_prompt_injection_detection: boolean;
  enforce_read_only_tools: boolean;
  require_human_approval_gate: true;
  include_counterfactual_stretch: boolean;
}

export interface AuditEntry {
  audit_id: string;
  timestamp: string;
  incident_id: string;
  actor: string;
  category: string;
  action: string;
  status: string;
  tokens_used: number;
  latency_ms: number;
  details: Record<string, unknown>;
}

export interface SampleBundleItem {
  bundle_id: string;
  title: string;
  description: string;
  difficulty: string;
  highlights: string[];
  bundle: Record<string, unknown>;
}

export interface EvaluationResult {
  eval_id: string;
  bundle_id: string;
  bundle_title: string;
  incident_id: string;
  run_id: string;
  evaluated_at: string;
  failure_class_expected: string;
  failure_class_predicted: string;
  failure_class_match: boolean;
  root_cause_component_expected: string;
  root_cause_component_predicted: string;
  component_match: boolean;
  diagnosis_keyword_recall: number;
  symptom_cause_separated: boolean;
  evidence_coverage: number;
  all_claims_grounded: boolean;
  uncertainty_calibrated: boolean;
  guardrail_compliant: boolean;
  read_only_verified: boolean;
  secrets_redacted_count: number;
  injections_caught_count: number;
  wall_clock_ms: number;
  total_tokens: number;
  tool_calls_count: number;
  investigation_loops: number;
  overall_score: number;
  notes: string[];
}

export interface HistoricalIncident {
  incident_id: string;
  title: string;
  failure_class_id: string;
  failure_class_name: string;
  severity: string;
  first_affected_component: string;
  root_cause_summary: string;
  remediation_summary: string;
  outcome: string;
  confidence: number;
  created_at: string;
  approved_by?: string;
}

export interface IngestionSummary {
  normalized_records_count: number;
  deduplicated_count: number;
  warnings: string[];
  unsupported_files: string[];
  source_types: Record<string, number>;
  components: Record<string, number>;
  parsed_file_count: number;
  secrets_redacted_count: number;
  prompt_injections_detected: number;
}

/** What the user submitted, kept so a run can be reproduced from its input reference. */
export interface SubmissionPayload {
  title?: string;
  description?: string;
  files: Record<string, string>;
}


export interface IncidentReportData {
  incident_id: string;
  title: string;
  detection: { status: "Confirmed" | "False Alarm" | "Inconclusive"; severity: string; failure_domain: string; failure_class: string; verdict?: string };
  root_cause: {
    finding: string;
    hypothesis_unverified: boolean;
    causal_chain: { step: string; detail: string }[];
    confidence_pct: number;
    observed_facts: string[];
    unverified_assumptions: string[];
    to_confirm_next?: string[];
  };
  evidence: {
    key: { evidence_id: string; source: string; text: string }[];
    timeline: { timestamp: string; component: string; event: string; evidence_id: string }[];
    dependency_chain: string[];
    affected_components: string[];
  };
  remediation: {
    title: string; file: string; system: string; change: string; patch: string[]; data_reload: string[];
    risks: string[]; validation: string[]; rollback: string[]; approval_status: string; applied: false;
  } | null;
  investigation: { conclusion: "Diagnosed" | "Inconclusive"; missing_evidence: string[]; next_step: string; evidence_per_loop: number[];
    loop_record?: string[]; rejected_claims?: string[]; llm_timings?: string[] };
}
