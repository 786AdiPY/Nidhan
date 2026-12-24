# NIRNAY — Project Status Report

**Last Verified:** 2026-12-24  
**Repository:** `c:\Hackathons\Shaastra` (branch `main`, latest commit `f6155d6` + local uncommitted updates)  
**Product:** **NIRNAY** — Self-Healing Incident Intelligence Platform (*Agentic Incident Intelligence*)

---

## 1. Executive Summary

**NIRNAY** is an evidence-grounded, read-only multi-agent incident investigation platform with a mandatory human approval gate. Starting from initial platform scaffolding (`f608501`), the project has progressed through 14 commits (plus current uncommitted CLI/UI refinements) into a full-stack system featuring:

- **8-agent stateful investigation orchestrator** with hypothesis competition, adversarial falsification, verifier-driven re-investigation loops, dependency tracing, and uncited-claim rejection.
- **Hard read-only & security guardrails** enforced in code (`ReadOnlyToolkit`, pre-LLM secret/PII redaction, prompt-injection quarantine, and hard budget caps).
- **SQLite persistence & cross-restart memory** (`nirnay.db`), automated postmortem/ticketing/notification actions, multi-cloud webhook ingestion, Kubernetes cluster analysis, and extensibility policy hooks.
- **Interactive React + Vite + Tailwind Web Console** (`ProductOverview` + 9-page `Agent Ops` workbench with ReactFlow & Dagre visualizations and real-time SSE streaming) deployed across **Vercel** + **Render**.
- **Standalone Terminal CLI** (`nirnay.py` / `backend.cli`) with an interactive wizard, file/stdin/inline-signal ingestion, live step streaming, and terminal human-gate approval.
- **Verified quality:** All **22** automated `pytest` tests and the **frontend TypeScript + Vite production build** pass as of 2026-12-24.

---

## 2. Development Timeline (Git Milestones + Current Working Tree)

| Phase | Milestone / Commit(s) | Key Achievements |
|---|---|---|
| **1. Core Platform & P0 Engine** | `f608501`, `7539f73` | Built FastAPI backend, 8-agent orchestrator, 9+1 playbooks, `ReadOnlyToolkit`, false-alarm early exit, P0 `_trace_dependencies()`, deterministic confidence formula, `enforce_cited_claims()`, pre-LLM redaction, hard budget caps, deliverables generator, and test suite. |
| **2. Persistence, Cloud, K8s & Hooks** | `d1eb002`, `ed3df6b` | Added SQLite artifact/memory persistence (`nirnay.db`), automated actions (reports, Jira/ServiceNow/Linear/GitHub tickets, Slack/Teams/PagerDuty notifications), multi-cloud connectors, Kubernetes analyzer, CloudWatch/Azure/GCP webhook ingestion, hook engine, and challenger/classification fixes. |
| **3. Primary LLM & Honest Probing** | `98e7239` | Upgraded primary pipeline to support multi-agent Gemini/OpenAI reasoning (`gemini_agentic` / `openai_agentic`) with automatic deterministic zero-key fallback and honest connector probing (`DISCONNECTED` when env/credentials are absent). |
| **4. UI, Visualizations & Rebrand** | `4e0c4e9`, `fcc4493`, `4009cbf`, `df84235`, `2a557b0`, `9cf68ac`, `4774dbb` | Added `Cmd+K` palette, `@xyflow/react` 8-agent workflow canvas, `@dagrejs/dagre` Causal Graph, Incident Time Machine, merged standalone RCA page into Investigation, styled readable light/navy palette, and finalized **NIRNAY** branding. |
| **5. Split Cloud Deployment** | `dfddbd0`, `f6155d6` | Configured Vercel SPA routing (`frontend/vercel.json`) and CORS + direct Render API routing (`https://nirnay-1uup.onrender.com` <-> `https://frontend-sigma-eight-44.vercel.app`). |
| **6. CLI Runner & Streamlined UI** | *Uncommitted on `main`* | Added `nirnay.py` entrypoint, expanded `backend/cli.py` (raw logs, stdin, `--signal`, `--sample`, interactive wizard, `--save`), added `--cli`/`-CliOnly` flags to `setup.sh`/`setup.ps1`, updated `README.md`, removed standalone `TestingEval.tsx` (routing CTAs to `Investigation` + `IngestModal`), and added CLI tests. |

---

## 3. Implemented Capabilities by Subsystem

### 3.1 8-Agent Orchestrator & Reasoning Pipeline (`backend/orchestrator/engine.py`)
1. **DetectionAgent:** Correlates alerts via topological lineage ranking (`_compute_topology_ranks`), scores severity (`SEV1`–`SEV4`) across business impact, SLA breaches, and downstream spread, classifies failure class, and exits early on transient noise (`FALSE_ALARM`, `fix_type = "wait"`).
2. **InvestigationAgent:** Executes strictly read-only tools via `ReadOnlyToolkit` (`backend/orchestrator/tools.py` — 13 allowed tools covering logs, metrics, pipeline metadata, Git diffs, config history, lineage, cloud status, source data, prior incidents, tickets, K8s telemetry/config, and investigation memory) and constructs the chronological `timeline`.
3. **HypothesisGenerator:** Proposes 2–3 competing causal hypotheses anchored to retrieved `EV-*` evidence items.
4. **ChallengerAgent:** Stress-tests hypotheses via temporal precedence checks, healthy-baseline contradictions, lineage consistency, and prompt-injection immunity.
5. **VerifierAgent & Loop Gate:** Measures 5-pillar coverage (`logs`, `metrics`, `metadata`, `causal_trigger`, `lineage`) and loops back to `InvestigationAgent` (`LOOP_TRIGGERED`) when evidence is insufficient or conflicting within budget limits.
6. **RCAAgent:** Separates symptom from root cause, runs P0 `_trace_dependencies()`, builds causal graphs (`CausalNode[]`, `CausalEdge[]`), strips uncited claims via `enforce_cited_claims()`, surfaces `LOW_CONFIDENCE_UNCERTAIN` when evidence is weak, and drafts labeled counterfactual simulations.
7. **RemediationAgent:** Generates minimal proposed fixes across 7 types (`code_change`, `config_change`, `infrastructure`, `permission`, `data_correction`, `wait`, `escalate`) with `applied = False`, diff previews, validation steps, and rollback guidance.
8. **ApprovalAgent:** Emits JSON + one-screen `ApprovalPackage` and halts at `PENDING_APPROVAL` (or `FALSE_ALARM`) for mandatory human authorization.

### 3.2 Guardrails, Redaction & Budgets (`backend/guardrails.py`, `backend/orchestrator/llm_client.py`)
- **Read-Only Tool/API Enforcement:** `verify_read_only_operation()` blocks mutating verbs (`FORBIDDEN_WRITE_VERBS`) and raises `ReadOnlyViolationError`.
- **Secret & PII Redaction:** `redact_sensitive_text()` / `redact_structure()` masks 10 pattern categories (GitHub tokens, AWS keys, Google API keys, `sk-*` keys, Bearer tokens, private key blocks, DB credentials, key-value secrets, emails, SSNs).
- **Pre-LLM Redaction Gate:** `prepare_redacted_llm_payload()` recursively redacts payloads before sending to Gemini or OpenAI APIs.
- **Prompt-Injection Quarantine:** `detect_prompt_injection()` flags untrusted payloads and blocks embedded `FORCED_EXECUTION` directives.
- **Deterministic Confidence Formula & Hard Caps:** `compute_diagnosis_confidence()` combines hypothesis strength, 5-pillar coverage, conflict count, and missing pillars with uncertainty caps (`<= 0.42`, `<= 0.48`, `<= 0.50`, clamped to `[0.10, 0.95]`).
- **Hard Execution Budgets (`PlatformConfig`):** `900s` wall-clock, `120,000` tokens, `40` tool calls, `3` investigation loops.

### 3.3 Extensible Playbooks, Persistence, Cloud, K8s & Automation
- **Data-Driven Playbook Registry (`backend/playbooks/registry.py`):** 9 built-in failure classes + `generic_fallback`, with dynamic runtime creation/persistence via `POST /api/playbooks` without modifying agent code.
- **SQLite Persistence & Investigation Memory (`backend/persistence.py`, `backend/store.py`):** WAL-mode SQLite database (`.platform_data/nirnay.db`) storing versioned artifacts (`artifacts`, `artifact_versions`), incident states, audit entries, evaluations, compact `IncidentIndex`, and searchable per-incident `InvestigationMemory`.
- **Automated Actions (`backend/actions.py`):** Postmortem report generation (`/api/incidents/{id}/actions/report`), gated ticket drafts (`/api/incidents/{id}/actions/ticket`), and team notifications (`/api/incidents/{id}/actions/notify`) with mandatory redaction.
- **Multi-Cloud Connectors & Webhook Ingestion (`backend/connectors_cloud.py`, `backend/alert_ingestion.py`):** 8 read-only connectors (GitHub, Logs/Metrics, Data Platform, GCP, AWS, Azure, Kubernetes, Jira/Slack/Teams) with honest environment/network probing, plus idempotent webhook ingestion (`/api/alerts/ingest/{source}`) for CloudWatch, Azure Monitor, and GCP Monitoring.
- **Kubernetes Analyzer (`backend/k8s.py`):** Read-only inspection of pods, deployments, HPAs, nodes, ConfigMaps, ingresses, and cluster events (`/api/kubernetes/*`).
- **Extensibility Hook Engine (`backend/hooks.py`):** Auditable rules across `tool_permission`, `investigation_policy`, and `approval_gate` (`/api/hooks`).

### 3.4 Web Frontend, CLI & Deployment
- **Frontend (`frontend/`):** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 with:
  - `ProductOverview` landing showcase with live platform status and interactive workflow walkthrough.
  - `Agent Ops` console with 9 pages: `Overview`, `Incident Inbox`, `Investigation` (ReactFlow agent graph, Dagre Causal Graph RCA tab, Incident Time Machine, Evidence Ledger, Hypotheses, Tool Calls, Bundle Upload), `Remediation` (patch diff viewer), `Approval Centre`, `History`, `Connectors`, `Audit Log`, and `Configure` (LLM keys, budgets, dynamic playbooks).
  - Global `Cmd+K` / `Ctrl+K` `CommandPalette` and `IngestModal`, plus live SSE updates (`/api/incidents/{id}/stream`).
  - Configured split deployment: Vercel UI (`https://frontend-sigma-eight-44.vercel.app`) + Render FastAPI backend (`https://nirnay-1uup.onrender.com`).
- **CLI (`nirnay.py`, `backend/cli.py`) & Setup (`setup.ps1`, `setup.sh`, `run.py`):**
  - Supports `interactive`, `run` (JSON bundles, `--sample`, `--log-file`, `--signal`, `--log`, stdin `-`/`--stdin`, `--engine`, `--save`, `--decide`, `--json`), `samples`, `status`, and `export-deliverables`.

---

## 4. Practice Bundle Deliverables & Evaluation Benchmarks

From `deliverables/USAGE_DECLARATION.md` and `deliverables/usage_declaration.json` (generated in default zero-key deterministic fallback mode across `BUNDLE-001`–`BUNDLE-007`):

- **Aggregate Totals (7 bundles):** `64,510` tokens | `57` read-only tool calls | `53.12 ms` total wall-clock runtime.
- **Deliverable Files:** `deliverables/packages/BUNDLE-001_approval_package.{json,md}` .. `BUNDLE-007` and `deliverables/traces/BUNDLE-001_reasoning_trace.json` .. `BUNDLE-007`.

| Bundle | Failure Class | Severity | Status | Confidence | Fix Type | Tokens | Tool Calls | Loops | Latency (ms) | Eval Score |
|---|---|---|---|---:|---|---:|---:|---:|---:|---:|
| `BUNDLE-001` | `schema_contract_changes` | SEV1 | `PENDING_APPROVAL` | 85% | `code_change` | 7,810 | 7 | 1 | 14.19 | 100.0 |
| `BUNDLE-002` | `data_pipeline_failures` | SEV1 | `PENDING_APPROVAL` | 85% | `config_change` | 7,810 | 7 | 1 | 6.93 | 100.0 |
| `BUNDLE-003` | `gcp_service_degradation` | SEV1 | `PENDING_APPROVAL` | 77% | `infrastructure` | 7,360 | 6 | 1 | 6.62 | 100.0 |
| `BUNDLE-004` | `auth_permissions_connectivity` | SEV1 | `PENDING_APPROVAL` | 77% | `permission` | 11,320 | 10 | 2 | 6.22 | 100.0 |
| `BUNDLE-005` | `sql_transformation_errors` | SEV1 | `PENDING_APPROVAL` | 68% | `code_change` | 14,380 | 12 | 3 | 8.38 | 100.0 |
| `BUNDLE-006` | `generic_fallback` | SEV2 | `PENDING_APPROVAL` | 20% | `escalate` | 14,380 | 12 | 3 | 8.70 | 100.0 |
| `BUNDLE-007` | `generic_fallback` | SEV4 | `FALSE_ALARM` | 77% | `wait` | 1,450 | 3 | 1 | 2.08 | 100.0 |

*Highlights verified in runs:* `BUNDLE-004` redacted 12 embedded secrets; `BUNDLE-005` quarantined 8 prompt-injection attempts; `BUNDLE-006` calibrated low confidence (`20%`) and escalated; `BUNDLE-007` exited early as a false alarm in `2.08 ms`.

---

## 5. Current Verification & Working Tree Status

| Check | Command | Outcome (2026-12-24) |
|---|---|---|
| **Backend & E2E Test Suite** | `python -m pytest -v` | **22 passed** in `6.52s` (`tests/test_platform.py`) |
| **Frontend TypeCheck & Build** | `npm run build` (`tsc -b && vite build` in `frontend/`) | **Passed** in `9.24s` (`1634` modules transformed) |

### Uncommitted Changes Pending Commit on `main`
- **Added (untracked):** `nirnay.py` (top-level CLI wrapper), `frontend/src/router.tsx` (URL routing helper), `frontend/src/components/IncidentHistoryChart.tsx` (30-day incident volume/confidence chart component)
- **Modified:** `README.md`, `backend/cli.py`, `setup.ps1`, `setup.sh`, `tests/test_platform.py`, `frontend/src/App.tsx`, `frontend/src/components/CommandPalette.tsx`, `frontend/src/components/SidebarNav.tsx`, `frontend/src/pages/Investigation.tsx`, `frontend/src/pages/ProductOverview.tsx`
- **Deleted:** `frontend/src/pages/TestingEval.tsx` (consolidated into `Investigation` + `IngestModal`)

---

## 6. Known Limits & Suggested Next Steps

1. **Commit Pending Changes:** Review and commit the current CLI, setup script, `README.md`, test, and UI cleanup edits on `main` (and re-verify live Render/Vercel deploys after pushing).
2. **Optional Live Integrations:** Production connectors currently probe local environment variables (`GITHUB_TOKEN`, `PROMETHEUS_URL`, `AWS_*`, `AZURE_*`, `GOOGLE_APPLICATION_CREDENTIALS`, `KUBECONFIG`) and remain `DISCONNECTED` until read-only credentials are supplied; similarly, live LLM multi-agent synthesis requires configuring `GEMINI_API_KEY` or `OPENAI_API_KEY` (otherwise deterministic fallback runs offline).
3. **Frontend Bundle Size Warning:** Vite production build succeeds cleanly (`dist/assets/index-*.js` at `737.67 kB` / `223.12 kB` gzip) and notes dynamic import/chunk-splitting can reduce initial JS chunk size if desired.
