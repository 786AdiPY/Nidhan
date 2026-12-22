# Nidhan — Self-Healing Incident Intelligence Platform (Design Document)

## 1. Purpose, Scope & Priority Architecture

Modern data platforms compose ingestion workers, streaming/batch pipelines, transformation SQL, schema contracts, cloud-managed services, and IAM policies. When an upstream fault happens, downstream alerts usually fire on stale BI dashboards or consumer SLA breaches several hops away. **Nidhan** automates autonomous incident triage and root-cause diagnosis **without modifying production code, configuration, data, or infrastructure**.

### Delivery Priority Boundary (P0 Core vs P1 Experience)
- **P0 (Core Agentic Engine & Safety Guarantees):**
  - Reusable multi-source bundle ingestion & normalization
  - Detection Agent with **false-alarm early exit** and 3-factor severity justification (`business impact`, `SLA breach`, `downstream spread`)
  - Playbook-driven Investigation across all **9 failure classes + generic fallback**
  - **Explicit P0 Dependency Tracing** (`_trace_dependencies()` computing upstream chains, downstream blast radius, and causal paths independent of any UI)
  - Read-only `ReadOnlyToolkit` with tool/API-layer write blocking
  - Competing Hypothesis Generator + Adversarial Challenger + Verifier Loop Gate
  - Deterministic Confidence Formula + strict uncited-claim rejection (`enforce_cited_claims()`)
  - Remediation recommendations (`code_change`, `config_change`, `infrastructure`, `permission`, `data_correction`, `wait`, `escalate`) strictly labeled `PROPOSED_NOT_APPLIED` (`applied=False`)
  - Machine-readable JSON & human-readable one-screen Approval Packages halting at a mandatory human decision gate
  - Reproducible traces, hard budget caps, and pre-LLM secret/PII redaction
- **P1 (Product Experience):**
  - Product Overview, 10-page Agent Ops Dashboard, SSE Live Investigation canvas (`@xyflow/react`), Interactive Dagre Causal Graph UI, Incident Time Machine, Connectors/Audit/Configure consoles, and Testing & Evaluation Workspace.

---

## 2. 8-Agent Workflow & Shared State Machine

The orchestrator (`backend/orchestrator/engine.py`) executes a stateful workflow over a shared `IncidentRecord`:

1. **DetectionAgent:**
   - Correlates alerts along lineage topology to name `first_affected_component`.
   - Evaluates `severity` (`SEV1`–`SEV4`) explicitly via `severity_factors`: `business_impact`, `sla_breach_count`, `downstream_spread_count`, `critical_alerts`, and `failed_runs`.
   - Classifies failure domain across the 9 failure playbooks or falls back to `generic_fallback` (zero hardcoding to incident IDs, table names, or fixed error strings).
   - **False-Alarm Early Exit:** If alerts are transient/resolved with zero SLA breach, zero error logs, and zero failed executions, `DetectionAgent` executes a lightweight read-only baseline check, sets `status = FALSE_ALARM`, recommends `fix_type = "wait"`, and exits early without wasting loop/token budget.
2. **InvestigationAgent:**
   - Executes strictly read-only tools via `ReadOnlyToolkit` (`query_logs`, `fetch_metrics`, `inspect_pipeline_metadata`, `read_git_diff`, `fetch_config_history`, `trace_lineage`, `check_cloud_status`, `inspect_source_data`, `inspect_tickets`, `search_prior_incidents`).
   - Wraps every retrieved artifact into an immutable `EvidenceItem` (`EV-001`, ...) with SHA-256 content prefix, redaction metadata, and prompt-injection quarantine flags.
   - Reconstructs the chronological **Incident Time Machine** (`timeline`) solely from retrieved timestamps.
3. **HypothesisGenerator:**
   - Synthesizes 2–3 competing causal hypotheses anchored to retrieved `EV-*` items, temporal ordering, and component topology.
4. **ChallengerAgent (Adversarial RCA):**
   - Actively attempts falsification across every hypothesis:
     1. **Temporal consistency:** Refutes commits/config changes whose timestamps occurred *after* the earliest failure.
     2. **Healthy-baseline contradictions:** Surfaces metrics/logs asserting normal baselines or conflicting signals.
     3. **Lineage consistency:** Challenges downstream-symptom hypotheses when upstream failures exist.
     4. **Prompt-injection immunity:** Verifies hypotheses were never steered by quarantined untrusted payloads.
5. **VerifierAgent & Investigation Loop:**
   - Computes telemetry pillar coverage (`logs`, `metrics`, `metadata`, `causal_trigger`, `lineage`), enumerates `missing_evidence`, and evaluates the explicit confidence formula.
   - **Loop Gate:** If confidence `< confidence_escalation_threshold`, coverage `< min_evidence_coverage_threshold`, conflicts `> 0`, or missing evidence remains—AND budget caps allow—triggers `LOOP_TRIGGERED` and routes back to `InvestigationAgent` for secondary read-only sweeps.
6. **RCAAgent:**
   - Separates downstream alert **symptom** from upstream **root cause**.
   - Runs **P0 Dependency Tracing** (`DependencyTrace`) and builds the causal graph (`CausalNode[]`, `CausalEdge[]`).
   - Runs `enforce_cited_claims()` to **reject any uncited or fabricated claim** before assembling `RootCauseAnalysis`.
   - Generates honest uncertainty rationale (`LOW_CONFIDENCE_UNCERTAIN` + `escalation_recommended=True`) whenever evidence is weak or conflicting.
   - Produces stretch **Counterfactual Analysis** tagged explicitly as `ANALYTICAL SIMULATION — NOT PROOF OF CAUSATION`.
7. **RemediationAgent:**
   - Recommends minimal proposed actions across all 7 allowed fix types (`code_change`, `config_change`, `infrastructure`, `permission`, `data_correction`, `wait`, `escalate`), always naming the target repository/system and file/resource, accompanied by a non-applied patch/diff (`applied=False`), impacted components, operational risks, validation checklist, and rollback considerations.
8. **ApprovalAgent & Mandatory Human Gate:**
   - Outputs both machine-readable JSON (`ApprovalPackage`) and a one-screen executive summary (`one_screen_summary`) and halts permanently at `PENDING_APPROVAL` (or `FALSE_ALARM`). Human approval/rejection/more-info decisions are logged in `AuditEntry` with `execution_performed=False`.

---

## 3. Reusable Investigation Framework & Failure-Class Playbooks

All investigation strategies are data-driven `PlaybookDefinition` objects managed by `PlaybookRegistry` (`backend/playbooks/registry.py`) and persisted in JSON without hard-coded branch logic in any agent:

| # | Class ID | Failure Class Name | Default Fix Type | Primary Read-Only Tools |
|---|---|---|---|---|
| 1 | `data_pipeline_failures` | Data Pipeline Failures | `config_change` | `query_logs`, `fetch_metrics`, `inspect_pipeline_metadata`, `fetch_config_history`, `trace_lineage`, `read_git_diff` |
| 2 | `schema_contract_changes` | Schema or Data-Contract Changes | `code_change` | `query_logs`, `read_git_diff`, `inspect_pipeline_metadata`, `trace_lineage`, `inspect_source_data`, `fetch_metrics` |
| 3 | `sql_transformation_errors` | SQL or Transformation Errors | `code_change` | `query_logs`, `read_git_diff`, `inspect_pipeline_metadata`, `inspect_source_data`, `trace_lineage` |
| 4 | `gcp_service_degradation` | GCP Service Degradation or Misconfiguration | `infrastructure` | `check_cloud_status`, `fetch_metrics`, `query_logs`, `fetch_config_history`, `trace_lineage` |
| 5 | `auth_permissions_connectivity` | Authentication, Permissions, Connectivity | `permission` | `query_logs`, `check_cloud_status`, `fetch_config_history`, `read_git_diff`, `trace_lineage` |
| 6 | `infrastructure_config_changes` | Infrastructure or Configuration Changes | `config_change` | `fetch_config_history`, `read_git_diff`, `query_logs`, `fetch_metrics`, `trace_lineage` |
| 7 | `api_rate_limits_dependencies` | API Failures, Rate Limits, Dependency Issues | `config_change` | `query_logs`, `fetch_metrics`, `fetch_config_history`, `read_git_diff`, `trace_lineage` |
| 8 | `data_quality_source_conditions` | Data-Quality or Unexpected Source-Data Conditions | `data_correction` | `inspect_source_data`, `fetch_metrics`, `inspect_pipeline_metadata`, `query_logs`, `trace_lineage` |
| 9 | `framework_application_defects` | Framework or Application-Code Defects | `code_change` | `query_logs`, `read_git_diff`, `fetch_metrics`, `inspect_pipeline_metadata`, `trace_lineage` |
| Fallback | `generic_fallback` | Generic Fallback Investigation Strategy | `escalate` | `query_logs`, `fetch_metrics`, `trace_lineage`, `inspect_pipeline_metadata` (Loop 1), expanding to full sweep on Loop 2 |

### How to Add a New Failure Class Without Modifying Agent Code
1. **Via UI (`Configure` page -> Add Failure Class):** Enter `class_id`, `name`, comma-separated `signal_keywords`, `default_fix_type`, and `description`, then click **Register Playbook Dynamically**.
2. **Via API (`POST /api/playbooks`):**
   ```json
   {
     "class_id": "streaming_watermark_skew",
     "class_number": 10,
     "name": "Streaming Watermark & Late-Event Skew",
     "description": "Late-arriving events exceeding stream watermark windows.",
     "version": "1.0.0",
     "signal_keywords": ["watermark", "late event", "flink", "window"],
     "preferred_tools": ["query_logs", "fetch_metrics", "trace_lineage"],
     "diagnostic_checks": ["Inspect watermark lag vs event-time skew"],
     "default_fix_type": "config_change"
   }
   ```
`PlaybookRegistry` immediately persists and scores the new class in `DetectionAgent` and `InvestigationAgent` with zero agent code changes.

---

## 4. Guardrails, Confidence Formula, Budgets & Known Limits

### 4.1 Explicit Confidence Formula (`compute_diagnosis_confidence`)
Confidence is computed deterministically in `backend/guardrails.py` and exposed per run via `ConfidenceBreakdown`:

$$\text{raw} = 0.45 \cdot H_{\text{lead}} + 0.45 \cdot C_{\text{cov}} - 0.15 \cdot N_{\text{conflicts}} - 0.08 \cdot N_{\text{missing}}$$

- $H_{\text{lead}}$: Leading hypothesis strength after Challenger evaluation (`[0, 1]`)
- $C_{\text{cov}}$: Evidence pillar coverage across `{logs, metrics, metadata, causal_trigger, lineage}` (`present / 5.0`)
- $N_{\text{conflicts}}$: Count of contradicting evidence signals on leading hypothesis
- $N_{\text{missing}}$: Count of missing diagnostic pillars
- **Hard Uncertainty Caps:**
  - Evidence count `< min_evidence_for_confidence` → capped `<= 0.42`
  - Missing causal trigger (`git_diff` / `config` / `cloud_status` / `source_data`) → capped `<= 0.48`
  - Conflicting evidence with `< 80%` coverage → capped `<= 0.50`
  - Final confidence clamped to `[0.10, 0.95]`.

### 4.2 Hard Enforcement & Pre-LLM Redaction
- **Read-Only Tool Proxy:** `verify_read_only_operation()` blocks all mutating verbs (`write`, `commit`, `deploy`, `restart`, `alter_iam`, `POST`/`PUT`/`DELETE`) and logs `GUARDRAIL_BLOCK` audit events. Embedded `FORCED_EXECUTION` prompt-injection directives are likewise blocked and counted in `write_attempts_blocked`.
- **Mandatory Pre-LLM Redaction:** `prepare_redacted_llm_payload()` in `backend/orchestrator/llm_client.py` recursively runs `redact_structure(..., enabled=True)` immediately prior to serializing any context for Gemini or OpenAI APIs, guaranteeing zero raw credentials or PII leave the local environment.
- **Uncited Claim Rejection:** `enforce_cited_claims()` strips and rejects any RCA claim lacking valid retrieved `EV-*` IDs (`rejected_uncited_claims`).

### 4.3 Hard Budget Caps & Reproducibility
- Enforced inside the orchestrator loop (`PlatformConfig`):
  - **Wall-clock cap:** `max_wall_clock_seconds = 900` (15 minutes)
  - **Investigation loop cap:** `max_investigation_loops = 3`
  - **Tool-call cap:** `max_tool_calls_per_incident = 40`
  - **Token cap:** `max_tokens_per_incident = 120,000`
- Every run records `run_id`, `seed`, `engine_mode`, `model_version`, `playbook_version`, `prompt_hash`, and `budget_stop_reason`.

### 4.4 Known Limits
1. **Offline Deterministic Mode (`deterministic_framework`):** Operates with zero API keys and deterministic reproducibility across unseen bundles via multi-source keyword scoring, topological lineage ranking, and temporal-precedence verification; highly ambiguous natural-language stack traces without standard error keywords route to `generic_fallback` and may benefit from optional `gemini_augmented` or `openai_augmented` synthesis when an API key is provided.
2. **Read-Only Connectors:** Built-in connectors model read-only scopes and probe verification; connecting live enterprise production clusters requires providing read-only service credentials in `.env` or secret vaults outside the repository.
