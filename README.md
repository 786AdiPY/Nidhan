# Nidhan — Self-Healing Incident Intelligence Platform

An evidence-grounded, read-only agentic incident intelligence framework that ingests abnormal signals from data platforms, investigates across logs, metrics, pipeline metadata, Git diffs, config history, cloud/IAM events, source data, and prior incidents, challenges its own hypotheses, and stops at a mandatory human approval gate.

---

## One-Command Setup

### Windows (PowerShell)
```powershell
.\setup.ps1
```

### macOS / Linux
```bash
chmod +x setup.sh && ./setup.sh
```

Both scripts install Python & Node dependencies, build the React frontend bundle, run the automated pytest suite, and generate all approval packages, reasoning traces, and the usage declaration in `deliverables/`.

---

## Quick Start (Web Platform + CLI)

### Launch the Web Dashboard (`Product Overview`, `Agent Ops Dashboard`, `Testing & Eval`)
```bash
python run.py
```
Open `http://127.0.0.1:8000` in your browser.

### Run Nidhan CLI on Any Incident Bundle JSON
```bash
python -m backend.cli run path/to/incident_bundle.json --out deliverables/custom
```

### Regenerate All Practice Deliverables
```bash
python -m backend.cli export-deliverables
```

### Run Automated Tests
```bash
python -m pytest -v
```

---

## Core Architecture & Deliverables

1. **Product Overview**: Public-facing introduction, interactive 8-agent workflow, 3D-tilt verifier card, signature capabilities, and 9 non-negotiable guardrails.
2. **Agentic Operations Dashboard** (all 10 views):
   - **Overview**: KPIs, circular evidence coverage ring, severity posture, active queue, recent agent events.
   - **Incident Inbox**: Correlated alerts, failure class, severity, first affected component, signal/bundle ingestion.
   - **Investigation**: 2D `@xyflow/react` Agent Execution Workflow Graph with click-to-inspect action logs & tool traces, live SSE terminal logs, 5-tile `MetricsBar`, `Verification Breakdown` donut chart, Evidence Ledger (`EV-*`), hypotheses & loops, and chronological Incident Time Machine.
   - **RCA Workspace**: Symptom vs. Root Cause separation, semi-circular Confidence Arc + deterministic formula breakdown, P0 Dependency Trace (`upstream -> downstream` causal paths), Dagre + ReactFlow Causal Intelligence Graph (`LR`/`TB`), Adversarial RCA claim grounding audit, and Counterfactual simulation.
   - **Remediation**: Minimal proposed fix (`code_change`, `config_change`, `infrastructure`, `permission`, `data_correction`, `wait`, `escalate`) strictly labeled `PROPOSED_NOT_APPLIED` (`applied=false`), risks, validation checklist, and rollback plan.
   - **Approval Centre**: One-screen executive summary, machine-readable JSON export, Markdown & Reasoning Trace export, and mandatory human decision gate (`Approve` / `Reject` / `Request Further Investigation`).
   - **Incident History**: Searchable prior diagnoses and approved outcomes.
   - **Connectors**: Read-only GitHub, Cloud Logging/Metrics, Data Platform Metadata, and GCP/IAM integrations with live read-only + write-block verification probes.
   - **Audit Log**: Immutable record of tool calls, redactions, quarantined prompt injections, blocked writes, loops, and decisions.
   - **Configure**: Engine settings (offline deterministic framework or optional Gemini/OpenAI augmentation with pre-LLM redaction), hard per-incident budgets, thresholds, and runtime registration of new failure-class playbooks.
3. **Testing & Evaluation Workspace**: Curated 7-bundle practice suite (including secret redaction, adversarial prompt injection, conflicting/missing evidence uncertainty, and false-alarm early exit), custom JSON bundle uploader, isolated ground-truth scorer, and trace exports.
4. **Generated Deliverables** ([deliverables/](file:///c:/Hackathons/Shaastra/deliverables)):
   - `deliverables/packages/`: JSON & Markdown approval packages for every practice incident (`BUNDLE-001`–`BUNDLE-007`).
   - `deliverables/traces/`: Exported step-by-step reasoning traces per incident.
   - `deliverables/USAGE_DECLARATION.md` & `deliverables/usage_declaration.json`: Model versions, token totals, tool-call counts, latency, and external services declaration.
   - [DESIGN.md](file:///c:/Hackathons/Shaastra/DESIGN.md): Comprehensive 4-page architecture, framework, playbooks, confidence formula, and guardrails specification.
