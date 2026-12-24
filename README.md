<p align="center">
  <img src="frontend/public/nirnay-logo.png" alt="NIRNAY logo" width="76">
</p>

<h1 align="center">NIRNAY</h1>

<p align="center">
  <b>Agentic Incident Intelligence</b><br>
  An incident is an event. Understanding it is the work.
</p>

<p align="center">
  <a href="https://frontend-sigma-eight-44.vercel.app/"><img alt="Live Web App" src="https://img.shields.io/badge/%E2%96%B6%20live%20app-frontend--sigma--eight--44.vercel.app-2C4A8F?style=for-the-badge&labelColor=162544"></a>
  <a href="https://nirnay-1uup.onrender.com/api/health"><img alt="FastAPI Backend" src="https://img.shields.io/badge/API-nirnay--1uup.onrender.com-4489BE?style=for-the-badge&labelColor=162544"></a>
  <img alt="Read-Only Guardrails" src="https://img.shields.io/badge/guardrails-read--only%20%C2%B7%20human%20gate-059669?style=for-the-badge&labelColor=162544">
</p>

<p align="center">
  <a href="#-one-command-setup">One-Command Setup</a> ·
  <a href="#-cli--take-input-and-run-agents">CLI Usage</a> ·
  <a href="#-how-it-works">How it works</a> ·
  <a href="#-specialized-agents">Agents</a> ·
  <a href="#-under-the-hood">Architecture</a> ·
  <a href="#-docs">Docs</a>
</p>

<br>

## 💡 The idea

Modern infrastructure produces more telemetry than ever. Yet when something breaks, engineers are left manually searching logs, correlating changes, and reconstructing what happened.

**NIRNAY** turns fragmented operational signals into grounded root causes and reviewable actions:

- **One incident, one investigation.** Signals enter a structured workspace where specialized agents gather evidence and reconstruct the failure chain.
- **Evidence before recommendations.** Every claim cites verified evidence (`EV-*`). Missing or conflicting telemetry is flagged explicitly rather than guessed.
- **Read-only by design.** Agents inspect logs, metrics, diffs, configs, and lineage without modifying production systems.
- **Approval before execution.** No proposed fix is auto-applied. Every run stops at a mandatory human decision gate.

> *Turn fragmented signals into clear root causes and actionable decisions.*

<br>

## 🚀 One-Command Setup

Pick either **Web + Backend** (full visual platform) or **CLI Only** (terminal agent runner — no Node.js needed).

### 1. Web + Backend Setup

Installs Python & Node dependencies, builds the React UI, runs tests, generates deliverables, and launches the server at `http://127.0.0.1:8000`:

```bash
# macOS / Linux
chmod +x setup.sh && ./setup.sh && python3 run.py
```

```powershell
# Windows (PowerShell)
.\setup.ps1; python run.py
```

### 2. CLI-Only Setup

Installs Python dependencies and opens the interactive terminal agent runner immediately:

```bash
# macOS / Linux
pip install -r requirements.txt && python3 nirnay.py interactive
```

```powershell
# Windows (PowerShell)
pip install -r requirements.txt; python nirnay.py interactive
```

> Or run `./setup.sh --cli` (macOS/Linux) / `.\setup.ps1 -CliOnly` (Windows) to check CLI readiness without building the web frontend.

<br>

## 💻 CLI — Take Input and Run Agents

`nirnay.py` (or `python -m backend.cli`) accepts incident JSON bundles, raw `.log` files, piped `stdin`, inline `--signal` alerts, or interactive terminal input.

### `nirnay` command (recommended)

```bash
pip install -e .              # exposes the `nirnay` command
nirnay                        # guided start: provider setup (Gemini/OpenAI), input, run, decision
nirnay investigate ./incident.json            # preview -> confirm -> live agent events -> summary
nirnay investigate ./incident.json --yes --json > result.json   # progress on stderr, JSON on stdout
nirnay investigate --description "Pipeline is failing"          # free text = unverified lead
nirnay decide <incident-id> approve           # records approval only; never executes anything
nirnay decide <incident-id> reject --reason "Evidence does not support RCA"
nirnay decide <incident-id> more --note "Check deployment history"
nirnay history | nirnay doctor [--test-provider] | nirnay --version
```

Input: `.json` bundle, a directory or `.zip` of incident files, or a single `.yaml/.csv/.log/.txt/.diff/.patch/.jsonl` file.
Reports (`*_approval_package.md/json`, `*_reasoning_trace.json`) go to `<data-dir>/reports` (default `.platform_data/reports`). Incidents, decisions and audit records live in the SQLite DB `.platform_data/nirnay.db`.
Config precedence: option > env (`NIRNAY_PROVIDER`, `NIRNAY_MODEL`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `NIRNAY_DATA_DIR`) > saved config > defaults.
Exit codes: `0` ok, `1` investigation/provider failure, `2` invalid args/input/config, `3` inconclusive RCA (report still saved), `4` decision not recorded.
The older `run` / `interactive` / `samples` / `status` / `export-deliverables` commands still work but are not listed in `--help`.

### 1. Interactive Wizard (legacy)

Prompts for sample/file/pasted logs, streams every agent step live, prints the approval summary, and lets you **Approve**, **Reject**, or **Request More Investigation** right from your terminal:

```bash
python nirnay.py interactive
```

### 2. Run on a Built-In Practice Bundle

```bash
python nirnay.py samples
python nirnay.py run --sample BUNDLE-001
```

### 3. Run on a Bundle JSON or Raw Log File

```bash
# Structured incident bundle JSON
python nirnay.py run path/to/incident.json --out deliverables/custom

# Plain error log or stacktrace file (auto-converted into a bundle)
python nirnay.py run --signal "Checkout API 502 OOMKilled" --component checkout-svc --severity CRITICAL --log-file error.log
```

### 4. Pipe Logs or Webhook JSON from `stdin`

```bash
cat app.log | python nirnay.py run - --component orders-api --severity CRITICAL
```

### 5. Use Live LLM Agents, JSON Output, or Web Console Sync

```bash
# Enable live Gemini or OpenAI agents (pre-LLM secret redaction runs automatically)
python nirnay.py run --sample BUNDLE-004 --engine gemini_agentic --api-key YOUR_KEY

# Save incident to .platform_data so it appears in the Web Console
python nirnay.py run --sample BUNDLE-002 --save --decide APPROVE --reviewer sre@company.com

# Machine-readable JSON output for scripts / CI
python nirnay.py run --sample BUNDLE-001 --json --no-out
```

| Command | What it does |
|---|---|
| `python nirnay.py interactive` | Interactive prompt for input source, live agent trace & human approval gate |
| `python nirnay.py run <input>` | Run agents on a JSON file, raw log file, `--sample`, `--signal`, or `-` (stdin) |
| `python nirnay.py samples` | List all 7 built-in practice incident bundles (`BUNDLE-001`–`BUNDLE-007`) |
| `python nirnay.py status` | Inspect active LLM provider, API key status, playbooks, and guardrail state |
| `python nirnay.py export-deliverables` | Regenerate all approval packages, traces, and `USAGE_DECLARATION.md` |

<br>

## 🔭 How it works

| Step | Stage | What happens |
|---|---|---|
| **01 / SIGNAL** | Signal & Correlation | Incident alert or raw log enters the operational workspace with its context. |
| **02 / TRIAGE** | Domain & Severity | Severity justification, failure domain, and first affected component are identified. |
| **03 / INVESTIGATION** | Read-Only Evidence | Specialized agents inspect dependencies, diffs, configs, metrics, and logs (`EV-*`). |
| **04 / ANALYSIS** | Causal RCA | Root cause is isolated from symptoms with explicit confidence scoring and verification loops. |
| **05 / REMEDIATION** | Proposed Fix | A minimal `PROPOSED_NOT_APPLIED` patch with validation steps and rollback guidance is drafted. |
| **06 / APPROVAL** | Mandatory Human Gate | Engineer reviews the one-screen summary, evidence citations, and authorizes next actions. |

*Investigation is autonomous. Execution remains under human control.*

<br>

## 🧠 Specialized agents

| Agent | Responsibility |
|---|---|
| **Detection Agent** | Correlates abnormal signals, exits early on false alarms, classifies failure domains, and sets severity. |
| **Investigation Agent** | Retrieves read-only evidence across logs, metrics, pipeline runs, Git diffs, IAM, and cloud events. |
| **Challenger & Verifier Agents** | Stress-test competing hypotheses, check contradictory baselines, trigger deeper retrieval loops, and reject uncited claims. |
| **RCA Agent** | Separates root cause from downstream symptoms and traces upstream-to-downstream dependency impact. |
| **Remediation Agent** | Produces a minimal proposed change (`code_change`, `config_change`, `infrastructure`, `permission`, `data_correction`, `wait`, `escalate`). |
| **Approval Agent** | Packages findings, guardrails audit, citations, and patch preview for mandatory human review. |

<br>

## 🏗️ Under the hood

| Path | What |
|---|---|
| [`nirnay.py`](nirnay.py) & [`backend/cli.py`](backend/cli.py) | CLI entrypoints for file, stdin, inline signal, and interactive agent workflows |
| [`backend/`](backend) | FastAPI server, 8-agent orchestrator, read-only guardrails, persistence, playbooks & evaluator |
| [`frontend/`](frontend) | React + Vite + Tailwind web interface (`Product Overview` & `Agent Ops Console` with `Investigation & Bundle Upload`) |
| [`deliverables/`](deliverables) | Approval packages, reasoning traces, and usage declarations for `BUNDLE-001`–`BUNDLE-007` |
| [`tests/`](tests) | Automated `pytest` end-to-end platform, guardrail, API, and CLI verification suite |

### Run Tests

```bash
python -m pytest -v
```

<br>

## 📚 Docs

- [**Live Web Console**](https://frontend-sigma-eight-44.vercel.app/) (Vercel) & [**Live API Health**](https://nirnay-1uup.onrender.com/api/health) (Render)
- [**Architecture & Design Spec**](DESIGN.md): 4-page engineering architecture, playbooks, confidence formula, and guardrails
- [**Usage Declaration**](deliverables/USAGE_DECLARATION.md): token counts, tool calls, latency, and reproducibility metrics

<br>

<p align="center">
  <sub><b>NIRNAY</b> · From operational signals to informed decisions. Read-only by design · Human-authorised action.</sub>
</p>
