<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img alt="NIRNAY" src="docs/readme/hero-light.svg" width="100%">
</picture>

<br>

![Python](https://img.shields.io/badge/Python-3.10%2B-1f5fe0?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-backend-0a0a0a?style=for-the-badge&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React_19-Vite-0a0a0a?style=for-the-badge&logo=react&logoColor=61dafb)
![Read only](https://img.shields.io/badge/production-read--only-1f5fe0?style=for-the-badge)

![macOS](https://img.shields.io/badge/macOS-supported-111111?style=flat-square&logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-111111?style=flat-square&logo=windows11&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-111111?style=flat-square&logo=linux&logoColor=white)

[![Live demo](https://img.shields.io/badge/▶_Live_demo-open_NIRNAY-1f5fe0?style=for-the-badge&logo=vercel&logoColor=white)](https://frontend-sigma-eight-44.vercel.app/)
[![Pitch deck](https://img.shields.io/badge/Pitch_deck-14_slides-0a0a0a?style=for-the-badge)](https://frontend-sigma-eight-44.vercel.app/pitch)

**[Quickstart](#-quickstart)** · **[CLI](#-command-line)** · **[Architecture](#-architecture)** · **[Guardrails](#-guardrails)** · **[API](#-http-api)** · **[Limits](#-known-limits)** · **[Design doc](deliverables/NIRNAY_Level1_Design_Document.pdf)**

</div>

---

**NIRNAY** is an incident investigator for data platforms. Give it alerts, logs, metrics, diffs and lineage. It traces the symptom back to a root cause, cites the evidence for it, proposes a fix, and **stops for a human to decide**. It never applies anything.

<table>
<tr>
<td width="33%" valign="top">

### 🔎 Investigate
14 allowlisted read-only tools across logs, metrics, pipeline metadata, git, config, lineage, cloud status, tickets, Kubernetes and past incidents.

</td>
<td width="33%" valign="top">

### 🧾 Prove
Evidence is numbered (`EV-001`…) and hashed. Structured claims that cite nothing are rejected. A Challenger tries to disprove each hypothesis.

</td>
<td width="33%" valign="top">

### ✋ Hand off
Root cause, blast radius, proposed fix, risks and rollback. Confirmed incidents wait at a human gate. Export to Markdown, JSON or PDF.

</td>
</tr>
</table>

## 🎬 See it run

<img alt="Recorded nirnay session: investigate an incident, approve it, list history" src="docs/readme/cli-mac.svg" width="100%">

<details>
<summary><b>🪟 &nbsp;Same session, Windows window style</b></summary>
<br>
<img alt="The same recorded nirnay session in a Windows window frame" src="docs/readme/cli-windows.svg" width="100%">
</details>

<sub>A recording of the real CLI: start `nirnay`, investigate the bundled "stale revenue dashboard" incident, approve, list history. Captured on macOS in the offline evaluation mode; paced for reading, with the no-API-key notice and local paths removed.</sub>

## ⚡ Quickstart

**You need:** Python 3.10+, Node.js 20+, and a **Google Gemini or OpenAI API key**. Investigations run through an LLM agent; without a key there is no result.

One command installs everything (a `.venv`, backend packages, the web frontend) and starts the app at **http://127.0.0.1:8000**.

<details open>
<summary><b> &nbsp;macOS / Linux</b></summary>

```bash
git clone https://github.com/786AdiPY/Nirnay.git && cd Nirnay
export GEMINI_API_KEY="your-key"     # or OPENAI_API_KEY
./setup.sh
```

</details>

<details open>
<summary><b>🪟 &nbsp;Windows (PowerShell)</b></summary>

```powershell
git clone https://github.com/786AdiPY/Nirnay.git; cd Nirnay
$env:GEMINI_API_KEY = "your-key"     # or OPENAI_API_KEY
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

</details>

| Option | macOS / Linux | Windows |
|---|---|---|
| Install and start the web app | `./setup.sh` | `.\setup.ps1` |
| Install only, don't start | `./setup.sh --no-start` | `.\setup.ps1 -NoStart` |
| Terminal only (no Node.js needed) | `./setup.sh --cli` | `.\setup.ps1 -CliOnly` |
| Start again later | `.venv/bin/python run.py` | `.\.venv\Scripts\python.exe run.py` |

<details>
<summary><b>Manual setup</b> (what the scripts run)</summary>

```bash
python3 -m venv .venv && source .venv/bin/activate      # Windows: py -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt && pip install -e .
(cd frontend && npm ci && npm run build)
python run.py                                          # → http://127.0.0.1:8000
```

</details>

You can also add the key later, from **Configure** in the web app or by running `nirnay` with no arguments.

## ⌨️ Command line

```bash
nirnay                                   # guided setup and start
nirnay investigate ./incident.json       # .json, .zip, a directory, or .log/.csv/.yaml/.diff
nirnay investigate -d "Pipeline is failing"
nirnay decide INC-XXXX approve           # approve | reject | more  (never executes a fix)
nirnay history                           # past investigations and review status
nirnay doctor --test-provider            # check provider and storage
nirnay serve                             # web app with auto-reload
```

| Exit code | Meaning |
|:-:|---|
| `0` | OK |
| `1` | Investigation, runtime or provider failure |
| `2` | Invalid arguments, input or config |
| `3` | Completed, but the root cause is inconclusive |
| `4` | Decision not recorded |

`--json` prints a clean result on stdout while progress goes to stderr, so it pipes into CI.

## 🖥 Web console

<table>
<tr>
<td width="50%" valign="top"><img alt="Operations overview" src="docs/readme/shot-overview.jpg" width="100%"><br><sub><b>Overview.</b> Severity, human-gate queue, evidence coverage.</sub></td>
<td width="50%" valign="top"><img alt="Investigation report" src="docs/readme/shot-report.jpg" width="100%"><br><sub><b>Report.</b> Detection, root cause, evidence, remediation.</sub></td>
</tr>
</table>

Screenshots use demo data. Open **`/pitch`** for a 14-slide product walkthrough with WebGL visuals.

## 🧠 Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/pipeline-dark.svg">
  <img alt="Eight stages: detect, investigate, hypothesize, challenge, verify, root cause, remediate, approve" src="docs/readme/pipeline-light.svg" width="100%">
</picture>

```mermaid
flowchart LR
    subgraph IN[Inputs]
      A[Alerts] ~~~ B[Logs and metrics] ~~~ C[Git and config] ~~~ D[Lineage and K8s]
    end
    IN --> R[Redaction and injection flags]
    R --> E[[Agent engine]]
    E <-->|read only| T[(14 allowlisted tools)]
    E <-->|redacted context| L{{Gemini / OpenAI}}
    E --> M[(SQLite / Postgres)]
    E --> P[Approval package]
    P --> H{Human}
    H -->|approve / reject / more| M
```

### Confidence is a formula

The score is computed, not asked for:

$$\text{confidence}=0.45\,H+0.45\,C-0.15\,N_{conflicts}-0.08\,N_{missing}$$

`H` is the leading hypothesis strength (model-estimated when an LLM is on). `C` is coverage of five evidence types: logs, metrics, metadata, causal trigger and lineage. The result is clamped to `0.10 – 0.95`, with hard caps:

| Condition | Cap |
|---|:-:|
| Too little evidence retrieved | `≤ 0.42` |
| No causal trigger (git, config, cloud, source data) | `≤ 0.48` |
| Conflicting signals with under 80 % coverage | `≤ 0.50` |

## 🛡 Guardrails

| Guardrail | What it does | Where its limit is |
|---|---|---|
| **Read-only tools** | Only allowlisted tools run; mutating operations are rejected and logged | A tool-layer filter, not an IAM boundary. Use read-only credentials too |
| **Cited claims** | Structured claims must reference a retrieved `EV-*` | Free-text summaries from the model are not checked line by line |
| **Injection flags** | Known patterns in evidence are quarantined | Pattern-based; novel phrasing can pass |
| **Redaction** | Common secret formats, emails and SSNs are masked before model calls | Pattern-based; **do not** feed it production secrets |
| **Run budgets** | 15 min, 3 loops, 40 tool calls, 120k tokens | Configurable defaults, checked between stages |
| **Human gate** | Confirmed incidents stop for approval | False alarms close on their own |

## 🔌 HTTP API

<details>
<summary><b>Main endpoints</b></summary>

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Status and engine configuration |
| `POST` | `/api/incidents/ingest` | Investigate a bundle |
| `POST` | `/api/incidents/ingest-flexible` | Investigate loose files or text |
| `GET` | `/api/incidents/{id}` | Full incident record |
| `GET` | `/api/incidents/{id}/stream` | Live progress (SSE) |
| `POST` | `/api/incidents/{id}/decision` | Approve, reject or request more |
| `GET` | `/api/incidents/{id}/report.pdf` | PDF report |
| `GET` | `/api/incidents/{id}/approval-package` | Machine-readable package |
| `GET` `POST` | `/api/playbooks` | List or register failure classes |
| `GET` | `/api/audit` | Audit log |
| `POST` | `/api/alerts/ingest/{source}` | Alert webhooks |

Interactive docs are served at `/docs`.

</details>

<details>
<summary><b>Configuration (environment variables)</b></summary>

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | Model provider key |
| `NIRNAY_PROVIDER`, `NIRNAY_MODEL` | Choose provider and model |
| `NIRNAY_DATA_DIR` | Storage location (default `.platform_data/`) |
| `NIRNAY_API_KEY`, `NIRNAY_ADMIN_TOKEN` | Require a token for API and admin routes |
| `NIRNAY_REQUIRE_AUTH` | Refuse requests if no token is configured |
| `DATABASE_URL` | Store incidents, audit log, config and memory in Postgres (Supabase: use the Session pooler string). Unset = local SQLite. To load local runs: `python -m backend.copy_to_postgres --from .platform_data` |
| `CORS_ORIGINS` | Allowed browser origins |
| `HOST`, `PORT` | Server bind (default `127.0.0.1:8000`) |

Without a token, a local server accepts unauthenticated requests. Set one before exposing it.

</details>

<details>
<summary><b>Add a failure class without touching agent code</b></summary>

Nine classes and a generic fallback ship built in. Register another from the Configure page or the API:

```json
{
  "class_id": "streaming_watermark_skew",
  "class_number": 10,
  "name": "Streaming Watermark & Late-Event Skew",
  "description": "Late-arriving events exceeding stream watermark windows.",
  "signal_keywords": ["watermark", "late event", "flink"],
  "preferred_tools": ["query_logs", "fetch_metrics", "trace_lineage"],
  "default_fix_type": "config_change"
}
```

</details>

## 📊 Evaluation

| Suite | Scenarios | Mean score | Read it as |
|---|:-:|:-:|---|
| Development bundles | 7 | **98.3** | A regression check: the product was built against these |
| Additional synthetic | 12 | **98.3** | Written by the same team, not a blind test |

Both run in the rule-based evaluation mode, so they measure the pipeline and scorer, **not** LLM accuracy.

```bash
python -m pytest        # 65 tests, no API key needed
```

## 🧭 Known limits

- **Connectors** check configuration only. They do not yet pull live data, so evidence comes from the bundles you provide.
- **A model key is required** for normal investigations.
- **Redaction and injection detection** are pattern-based and will miss things.
- **Proposed fixes** are text for review. Nothing is executed.

## 🗂 Project layout

```text
backend/        FastAPI app, CLI, agent engine, tools, guardrails, playbooks
frontend/       React 19 + Vite console, landing page and /pitch deck
tests/          pytest suite
deliverables/   Design doc, usage declaration, and the approval packages + reasoning
                traces of the 9 live Gemini runs it declares (nirnay export-deliverables)
docs/readme/    Images for this page (python docs/readme/generate.py)
```

Frontend development: `cd frontend && npm run dev` serves on `:5173` and proxies `/api` to `:8000`.

---

<div align="center">
<sub><b>Alert in. Evidence out. A human decides.</b></sub>
</div>
