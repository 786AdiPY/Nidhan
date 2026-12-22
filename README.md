# SHAASTRA 2027 — Self-Healing Incident Intelligence Platform

An evidence-grounded, read-only agentic incident intelligence framework that ingests abnormal signals from data platforms, investigates across logs, metrics, pipeline metadata, Git diffs, config history, cloud/IAM events, and prior incidents, challenges its own hypotheses, and stops at a mandatory human approval gate.

## Quick Start (One-Command Run)

```bash
python run.py
```

Open `http://127.0.0.1:8000` in your browser.

### Development Mode (Frontend Hot-Reload + FastAPI Backend)

```bash
# Terminal 1 (Backend API + SSE)
uvicorn backend.main:app --reload --port 8000

# Terminal 2 (Frontend Vite dev server)
cd frontend && npm run dev
```

### Run Automated Tests

```bash
python -m pytest -v
```

## Core Architecture

1. **Product Overview**: Public-facing platform introduction, interactive 8-agent workflow, signature capabilities, and 9 non-negotiable guardrails.
2. **Agentic Operations Dashboard** (all 10 views):
   - **Overview**: KPI telemetry, severity/status/failure-class distributions, recent agent events.
   - **Incident Inbox**: Correlated alerts, failure class, severity, first affected component, signal/bundle ingestion.
   - **Investigation**: Live SSE execution feed, read-only tool calls, sanitized Evidence Ledger (`EV-*`), hypotheses tracker, Investigation Loops, and chronological Incident Time Machine.
   - **RCA Workspace**: Symptom vs. Root Cause separation, interactive SVG Causal Intelligence Graph, Adversarial RCA grounding audit, Uncertainty-Aware Diagnosis, and Counterfactual simulation.
   - **Remediation**: Minimal proposed diff/action strictly marked `PROPOSED_NOT_APPLIED` (`applied=false`), risks, validation checklist, and rollback plan.
   - **Approval Centre**: One-screen executive summary, machine-readable JSON export, Markdown & Reasoning Trace export, and mandatory human gate (`Approve` / `Reject` / `Request Further Investigation`).
   - **Incident History**: Searchable prior diagnoses and approved outcomes.
   - **Connectors**: Read-only GitHub, Cloud Logging/Metrics, Data Platform Metadata, and GCP/IAM integrations with live read-only + write-block verification probes.
   - **Audit Log**: Immutable record of tool calls, redactions, quarantined prompt injections, loops, and decisions.
   - **Configure**: Engine settings (offline deterministic framework or optional Gemini/OpenAI augmentation), per-incident budgets, thresholds, and runtime registration of new failure-class playbooks.
3. **Testing & Evaluation Workspace**: Curated 6-bundle practice suite (including secret redaction, adversarial prompt injection, and conflicting/insufficient evidence uncertainty), custom JSON bundle uploader, isolated ground-truth scorer, and trace exports.
