# SHAASTRA 2027 — Design Document

## 1. System Architecture & 8-Agent Workflow

The platform separates **Product Overview**, the **10-page Agentic Operations Dashboard**, and the **Testing & Evaluation Workspace** above a unified Python/FastAPI orchestrator (`backend/orchestrator/engine.py`).

1. **DetectionAgent**: Correlates incoming alerts across dependency topology, filters transient false alarms, classifies into 9 failure-class playbooks (or `generic_fallback`), assigns justified severity, and names the first affected component.
2. **InvestigationAgent**: Executes strictly read-only tools via `ReadOnlyToolkit`, producing hashed, sanitized `EvidenceItem` records (`EV-*`) and assembling the chronological **Incident Time Machine**.
3. **HypothesisGenerator**: Builds competing causal hypotheses dynamically from retrieved evidence timestamps, component lineage, and playbook templates (zero incident-ID or table-name hardcoding).
4. **ChallengerAgent (Adversarial RCA)**: Attempts falsification via temporal ordering checks (rejecting post-failure commits), healthy-baseline contradiction detection, lineage direction checks, and prompt-injection immunity verification.
5. **VerifierAgent**: Audits telemetry pillar coverage (`logs`, `metrics`, `metadata`, `change/cloud/source`, `lineage`), checks conflicts, and triggers **Investigation Loops** back to `InvestigationAgent` when evidence is weak or incomplete.
6. **RCAAgent**: Separates downstream alert symptoms from upstream root cause, builds the **Causal Intelligence Graph**, enforces 100% `EV-*` citation grounding via `verify_claims_grounding()`, reports honest uncertainty when gaps remain, and constructs an analytical counterfactual scenario.
7. **RemediationAgent**: Generates minimal proposed patches/actions (`status="PROPOSED_NOT_APPLIED"`, `applied=False`) with risks, validation steps, and rollback considerations—defaulting to `escalate` when uncertainty is high.
8. **ApprovalAgent**: Packages machine-readable JSON + human-readable one-screen summaries and halts at the mandatory human decision gate (`PENDING_APPROVAL`).

## 2. Reusable Failure-Class Framework & Adding New Classes

Playbooks live in `backend/playbooks/registry.py` (persisted as JSON in `.platform_data/playbooks.json`). Adding a 10th or Nth failure class requires zero agent code modifications—either submit `POST /api/playbooks` or use the **Configure -> Add Failure Class** UI form with `class_id`, `name`, `signal_keywords`, `preferred_tools`, `diagnostic_checks`, and `default_fix_type`. Unmatched incidents route automatically to `generic_fallback`.

## 3. Guardrails & Enforcement Boundaries

- **Read-Only Tool Proxy (`backend/guardrails.py`)**: `verify_read_only_operation()` rejects any mutating/write verb (`write`, `commit`, `deploy`, `restart`, `alter_iam`, `POST`/`PUT`/`DELETE`) at the tool-execution layer, independent of prompts.
- **Secret & PII Redaction**: `redact_sensitive_text()` masks GitHub/Google/AWS/API tokens, JWTs, DSN passwords, and emails before persistent storage, packaging, or optional LLM calls.
- **Untrusted Input Handling**: `detect_prompt_injection()` scans logs, commits, and tickets for override/exfiltration/forced-verdict payloads, quarantines matching snippets, and records `INJECTION_FLAG` audit entries.
- **Known Limits**: Deterministic offline framework mode achieves zero-key reproducibility across unseen bundles using keyword + topology + temporal heuristics; complex novel multi-service semantic reasoning benefits from enabling `gemini_augmented` or `openai_augmented` mode in Configure with a valid API key.
