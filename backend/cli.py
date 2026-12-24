from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import textwrap
import time
import uuid
from pathlib import Path
from typing import Any

from backend.bundles.samples import GROUND_TRUTH_CATALOG, SAMPLE_BUNDLES
from backend.evaluator import evaluate_against_ground_truth
from backend.cli_ui import LiveStatus, Theme, enable_windows_vt, plain_wordmark, show_banner
from backend.guardrails import redact_sensitive_text
from backend.models import (
    AgentEvent,
    ApprovalDecisionRecord,
    ApprovalDecisionType,
    IncidentRecord,
    IncidentStatus,
    PlatformConfig,
    utc_now_iso,
)
from backend.orchestrator.engine import AgentOrchestrator
from backend.orchestrator.llm_client import get_llm_status
from backend.playbooks.registry import PlaybookRegistry
from backend.orchestrator.llm_client import LLMUnavailableError, last_llm_error, rule_based_allowed
from backend.report_format import build_incident_report, render_text
from backend.store import PlatformStore, SEED_HISTORICAL_INCIDENTS

ROOT_DIR = Path(__file__).resolve().parent.parent


def _ensure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _infer_log_level(line: str) -> str:
    upper = line.upper()
    if any(tok in upper for tok in ("CRITICAL", "FATAL", "OOMKILLED", "PANIC")):
        return "CRITICAL"
    if any(tok in upper for tok in ("ERROR", "EXCEPTION", "TRACEBACK", "FAILED", "DENIED", "502", "500")):
        return "ERROR"
    if "WARN" in upper:
        return "WARN"
    return "INFO"


def _normalize_severity(raw: str | None) -> str:
    val = (raw or "HIGH").strip().upper()
    if val in {"SEV1", "SEV2", "SEV3", "SEV4", "CRITICAL", "HIGH", "MEDIUM", "LOW"}:
        return val
    return "HIGH"


def parse_raw_input(
    raw_text: str,
    *,
    title: str | None = None,
    component: str | None = None,
    severity: str = "HIGH",
    bundle_id: str | None = None,
) -> dict[str, Any]:
    """
    Parse raw JSON (incident bundle or webhook/payload dict) or plain text logs
    into a normalized incident bundle ready for AgentOrchestrator.
    """
    stripped = raw_text.strip()
    sev = _normalize_severity(severity)
    comp = (component or "cli-target-service").strip()
    now = utc_now_iso()

    if stripped:
        try:
            parsed = json.loads(stripped)
            if isinstance(parsed, dict):
                bundle_keys = {"alerts", "logs", "metrics", "configs", "git_diffs", "kubernetes", "cloud_logs"}
                if any(k in parsed for k in bundle_keys):
                    out = dict(parsed)
                    if title:
                        out["title"] = title
                    if bundle_id and "bundle_id" not in out:
                        out["bundle_id"] = bundle_id
                    if component and not out.get("alerts"):
                        out["alerts"] = [
                            {
                                "timestamp": now,
                                "component": comp,
                                "severity": sev,
                                "message": str(out.get("title") or title or "Signal ingested via CLI"),
                                "sla_breach": sev in {"CRITICAL", "SEV1", "HIGH"},
                            }
                        ]
                    return out

                # Generic JSON payload (e.g. raw webhook or event object) -> wrap cleanly
                inferred_comp = str(
                    component
                    or parsed.get("component")
                    or parsed.get("service")
                    or parsed.get("resource")
                    or "external-signal"
                )
                msg = str(
                    title
                    or parsed.get("title")
                    or parsed.get("message")
                    or parsed.get("summary")
                    or json.dumps(parsed, ensure_ascii=False)[:400]
                )
                return {
                    "bundle_id": bundle_id or f"CLI-{uuid.uuid4().hex[:6].upper()}",
                    "title": msg[:140],
                    "alerts": [
                        {
                            "timestamp": str(parsed.get("timestamp") or now),
                            "component": inferred_comp,
                            "severity": sev,
                            "message": msg,
                            "sla_breach": sev in {"CRITICAL", "SEV1", "HIGH"},
                        }
                    ],
                    "logs": [
                        {
                            "timestamp": str(parsed.get("timestamp") or now),
                            "component": inferred_comp,
                            "level": "ERROR" if sev in {"CRITICAL", "SEV1", "HIGH"} else "INFO",
                            "message": json.dumps(parsed, ensure_ascii=False)[:1500],
                        }
                    ],
                }
        except json.JSONDecodeError:
            pass

    lines = [ln.strip() for ln in stripped.splitlines() if ln.strip()]
    if not lines and not title:
        raise ValueError("Input is empty. Provide a bundle JSON file, --sample, --signal text, --log-file, or stdin.")

    inferred_title = title or (lines[0][:140] if lines else "CLI Signal Investigation")
    alerts = [
        {
            "timestamp": now,
            "component": comp,
            "severity": sev,
            "message": title or (lines[0][:300] if lines else inferred_title),
            "sla_breach": sev in {"CRITICAL", "SEV1", "HIGH"},
        }
    ]
    logs = [
        {
            "timestamp": now,
            "component": comp,
            "level": _infer_log_level(ln),
            "message": ln,
        }
        for ln in lines[:120]
    ]
    if title and not logs:
        logs = [{"timestamp": now, "component": comp, "level": _infer_log_level(title), "message": title}]

    return {
        "bundle_id": bundle_id or f"CLI-{uuid.uuid4().hex[:6].upper()}",
        "title": inferred_title,
        "alerts": alerts,
        "logs": logs,
    }


def build_input_bundle(
    *,
    bundle_arg: str | None = None,
    sample_id: str | None = None,
    signal: str | None = None,
    log_file: Path | None = None,
    log_lines: list[str] | None = None,
    component: str | None = None,
    severity: str = "HIGH",
    stdin_text: str | None = None,
) -> tuple[dict[str, Any], str | None]:
    """Resolve CLI flags/files/stdin into an investigation bundle dict and optional source sample id."""
    if sample_id:
        match = next((b for b in SAMPLE_BUNDLES if str(b.get("bundle_id", "")).upper() == sample_id.strip().upper()), None)
        if not match:
            valid = ", ".join(str(b["bundle_id"]) for b in SAMPLE_BUNDLES)
            raise ValueError(f"Unknown sample bundle '{sample_id}'. Available: {valid}")
        return dict(match), str(match["bundle_id"])

    if bundle_arg == "-" or stdin_text is not None:
        raw = stdin_text if stdin_text is not None else sys.stdin.read()
        bundle = parse_raw_input(raw, title=signal, component=component, severity=severity)
    elif bundle_arg:
        path = Path(bundle_arg)
        if not path.exists():
            raise FileNotFoundError(f"Input file not found: {path}")
        if path.is_dir() or path.suffix.lower() in {".zip", ".yaml", ".yml", ".csv", ".diff", ".patch"}:
            from backend.ingestion.normalizer import ingest_flexible

            res = ingest_flexible(
                path,
                title=signal,
                component=component,
                severity=_normalize_severity(severity),
            )
            bundle = res.bundle
            bundle.setdefault("bundle_id", path.stem.upper())
        else:
            bundle = parse_raw_input(
                path.read_text(encoding="utf-8", errors="replace"),
                title=signal,
                component=component,
                severity=severity,
                bundle_id=path.stem.upper(),
            )
    elif log_file:
        if not log_file.exists():
            raise FileNotFoundError(f"Log file not found: {log_file}")
        bundle = parse_raw_input(
            log_file.read_text(encoding="utf-8", errors="replace"),
            title=signal,
            component=component,
            severity=severity,
            bundle_id=log_file.stem.upper(),
        )
    elif signal or log_lines:
        combined = "\n".join(log_lines or [])
        bundle = parse_raw_input(combined, title=signal, component=component, severity=severity)
    else:
        raise ValueError("No incident input specified. Pass a bundle file, --sample ID, --signal text, --log-file path, or '-' for stdin.")

    # Append extra inline --log / --log-file records when combined with a bundle file
    if bundle_arg and bundle_arg != "-" and log_file and log_file.exists():
        extra = [
            {
                "timestamp": utc_now_iso(),
                "component": component or "cli-log",
                "level": _infer_log_level(ln),
                "message": ln.strip(),
            }
            for ln in log_file.read_text(encoding="utf-8", errors="replace").splitlines()
            if ln.strip()
        ]
        bundle.setdefault("logs", []).extend(extra[:100])
    if log_lines and (bundle_arg or log_file):
        bundle.setdefault("logs", []).extend(
            {
                "timestamp": utc_now_iso(),
                "component": component or "cli-log",
                "level": _infer_log_level(ln),
                "message": ln,
            }
            for ln in log_lines
            if ln.strip()
        )
    return bundle, None


def _build_config(
    *,
    engine: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
) -> PlatformConfig:
    config = PlatformConfig()
    if engine:
        config.engine_mode = engine  # type: ignore[assignment]
    if model:
        config.llm_model_id = model
    if api_key and api_key.strip():
        env_var = "OPENAI_API_KEY" if "openai" in config.engine_mode.lower() else "GEMINI_API_KEY"
        os.environ[env_var] = api_key.strip()
    return config


def _format_markdown_package(inc: IncidentRecord) -> str:
    assert inc.approval_package is not None
    pkg = inc.approval_package
    s = pkg.one_screen_summary
    lines = [
        f"# Approval Package — {inc.incident_id}: {inc.title}",
        "",
        "```text",
        render_text(build_incident_report(inc)),
        "```",
        "",
        f"**Gate Status:** `{pkg.human_gate_status}` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`",
        f"**Severity:** `{s.get('severity')}` | **Failure Class:** {s.get('failure_class')} | **Confidence:** `{int(float(s.get('confidence', 0)) * 100)}%` (`{s.get('uncertainty_level')}`)",
        f"**Severity Justification:** {inc.severity_justification}",
        "",
        "## One-Screen Executive Summary",
        f"- **What Broke (Symptom):** {s.get('what_broke')}",
        f"- **First Affected Component:** `{s.get('first_affected_component')}`",
        f"- **Why It Broke (Root Cause):** {s.get('why_it_broke')}",
        f"- **Proposed Change (NOT APPLIED):** {s.get('what_to_change')}",
        "",
        "## P0 Dependency Trace",
        f"- **Upstream Chain:** {', '.join(pkg.rca.dependency_trace.upstream_components) if pkg.rca.dependency_trace else 'none'}",
        f"- **Downstream Impact:** {', '.join(pkg.rca.dependency_trace.downstream_components) if pkg.rca.dependency_trace else 'none'}",
        f"- **Causal Paths:** {pkg.rca.dependency_trace.causal_paths if pkg.rca.dependency_trace else []}",
        "",
        "## Guardrail Compliance",
        f"- Read-Only Enforced: `{pkg.guardrails.read_only_enforced}` (Blocked writes: {pkg.guardrails.write_attempts_blocked})",
        f"- Redacted Before External LLM: `{pkg.guardrails.redacted_before_external_llm}`",
        f"- Secrets/PII Redacted: `{pkg.guardrails.secrets_redacted_count}` ({', '.join(pkg.guardrails.secret_types_masked) or 'none'})",
        f"- Prompt Injections Quarantined: `{pkg.guardrails.prompt_injections_detected}`",
        f"- Uncited Claims Rejected: `{pkg.guardrails.rejected_uncited_claims_count}`",
        "",
        "## Proposed Patch / Action (NOT APPLIED)",
        "```diff",
        pkg.remediation.proposed_diff,
        "```",
        "",
        "## Evidence Citations",
    ]
    for ev in pkg.evidence_citations:
        flag = " [PROMPT INJECTION QUARANTINED]" if ev.prompt_injection_detected else ""
        lines.append(f"- **{ev.evidence_id}** (`{ev.source_type}` / `{ev.source_ref}` @ {ev.timestamp}){flag}: {ev.content}")
    return "\n".join(lines)


def _write_incident_artifacts(inc: IncidentRecord, out_dir: Path, pkg_dir: Path | None = None, trace_dir: Path | None = None) -> None:
    p_dir = pkg_dir or out_dir
    t_dir = trace_dir or out_dir
    p_dir.mkdir(parents=True, exist_ok=True)
    t_dir.mkdir(parents=True, exist_ok=True)
    assert inc.approval_package is not None
    (p_dir / f"{inc.incident_id}_approval_package.json").write_text(
        json.dumps(inc.approval_package.model_dump(), indent=2), encoding="utf-8"
    )
    (p_dir / f"{inc.incident_id}_approval_package.md").write_text(
        _format_markdown_package(inc), encoding="utf-8"
    )
    trace = {
        "incident_id": inc.incident_id,
        "title": inc.title,
        "reproducibility": inc.metrics.model_dump() if inc.metrics else {},
        "tool_calls": [t.model_dump() for t in inc.tool_calls],
        "evidence_ledger": [e.model_dump() for e in inc.evidence_ledger],
        "hypotheses": [h.model_dump() for h in inc.hypotheses],
        "events": [ev.model_dump() for ev in inc.events],
        "guardrails": inc.guardrails.model_dump(),
    }
    (t_dir / f"{inc.incident_id}_reasoning_trace.json").write_text(
        json.dumps(trace, indent=2), encoding="utf-8"
    )


def run_bundle(
    bundle: dict[str, Any],
    *,
    source_bundle_id: str | None = None,
    out_dir: Path | None = None,
    config: PlatformConfig | None = None,
    stream_events: bool = False,
    save_to_store: bool = False,
) -> IncidentRecord:
    """Execute the 8-agent investigation pipeline on an in-memory normalized bundle."""
    cfg = config or PlatformConfig()
    registry = PlaybookRegistry()

    def _on_event(ev: AgentEvent) -> None:
        if stream_events:
            print(f"  [L{ev.loop_number}] [{ev.agent}] {ev.message}")

    orch = AgentOrchestrator(registry=registry, on_event=_on_event)
    inc_id = str(bundle.get("bundle_id") or source_bundle_id or f"INC-CLI-{uuid.uuid4().hex[:6].upper()}")
    safe_title, _, _ = redact_sensitive_text(str(bundle.get("title") or inc_id)[:140], enabled=cfg.enable_secret_redaction)
    inc = IncidentRecord(
        incident_id=inc_id,
        title=safe_title,
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
        source_bundle_id=source_bundle_id or bundle.get("bundle_id"),
    )
    orch.run_incident(inc, bundle, list(SEED_HISTORICAL_INCIDENTS), cfg, step_delay_s=0.0)

    if save_to_store:
        store = PlatformStore(data_dir=ROOT_DIR / ".platform_data")
        store.incidents[inc.incident_id] = inc
        store.bundles_by_incident[inc.incident_id] = bundle
        store.persistence.save_incident_state(inc, bundle)

    if out_dir:
        _write_incident_artifacts(inc, out_dir)
    return inc


def run_bundle_file(
    bundle_path: Path,
    out_dir: Path | None = None,
    *,
    config: PlatformConfig | None = None,
    stream_events: bool = False,
) -> IncidentRecord:
    raw = bundle_path.read_text(encoding="utf-8", errors="replace")
    bundle = parse_raw_input(raw, bundle_id=bundle_path.stem.upper())
    return run_bundle(
        bundle,
        source_bundle_id=bundle.get("bundle_id"),
        out_dir=out_dir,
        config=config,
        stream_events=stream_events,
    )


def _apply_decision(
    inc: IncidentRecord,
    bundle: dict[str, Any],
    decision: ApprovalDecisionType,
    *,
    reviewer: str = "cli-engineer",
    notes: str = "",
    config: PlatformConfig | None = None,
    out_dir: Path | None = None,
    save_to_store: bool = False,
    stream_events: bool = False,
) -> IncidentRecord:
    cfg = config or PlatformConfig()
    if save_to_store:
        store = PlatformStore(data_dir=ROOT_DIR / ".platform_data")
        store.incidents[inc.incident_id] = inc
        store.bundles_by_incident[inc.incident_id] = bundle
        inc = store.record_human_decision(inc.incident_id, decision, reviewer, notes)
    else:
        msg_map = {
            ApprovalDecisionType.APPROVE: "Human approval recorded in CLI audit log. No automated execution performed.",
            ApprovalDecisionType.REJECT: "Diagnosis/remediation rejected by human engineer. No changes applied.",
            ApprovalDecisionType.REQUEST_MORE_INVESTIGATION: "Engineer requested additional investigation loop.",
        }
        rec = ApprovalDecisionRecord(
            decision_id=f"DEC-{uuid.uuid4().hex[:8]}",
            decision=decision,
            reviewer=reviewer,
            notes=notes,
            timestamp=utc_now_iso(),
            execution_performed=False,
            message=msg_map[decision],
        )
        inc.decisions.append(rec)
        inc.updated_at = rec.timestamp
        if decision == ApprovalDecisionType.APPROVE:
            inc.status = IncidentStatus.APPROVED
            if inc.approval_package:
                inc.approval_package.human_gate_status = "APPROVED"
                inc.approval_package.decision_history = inc.decisions
        elif decision == ApprovalDecisionType.REJECT:
            inc.status = IncidentStatus.REJECTED
            if inc.approval_package:
                inc.approval_package.human_gate_status = "REJECTED"
                inc.approval_package.decision_history = inc.decisions
        else:
            inc.status = IncidentStatus.NEEDS_MORE_INFO
            if inc.approval_package:
                inc.approval_package.human_gate_status = "NEEDS_MORE_INFO"
                inc.approval_package.decision_history = inc.decisions
            orch = AgentOrchestrator(
                registry=PlaybookRegistry(),
                on_event=(lambda ev: print(f"  [L{ev.loop_number}] [{ev.agent}] {ev.message}")) if stream_events else None,
            )
            orch.run_incident(
                incident=inc,
                bundle=bundle,
                prior_incidents=list(SEED_HISTORICAL_INCIDENTS),
                config=cfg,
                additional_loop_request=True,
                reviewer_guidance=notes,
                step_delay_s=0.0,
            )

    if out_dir:
        _write_incident_artifacts(inc, out_dir)
    return inc


def _print_report(inc: IncidentRecord, cfg: PlatformConfig) -> None:
    llm = get_llm_status(cfg)
    mode_label = f"{llm['provider']} ({llm['model_id']})" if llm["key_configured"] else f"{llm['provider']} deterministic fallback (no API key)"
    pkg = inc.approval_package
    s = pkg.one_screen_summary if pkg else {}

    print("\n" + "=" * 72)
    print(f"NIRNAY — {inc.incident_id}: {inc.title}")
    print("=" * 72)
    print(
        f"Status: {inc.status.value}  |  Severity: {s.get('severity', inc.severity.value)}  |  "
        f"Class: {inc.failure_class_id}"
    )
    print(f"Engine: {mode_label}")
    if inc.rca:
        print(
            f"Confidence: {int(inc.rca.confidence * 100)}% ({inc.rca.uncertainty_level})  |  "
            f"Evidence Coverage: {int(inc.rca.evidence_coverage * 100)}%"
        )
    print("-" * 72)
    print(f"Symptom          : {s.get('what_broke', '-')}")
    print(f"First Component  : {s.get('first_affected_component', '-')}")
    print(f"Root Cause       : {s.get('why_it_broke', '-')}")
    print(f"Proposed Fix     : {s.get('what_to_change', '-')}")

    if inc.rca and inc.rca.dependency_trace:
        dt = inc.rca.dependency_trace
        print(f"Dependency Trace : upstream={dt.upstream_components or ['none']} -> downstream={dt.downstream_components or ['none']}")

    g = inc.guardrails
    print(
        f"Guardrails       : read_only={g.read_only_enforced} | secrets_redacted={g.secrets_redacted_count} | "
        f"injections_quarantined={g.prompt_injections_detected} | blocked_writes={g.write_attempts_blocked}"
    )
    if inc.remediation and inc.remediation.proposed_diff:
        print("-" * 72)
        print("Proposed Diff (PROPOSED_NOT_APPLIED — applied=False):")
        for line in inc.remediation.proposed_diff.splitlines()[:18]:
            print(f"  {line}")
    print("=" * 72 + "\n")


def _prompt_interactive_input() -> tuple[dict[str, Any], str | None, PlatformConfig]:
    print("\nNIRNAY Interactive Incident Runner")
    print("-" * 40)
    print("Choose input source:")
    print("  [1] Practice sample bundle (BUNDLE-001 .. BUNDLE-007)")
    print("  [2] File path (incident JSON bundle or raw .log file)")
    print("  [3] Paste signal / error text directly")
    choice = (input("Select [1/2/3] (default 1): ").strip() or "1")

    bundle: dict[str, Any]
    source_id: str | None = None

    if choice == "1":
        for idx, b in enumerate(SAMPLE_BUNDLES, start=1):
            print(f"  {idx}. {b['bundle_id']}: {b['title']}")
        pick = (input("Bundle ID or number [1-7] (default 1): ").strip() or "1")
        if pick.isdigit() and 1 <= int(pick) <= len(SAMPLE_BUNDLES):
            pick = str(SAMPLE_BUNDLES[int(pick) - 1]["bundle_id"])
        bundle, source_id = build_input_bundle(sample_id=pick)
    elif choice == "2":
        raw_path = input("Path to JSON or .log file: ").strip().strip('"').strip("'")
        component = input("Component name (optional): ").strip() or None
        severity = input("Severity [CRITICAL/HIGH/MEDIUM/LOW] (default HIGH): ").strip() or "HIGH"
        bundle, source_id = build_input_bundle(bundle_arg=raw_path, component=component, severity=severity)
    else:
        signal = input("Incident summary / alert title: ").strip()
        component = input("Affected component (default cli-service): ").strip() or "cli-service"
        severity = input("Severity [CRITICAL/HIGH/MEDIUM/LOW] (default HIGH): ").strip() or "HIGH"
        print("Paste log lines or JSON below (enter a blank line to start agents):")
        lines: list[str] = []
        while True:
            try:
                line = input()
            except EOFError:
                break
            if not line.strip():
                break
            lines.append(line)
        bundle = parse_raw_input("\n".join(lines), title=signal or None, component=component, severity=severity)

    cfg = _build_config()
    llm = get_llm_status(cfg)
    if not llm["key_configured"]:
        print(f"\nNote: No {llm['provider'].upper()} API key detected — running deterministic fallback agents.")
        print("      (Pass --api-key or set GEMINI_API_KEY / OPENAI_API_KEY to use live LLM inference.)\n")
    return bundle, source_id, cfg


def _interactive_human_gate(
    inc: IncidentRecord,
    bundle: dict[str, Any],
    cfg: PlatformConfig,
    out_dir: Path | None,
    save_to_store: bool,
) -> IncidentRecord:
    while True:
        print("Mandatory Human Approval Gate:")
        print("  [a] Approve proposed diagnosis/action (audit-only, 0 writes)")
        print("  [r] Reject proposed fix")
        print("  [i] Request additional investigation loop")
        print("  [s] Skip / exit leaving status PENDING_APPROVAL")
        act = (input("Decision [a/r/i/s] (default s): ").strip().lower() or "s")
        if act == "s":
            break
        reviewer = input("Reviewer name (default oncall-engineer): ").strip() or "oncall-engineer"
        notes = input("Decision notes / guidance: ").strip()
        if act == "a":
            inc = _apply_decision(
                inc, bundle, ApprovalDecisionType.APPROVE,
                reviewer=reviewer, notes=notes, config=cfg, out_dir=out_dir, save_to_store=save_to_store,
            )
            print(f"\nRecorded APPROVED by {reviewer} (no automated execution).\n")
            break
        if act == "r":
            inc = _apply_decision(
                inc, bundle, ApprovalDecisionType.REJECT,
                reviewer=reviewer, notes=notes, config=cfg, out_dir=out_dir, save_to_store=save_to_store,
            )
            print(f"\nRecorded REJECTED by {reviewer}.\n")
            break
        if act == "i":
            print("\nRe-engaging agents with reviewer guidance...\n")
            inc = _apply_decision(
                inc, bundle, ApprovalDecisionType.REQUEST_MORE_INVESTIGATION,
                reviewer=reviewer, notes=notes, config=cfg, out_dir=out_dir,
                save_to_store=save_to_store, stream_events=True,
            )
            _print_report(inc, cfg)
            continue
        print("Unrecognized option; enter a, r, i, or s.")
    return inc


def export_all_deliverables(deliverables_dir: Path | None = None) -> dict[str, Any]:
    target = deliverables_dir or (ROOT_DIR / "deliverables")
    pkg_dir = target / "packages"
    trace_dir = target / "traces"
    pkg_dir.mkdir(parents=True, exist_ok=True)
    trace_dir.mkdir(parents=True, exist_ok=True)

    registry = PlaybookRegistry()
    config = PlatformConfig()
    orch = AgentOrchestrator(registry=registry)

    usage_rows: list[dict[str, Any]] = []
    total_tokens = 0
    total_tools = 0
    total_wall_ms = 0.0

    for bundle in SAMPLE_BUNDLES:
        bid = str(bundle["bundle_id"])
        inc = IncidentRecord(
            incident_id=bid,
            title=str(bundle["title"]),
            created_at=utc_now_iso(),
            updated_at=utc_now_iso(),
            source_bundle_id=bid,
        )
        orch.run_incident(inc, bundle, list(SEED_HISTORICAL_INCIDENTS), config, step_delay_s=0.0)
        assert inc.approval_package is not None
        _write_incident_artifacts(inc, target, pkg_dir=pkg_dir, trace_dir=trace_dir)

        gt = GROUND_TRUTH_CATALOG.get(bid)
        eval_res = evaluate_against_ground_truth(inc, bid, inc.title, gt) if gt else None
        m = inc.metrics
        if m:
            total_tokens += m.total_tokens
            total_tools += m.tool_calls_count
            total_wall_ms += m.wall_clock_ms

        usage_rows.append(
            {
                "bundle_id": bid,
                "failure_class": inc.failure_class_id,
                "severity": inc.severity.value,
                "status": inc.status.value,
                "confidence": inc.rca.confidence if inc.rca else 0.0,
                "fix_type": inc.remediation.fix_type if inc.remediation else "none",
                "execution_mode": m.execution_mode if m else "deterministic",
                "provider": m.provider if m else "none",
                "engine_mode": m.engine_mode if m else config.engine_mode,
                "model_version": m.model_version if m else config.model_name,
                "prompt_version": m.prompt_version if m else "nirnay-prompts-v2.0",
                "seed": m.seed if m else config.seed,
                "wall_clock_ms": m.wall_clock_ms if m else 0.0,
                "llm_calls": m.llm_calls if m else 0,
                "input_tokens": m.input_tokens if m else None,
                "output_tokens": m.output_tokens if m else None,
                "total_tokens": m.total_tokens if m else 0,
                "token_measurement": m.token_measurement if m else "none_deterministic",
                "tool_calls_count": m.tool_calls_count if m else 0,
                "investigation_loops": m.investigation_loops if m else 1,
                "secrets_redacted": inc.guardrails.secrets_redacted_count,
                "injections_quarantined": inc.guardrails.prompt_injections_detected,
                "eval_score": eval_res.overall_score if eval_res else None,
            }
        )

    declaration = {
        "platform": "NIRNAY — Agentic Incident Intelligence",
        "generated_at": utc_now_iso(),
        "default_engine_mode": config.engine_mode,
        "execution_mode": "deterministic",
        "provider": "none",
        "model_version": config.model_name,
        "optional_external_llm_models": ["gemini-3.1-flash-lite", "openai-gpt-4o (disabled unless user supplies API key)"],
        "external_services_used_in_default_run": "None (100% local deterministic execution; 0 LLM calls)",
        "budget_caps": {
            "max_wall_clock_seconds": config.max_wall_clock_seconds,
            "max_tokens_per_incident": config.max_tokens_per_incident,
            "max_tool_calls_per_incident": config.max_tool_calls_per_incident,
            "max_investigation_loops": config.max_investigation_loops,
        },
        "totals": {
            "practice_bundles_count": len(usage_rows),
            "llm_calls": sum(r["llm_calls"] for r in usage_rows),
            "total_tokens": total_tokens,
            "token_measurement": "none_deterministic",
            "total_tool_calls": total_tools,
            "total_wall_clock_ms": round(total_wall_ms, 2),
        },
        "per_incident_usage": usage_rows,
    }
    (target / "usage_declaration.json").write_text(json.dumps(declaration, indent=2), encoding="utf-8")

    md_lines = [
        "# NIRNAY — Usage Declaration",
        "",
        f"- **Default Engine Mode:** `{config.engine_mode}` (`execution_mode: deterministic`, `provider: none`)",
        f"- **Model Version:** `{config.model_name}`",
        "- **External Services Used (Default Mode):** None (deterministic zero-key execution; 0 LLM calls; 0 measured LLM tokens).",
        f"- **Hard Budget Caps:** `{config.max_wall_clock_seconds}s` (15 min) wall-clock | `{config.max_tokens_per_incident:,}` tokens | `{config.max_tool_calls_per_incident}` tool calls | `{config.max_investigation_loops}` investigation loops.",
        f"- **Aggregate Practice Totals ({len(usage_rows)} bundles):** `0` LLM calls | `{total_tokens:,}` measured LLM tokens (`none_deterministic`) | `{total_tools}` read-only tool calls | `{round(total_wall_ms, 2)} ms` total runtime.",
        "",
        "| Bundle | Failure Class | Severity | Status | Confidence | Fix Type | Exec Mode | LLM Calls | Measured Tokens | Tool Calls | Loops | Latency (ms) | Eval Score |",
        "|---|---|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|",
    ]
    for r in usage_rows:
        md_lines.append(
            f"| {r['bundle_id']} | `{r['failure_class']}` | {r['severity']} | {r['status']} | {int(r['confidence'] * 100)}% | `{r['fix_type']}` | `{r['execution_mode']}` | {r['llm_calls']} | {r['total_tokens']:,} ({r['token_measurement']}) | {r['tool_calls_count']} | {r['investigation_loops']} | {r['wall_clock_ms']} | {r['eval_score']} |"
        )
    (target / "USAGE_DECLARATION.md").write_text("\n".join(md_lines), encoding="utf-8")
    return declaration




# ======================================================================
# `nirnay` terminal interface
#   nirnay                      guided start (TTY only)
#   nirnay investigate <path>   investigate a supported input
#   nirnay decide <id> <action> record a human review decision (never executes)
#   nirnay history | doctor | --version | --help
# Progress, prompts and diagnostics go to stderr; results go to stdout.
# ======================================================================

EXIT_OK = 0
EXIT_FAILURE = 1
EXIT_USAGE = 2
EXIT_INCONCLUSIVE = 3
EXIT_DECISION = 4
EXIT_INTERRUPTED = 130

# Bundle sections the engine's read-only toolkit retrieves evidence from.
EVIDENCE_SECTIONS = (
    "logs", "metrics", "changes", "git_diffs", "configs", "execution_history", "tickets",
    "cloud_events", "cloud_logs", "iam_events", "kubernetes", "k8s", "source_data_samples",
)
SIGNAL_SECTIONS = ("alerts",)
FLEX_INGEST_SUFFIXES = {".zip", ".yaml", ".yml", ".csv", ".log", ".txt", ".diff", ".patch", ".jsonl"}

STAGE_LABELS = {
    "DETECTION": "Detection",
    "INVESTIGATION": "Investigation",
    "HYPOTHESIS_GENERATION": "Hypotheses",
    "ADVERSARIAL_CHALLENGE": "Challenger",
    "VERIFICATION": "Verifier",
    "RCA": "RCA",
    "REMEDIATION": "Remediation",
    "APPROVAL_GATE": "Approval gate",
}

LOGO_ASCII = r"""
 _   _  ___  ____   _   _     _    __   __
| \ | ||_ _||  _ \ | \ | |   / \   \ \ / /
|  \| | | | | |_) ||  \| |  / _ \   \ V /
| |\  | | | |  _ < | |\  | / ___ \   | |
|_| \_||___||_| \_\|_| \_|/_/   \_\  |_|
"""


def _logo() -> str:
    """Plain (uncoloured) wordmark for --help; ASCII fallback if the terminal can't encode block glyphs."""
    enc = (getattr(sys.stdout, "encoding", None) or "ascii").lower()
    try:
        if os.getenv("NIRNAY_ASCII") == "1":
            raise UnicodeError
        "▀▄█".encode(enc)
        return plain_wordmark()
    except Exception:
        return LOGO_ASCII.strip("\n")


TAGLINE = "Incident intelligence from evidence."


class CliError(Exception):
    def __init__(self, message: str, code: int = EXIT_USAGE) -> None:
        super().__init__(message)
        self.code = code


# ---------------------------------------------------------------- terminal I/O

def _glyphs() -> dict[str, str]:
    enc = (getattr(sys.stderr, "encoding", None) or "ascii").lower()
    try:
        "✓●○✗↳".encode(enc)
        return {"done": "✓", "active": "●", "pending": "○", "fail": "✗", "sub": "↳"}
    except Exception:
        return {"done": "[x]", "active": "[>]", "pending": "[ ]", "fail": "[!]", "sub": "->"}


def _secret_values() -> list[str]:
    vals = []
    for var in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY"):
        v = (os.getenv(var) or "").strip()
        if len(v) >= 6:
            vals.append(v)
    return vals


def _safe(text: Any) -> str:
    """Redact credentials before anything reaches the terminal."""
    out = str(text)
    for v in _secret_values():
        out = out.replace(v, "***")
    redacted, _, _ = redact_sensitive_text(out, enabled=True)
    return redacted


def _err(msg: str = "") -> None:
    print(_safe(msg), file=sys.stderr, flush=True)


def _out(msg: str = "") -> None:
    print(msg, file=sys.stdout, flush=True)


def _styled(theme: Theme, parts: tuple[Any, ...], redact: bool) -> str:
    """Join (text | (text, style)) parts; redact each text first so colour codes are never altered."""
    fix = _safe if redact else str
    return theme.join(fix(p) if isinstance(p, str) else (fix(p[0]), p[1]) for p in parts)


def _errp(*parts: Any) -> None:
    print(_styled(Theme(sys.stderr), parts, True), file=sys.stderr, flush=True)


def _outp(*parts: Any) -> None:
    print(_styled(Theme(sys.stdout), parts, False), file=sys.stdout, flush=True)


def _is_interactive() -> bool:
    try:
        return sys.stdin.isatty() and sys.stderr.isatty()
    except Exception:
        return False


def _ask(prompt: str, default: str = "") -> str:
    print(prompt, end="", file=sys.stderr, flush=True)
    try:
        val = input()
    except EOFError:
        return default
    return val.strip() or default


def _confirm(prompt: str, default: bool = True) -> bool:
    suffix = " [Y/n] " if default else " [y/N] "
    ans = _ask(prompt + suffix, "").lower()
    if not ans:
        return default
    return ans in {"y", "yes"}


def _clip(text: Any, limit: int = 300) -> str:
    s = " ".join(str(text or "").split())
    return s if len(s) <= limit else s[: limit - 1] + "…"


def _wrap(text: str, indent: str = "", width: int = 92) -> str:
    import textwrap

    return "\n".join(textwrap.wrap(text, width=width, initial_indent=indent, subsequent_indent=indent + "  ")) or indent


# ---------------------------------------------------------------- config & storage

def _resolve_data_dir(opt: str | None) -> Path:
    raw = opt or os.getenv("NIRNAY_DATA_DIR")
    return Path(raw).expanduser().resolve() if raw else (ROOT_DIR / ".platform_data")


def _open_store(data_dir: Path) -> PlatformStore:
    try:
        return PlatformStore(data_dir=data_dir, seed_demo_incidents=False)
    except Exception as exc:
        raise CliError(f"Could not open incident storage at {data_dir}: {_safe(exc)}", EXIT_USAGE) from exc


def _resolve_llm(store: PlatformStore, provider_opt: str | None = None, model_opt: str | None = None) -> tuple[PlatformConfig, dict[str, Any]]:
    """Precedence: command-line option > environment variable > saved config > default."""
    from backend.orchestrator.llm_client import SUPPORTED_PROVIDERS, api_key_source, provider_for_engine_mode

    cfg = store.config.model_copy(deep=True)
    saved = store.persistence.load_config() is not None
    env_provider = (os.getenv("NIRNAY_PROVIDER") or "").strip().lower() or None
    if provider_opt:
        provider, p_src = provider_opt.lower(), "--provider option"
    elif env_provider:
        provider, p_src = env_provider, "NIRNAY_PROVIDER"
    else:
        provider = provider_for_engine_mode(cfg.engine_mode)
        p_src = "saved config" if saved else "default"
    if provider is not None and provider not in SUPPORTED_PROVIDERS:
        raise CliError(f"Unsupported provider '{provider}' (from {p_src}). Supported: {', '.join(SUPPORTED_PROVIDERS)}.")

    model, m_src = None, "default"
    if provider:
        spec = SUPPORTED_PROVIDERS[provider]
        cfg.engine_mode = spec["engine_mode"]  # type: ignore[assignment]
        env_model = (os.getenv("NIRNAY_MODEL") or "").strip() or None
        saved_model = cfg.llm_model_id if (cfg.llm_model_id or "").startswith("gemini") == (provider == "gemini") else None
        if model_opt:
            model, m_src = model_opt, "--model option"
        elif env_model:
            model, m_src = env_model, "NIRNAY_MODEL"
        elif saved_model and saved:
            model, m_src = saved_model, "saved config"
        else:
            model = spec["default_model"]
        cfg.llm_model_id = model
    status = get_llm_status(cfg)
    key_src = api_key_source(provider) if provider else None
    return cfg, {
        "provider": provider,
        "provider_label": SUPPORTED_PROVIDERS[provider]["label"] if provider else None,
        "provider_source": p_src,
        "model": model,
        "model_source": m_src,
        "engine_mode": cfg.engine_mode,
        "configured": bool(provider) and bool(status.get("key_configured")),
        "key_source": key_src,
        "execution_mode": status.get("execution_mode"),
    }


def _llm_line(info: dict[str, Any]) -> str:
    if info.get("configured"):
        return f"{info['provider_label']} / {info['model']}  (key: {info['key_source']})"
    if info.get("provider"):
        return f"Not configured — no {info['provider_label']} API key found"
    return f"Not configured — engine mode '{info.get('engine_mode')}' (no LLM calls)"


def _storage_check(data_dir: Path) -> dict[str, Any]:
    import sqlite3

    db = data_dir / "nirnay.db"
    res: dict[str, Any] = {"engine": "SQLite", "path": str(db), "writable": False, "error": None, "incidents": None}
    try:
        data_dir.mkdir(parents=True, exist_ok=True)
        probe = data_dir / f".write-probe-{uuid.uuid4().hex[:6]}"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        conn = sqlite3.connect(str(db), timeout=5)
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("ROLLBACK")
            try:
                res["incidents"] = conn.execute("SELECT COUNT(*) FROM incidents_state").fetchone()[0]
            except sqlite3.Error:
                res["incidents"] = 0
        finally:
            conn.close()
        res["writable"] = True
    except Exception as exc:
        res["error"] = _safe(exc)
    ephemeral = any(os.getenv(v) for v in ("RENDER", "DYNO", "K_SERVICE"))
    res["durability"] = (
        "host disk of a managed platform — may be ephemeral; records can be lost on redeploy"
        if ephemeral
        else "local disk — records persist across process restarts on this machine"
    )
    return res


# ---------------------------------------------------------------- onboarding

def _onboard_provider(store: PlatformStore) -> bool:
    import getpass

    from backend.models import AuditEntry
    from backend.orchestrator.llm_client import (
        DOTENV_PATH,
        SUPPORTED_PROVIDERS,
        api_key_source,
        save_local_api_key,
        validate_provider_key,
    )

    names = list(SUPPORTED_PROVIDERS)
    _err("\nLLM provider")
    for i, n in enumerate(names, 1):
        _err(f"  {i}) {SUPPORTED_PROVIDERS[n]['label']}")
    pick = _ask(f"Select provider [1-{len(names)}] (default 1): ", "1")
    if pick.isdigit() and 1 <= int(pick) <= len(names):
        provider = names[int(pick) - 1]
    elif pick.lower() in names:
        provider = pick.lower()
    else:
        _err(f"Unrecognised choice '{pick}'. Setup cancelled.")
        return False
    spec = SUPPORTED_PROVIDERS[provider]
    pre_existing = api_key_source(provider)

    while True:
        try:
            key = getpass.getpass(f"{spec['label']} API key (input hidden): ").strip()
        except (EOFError, KeyboardInterrupt):
            _err("\nSetup cancelled.")
            return False
        if not key:
            _err("No key entered. Setup cancelled.")
            return False
        model = _ask(f"Model [{spec['default_model']}] (supported: {', '.join(spec['models'])}): ", spec["default_model"])
        if _confirm("Test the key now with a small request to the provider?", True):
            _err("  Contacting provider…")
            ok, msg = validate_provider_key(provider, key, model)
            _err(f"  {'Passed' if ok else 'Failed'}: {msg}")
            if not ok:
                if _confirm("Try a different key/model?", True):
                    continue
                if not _confirm("Save this key anyway?", False):
                    _err("Nothing saved.")
                    return False
        break

    save_local_api_key(provider, key)
    store.config.engine_mode = spec["engine_mode"]  # type: ignore[assignment]
    store.config.llm_model_id = model
    store.persistence.save_config(store.config)
    store._append_audit(
        AuditEntry(
            audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id="PLATFORM",
            actor="CLIConfigure",
            category="CONFIG_CHANGE",
            action=f"Configured LLM provider via CLI (engine={spec['engine_mode']}, model={model}); key stored locally, not logged",
            status="OK",
        )
    )
    _err(f"\nSaved. Key -> {DOTENV_PATH} ({spec['env_var']}); provider & model -> {store.persistence.db_path}")
    if pre_existing and pre_existing.startswith("environment variable"):
        _err(f"Note: {pre_existing} is set in your shell and takes precedence over the saved key.")
    return True


# ---------------------------------------------------------------- input preparation

def _count_section(val: Any) -> int:
    if isinstance(val, list):
        return len(val)
    if isinstance(val, dict):
        return 1 if val else 0
    return 0


def _validate_bundle(bundle: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    for key in (*SIGNAL_SECTIONS, *EVIDENCE_SECTIONS):
        if key not in bundle:
            continue
        val = bundle[key]
        if key in {"kubernetes", "k8s"} and isinstance(val, dict):
            continue
        if not isinstance(val, list):
            errors.append(f"'{key}' must be a list of records (got {type(val).__name__}).")
            continue
        bad = [i for i, item in enumerate(val) if not isinstance(item, dict)]
        if bad:
            errors.append(f"'{key}' items must be JSON objects; item(s) {', '.join(map(str, bad[:5]))} are not.")
    md = bundle.get("metadata")
    if md is not None and not isinstance(md, dict):
        errors.append(f"'metadata' must be an object (got {type(md).__name__}).")
    return errors


def _prepare_input(path_arg: str | None, description: str | None) -> dict[str, Any]:
    """Load + validate input through the existing ingestion code. Raises CliError on unusable input."""
    warnings: list[str] = []
    fmt = "description"
    source = "--description"
    bundle: dict[str, Any]
    lead_only = False

    if path_arg:
        path = Path(path_arg).expanduser()
        source = str(path)
        if not path.exists():
            raise CliError(f"Input not found: {path}")
        suffix = path.suffix.lower()
        if path.is_file() and suffix == ".json":
            fmt = "JSON"
            raw = path.read_text(encoding="utf-8", errors="replace")
            if not raw.strip():
                raise CliError(f"{path} is empty.")
            try:
                parsed = json.loads(raw)
            except json.JSONDecodeError as exc:
                raise CliError(f"{path} is not valid JSON: {exc.msg} (line {exc.lineno}, column {exc.colno}).") from exc
            if not isinstance(parsed, dict):
                raise CliError(f"{path} must contain a JSON object (an incident bundle), not a {type(parsed).__name__}.")
            if not any(k in parsed for k in (*SIGNAL_SECTIONS, *EVIDENCE_SECTIONS)):
                warnings.append(
                    "No recognised evidence sections (alerts, logs, metrics, changes, configs, …); "
                    "the whole object is wrapped as one alert and one log record."
                )
            bundle = parse_raw_input(raw, bundle_id=path.stem.upper())
        elif path.is_dir() or suffix in FLEX_INGEST_SUFFIXES:
            from backend.ingestion.normalizer import ingest_flexible

            fmt = "directory" if path.is_dir() else ("ZIP archive" if suffix == ".zip" else f"{suffix[1:].upper()} file")
            try:
                res = ingest_flexible(path)
            except Exception as exc:
                raise CliError(f"Could not ingest {path}: {_safe(exc)}") from exc
            bundle = res.bundle
            bundle.setdefault("bundle_id", path.stem.upper())
            warnings.extend(res.warnings)
        else:
            raise CliError(
                f"Unsupported input '{path.name}'. Supported: a .json bundle, a directory or .zip of incident files, "
                f"or a single {', '.join(sorted(FLEX_INGEST_SUFFIXES - {'.zip'}))} file."
            )
        if description and description.strip():
            note = f"Reporter description (unverified lead): {description.strip()}"
            bundle["description"] = f"{bundle['description']}\n{note}" if bundle.get("description") else note
            bundle.setdefault("title", description.strip()[:140])
    elif description and description.strip():
        lead_only = True
        desc = description.strip()
        bundle = {
            "bundle_id": f"CLI-{uuid.uuid4().hex[:6].upper()}",
            "title": desc[:140],
            "description": f"Reporter description (unverified lead): {desc}",
            "alerts": [
                {
                    "timestamp": utc_now_iso(),
                    "component": "unknown",
                    "severity": "HIGH",
                    "message": desc[:500],
                    "source": "cli_description_lead",
                }
            ],
        }
    else:
        raise CliError("No incident input. Pass a path (e.g. nirnay investigate ./incident.json) or --description \"…\".")

    errors = _validate_bundle(bundle)
    counts = {k: _count_section(bundle.get(k)) for k in EVIDENCE_SECTIONS if _count_section(bundle.get(k))}
    md = bundle.get("metadata")
    lineage = len((md.get("dependencies") or [])) if isinstance(md, dict) and isinstance(md.get("dependencies"), list) else 0
    if lineage:
        counts["lineage_edges"] = lineage
    alerts = _count_section(bundle.get("alerts"))
    evidence_total = sum(counts.values())

    if not errors and evidence_total == 0 and alerts == 0 and not lead_only:
        errors.append("The input contains no alerts and no evidence records.")
    if not errors and evidence_total == 0:
        warnings.append(
            "No evidence records: the description/alert is an initial lead, not verified evidence. "
            "Expect an inconclusive result."
        )
    elif not errors and evidence_total < 3:
        warnings.append(f"Only {evidence_total} evidence record(s); the investigation may be inconclusive.")

    return {
        "bundle": bundle,
        "source": source,
        "format": fmt,
        "errors": errors,
        "warnings": warnings,
        "alerts": alerts,
        "evidence_total": evidence_total,
        "evidence_by_section": counts,
        "lead_only": lead_only,
        "title": str(bundle.get("title") or ""),
    }


def _print_preview(prep: dict[str, Any]) -> None:
    def row(label: str, value: Any, style: str = "") -> None:
        _errp("  ", (f"{label + ':':<17}", "dim"), (str(value), style))

    _errp("")
    _errp(("Incident input", "accent bold"))
    row("Source", prep["source"])
    row("Format", prep["format"])
    if prep["title"]:
        row("Title", _clip(prep["title"], 90))
    if prep["errors"]:
        row("Validation", "Failed", "err bold")
    elif prep["warnings"]:
        row("Validation", "Passed with warnings", "warn")
    else:
        row("Validation", "Passed", "ok")
    row("Alerts/signals", prep["alerts"])
    breakdown = ", ".join(f"{k} {v}" for k, v in prep["evidence_by_section"].items())
    row("Evidence items", f"{prep['evidence_total']}{f'  ({breakdown})' if breakdown else ''}")
    for e in prep["errors"]:
        _errp(("  ERROR ", "err bold"), _wrap(e, indent="        ").lstrip())
    for w in prep["warnings"]:
        _errp(("  WARNING ", "warn bold"), _wrap(w, indent="          ").lstrip())


# ---------------------------------------------------------------- live progress

class ProgressRenderer:
    """
    Prints real backend AgentEvents to stderr as they arrive. No simulated progress.
    On an interactive colour terminal a pinned status line (spinner + real counters + measured clock) is shown;
    elsewhere the output is plain lines, identical in content.
    """

    def __init__(self, incident_id: str, enabled: bool = True) -> None:
        self.incident_id = incident_id
        self.enabled = enabled
        self.g = _glyphs()
        self.tool_calls = 0
        self.evidence = 0
        self.stages: dict[str, str] = {}  # label -> started | completed
        self.order: list[str] = []
        self.current = "Starting"
        self.started = time.perf_counter()
        self.theme = Theme(sys.stderr)
        self.live = LiveStatus(self.theme, self._status_parts) if enabled else None

    def _status_parts(self) -> list[Any]:
        return [
            (self.current, "soft bold"),
            ("   ", ""),
            (f"{self.tool_calls} tool calls", "dim"),
            ("  ·  ", "dim"),
            (f"{self.evidence} evidence", "dim"),
            ("  ·  ", "dim"),
            (f"{self.elapsed_s():.1f}s", "dim"),
        ]

    def _emit(self, *parts: Any) -> None:
        text = _styled(self.theme, parts, True)
        if self.live and self.live._thread:
            self.live.line(text)
        else:
            print(text, file=sys.stderr, flush=True)

    def header(self, status: str = "INVESTIGATING") -> None:
        if not self.enabled:
            return
        pad = " " * max(2, 40 - len(self.incident_id))
        self._emit("")
        self._emit(("NIRNAY", "accent bold"), ("  /  ", "dim"), (self.incident_id, "soft"), pad, (status, "accent bold"))
        self._emit("")
        if self.live:
            self.live.start()

    def close(self) -> None:
        if self.live:
            self.live.stop()

    def __call__(self, ev: AgentEvent) -> None:
        label = STAGE_LABELS.get(ev.phase, ev.phase.replace("_", " ").title())
        et = ev.event_type
        if et == "TOOL_CALL":
            self.tool_calls += 1
        elif et == "EVIDENCE_FOUND":
            self.evidence += 1
        if ev.phase != "GUARDRAILS":
            if label not in self.stages:
                self.stages[label] = "started"
                self.order.append(label)
            if et == "STAGE_STARTED":
                self.current = label
            if et in {"STAGE_COMPLETED", "PACKAGE_READY", "HYPOTHESIS_UPDATE", "CHALLENGE", "VERIFICATION"}:
                self.stages[label] = "completed"
        if not self.enabled:
            return
        g = self.g
        loop = f" (loop {ev.loop_number})" if ev.loop_number and ev.loop_number > 1 else ""
        msg = _clip(ev.message, 110)
        if et == "STAGE_STARTED":
            self._emit((g["active"], "accent"), " ", (f"{label:<14}", "bold"), " ", (msg + loop, "dim"))
        elif et in {"STAGE_COMPLETED", "PACKAGE_READY", "HYPOTHESIS_UPDATE", "CHALLENGE", "VERIFICATION"}:
            self._emit((g["done"], "ok"), " ", (f"{label:<14}", "bold"), " ", msg + loop)
        elif et == "TOOL_CALL":
            self._emit("    ", (g["sub"] + " tool      ", "dim"), (msg, "dim"))
        elif et == "EVIDENCE_FOUND":
            head, sep, rest = msg.partition(": ")
            if sep and head.startswith("EV-"):
                self._emit("    ", (g["sub"] + " evidence  ", "dim"), (head, "cyan"), (": " + rest, "dim"))
            else:
                self._emit("    ", (g["sub"] + " evidence  ", "dim"), (msg, "dim"))
        elif et == "LOOP_TRIGGERED":
            self._emit((g["active"], "warn"), " ", ("Loop          ", "bold"), " ", msg)
        elif et == "GUARDRAIL_ALERT":
            self._emit("    ", ("! guardrail ", "warn"), (msg, "dim"))
        elif et == "ERROR":
            self._emit((g["fail"], "err"), " ", (f"{label:<14}", "bold"), " ", (msg, "err"))
        elif et == "HUMAN_DECISION":
            self._emit((g["done"], "ok"), " ", ("Human gate    ", "bold"), " ", msg)

    def elapsed_s(self) -> float:
        return time.perf_counter() - self.started

    def footer(self, inc: IncidentRecord | None) -> None:
        self.close()
        if not self.enabled:
            return
        g = self.g
        _errp("")
        for label in self.order:
            done = self.stages[label] == "completed"
            _errp(
                "  ",
                (g["done"], "ok") if done else (g["fail"], "err"),
                " ",
                (f"{label:<14}", "bold"),
                (" completed", "dim") if done else (" did not complete", "err"),
            )
        m = inc.metrics if inc else None
        tools = m.tool_calls_count if m else self.tool_calls
        ev_n = len(inc.evidence_ledger) if inc else self.evidence
        _errp("")
        _errp(
            "  ", ("Tool calls ", "dim"), str(tools), "   ",
            ("Evidence retrieved ", "dim"), str(ev_n), "   ",
            ("Tokens ", "dim"), _token_text(m),
        )
        _errp("  ", ("Elapsed ", "dim"), f"{self.elapsed_s():.1f}s")
        _errp("")


def _token_text(m: Any) -> str:
    if m is None:
        return "unavailable"
    if m.token_measurement == "provider_reported":
        return f"{m.total_tokens:,} (provider-reported, {m.llm_calls} LLM call(s))"
    if m.token_measurement == "none_deterministic":
        return "n/a (deterministic engine, 0 LLM calls)"
    if m.token_measurement == "mock":
        return "n/a (mock engine)"
    return f"unavailable (provider did not report usage; {m.llm_calls} LLM call(s))"


# ---------------------------------------------------------------- result

def _is_inconclusive(inc: IncidentRecord) -> bool:
    if inc.is_false_alarm or inc.status == IncidentStatus.FALSE_ALARM:
        return False
    if not inc.rca:
        return True
    if inc.rca.uncertainty_level == "LOW_CONFIDENCE_UNCERTAIN":
        return True
    lead = max(inc.hypotheses, key=lambda h: h.confidence, default=None)
    return bool(lead and lead.status == "INCONCLUSIVE")


def _build_result(inc: IncidentRecord, llm: dict[str, Any], *, lead_only: bool, reports: dict[str, str], elapsed_s: float) -> dict[str, Any]:
    ledger = {e.evidence_id: e for e in inc.evidence_ledger}
    rca = inc.rca
    s = inc.approval_package.one_screen_summary if inc.approval_package else {}
    cited: list[str] = []
    if rca:
        for cc in rca.claim_checks:
            for eid in cc.cited_evidence_ids:
                if eid not in cited:
                    cited.append(eid)
    if not cited and inc.hypotheses:
        lead = max(inc.hypotheses, key=lambda h: h.confidence)
        cited = list(lead.supporting_evidence_ids)
    resolved = [eid for eid in cited if eid in ledger]
    unresolved = [eid for eid in cited if eid not in ledger]

    m = inc.metrics
    # A provider was configured and used for this run, but the engine got zero usable LLM responses.
    provider_failed = bool(llm.get("configured")) and m is not None and m.llm_calls == 0 and m.execution_mode != "mock"
    inconclusive = _is_inconclusive(inc)
    if inc.status == IncidentStatus.FAILED:
        outcome, code = "failed", EXIT_FAILURE
    elif provider_failed:
        outcome, code = "provider_failure", EXIT_FAILURE
    elif inc.status == IncidentStatus.FALSE_ALARM or inc.is_false_alarm:
        outcome, code = "false_alarm", EXIT_OK
    elif inconclusive:
        outcome, code = "inconclusive", EXIT_INCONCLUSIVE
    else:
        outcome, code = "completed", EXIT_OK

    uncertainty: list[str] = []
    if rca:
        if rca.uncertainty_rationale:
            uncertainty.append(rca.uncertainty_rationale)
        for me in rca.missing_evidence:
            uncertainty.append(f"Missing: {me}")
        if rca.conflicting_evidence_count:
            uncertainty.append(f"{rca.conflicting_evidence_count} conflicting evidence item(s).")
        for cc in [c for c in rca.claim_checks if c.verification_status != "VERIFIED"][:3]:
            uncertainty.append(f"Claim {cc.verification_status.lower()}: {_clip(cc.claim, 140)}")
        if rca.rejected_uncited_claims:
            uncertainty.append(f"{len(rca.rejected_uncited_claims)} uncited claim(s) rejected by the citation check.")
    if unresolved:
        uncertainty.append(f"Cited but not found in the evidence ledger: {', '.join(unresolved)}")
    if lead_only:
        uncertainty.append("Input was a free-text description only; it is an initial lead, not verified evidence.")
    if provider_failed:
        uncertainty.append(
            f"The configured provider ({llm.get('provider_label')} / {llm.get('model')}) returned no usable response; "
            "the engine fell back to deterministic analysis."
        )
    elif m and m.execution_mode == "deterministic":
        uncertainty.append("Produced by the engine's deterministic fallback (no LLM calls).")

    if outcome == "false_alarm":
        next_step = "No action needed: the engine classified this as a false alarm. Approve or reject that classification."
    elif inconclusive:
        needs = (rca.missing_evidence if rca else []) or ["additional logs, metrics or change history for the affected component"]
        next_step = f"Gather more evidence: {'; '.join(needs[:4])}. Then run `nirnay decide {inc.incident_id} more --note \"…\"`."
    elif inc.remediation:
        next_step = f"Proposed (NOT applied): {inc.remediation.title}. {inc.remediation.minimal_change_description}"
    else:
        next_step = "Review the report."

    finding = _clip(rca.root_cause_description, 420) if rca else ""
    if inconclusive and outcome != "false_alarm" and not finding.lower().startswith("inconclusive"):
        finding = f"Inconclusive — {finding}" if finding else "Inconclusive"

    return {
        "incident_id": inc.incident_id,
        "title": inc.title,
        "status": inc.status.value,
        "outcome": outcome,
        "exit_code": code,
        "what_happened": _clip(s.get("what_broke") or (rca.symptom_description if rca else inc.title), 400),
        "affected_component": s.get("first_affected_component") or inc.first_affected_component,
        "severity": s.get("severity") or inc.severity.value,
        "root_cause": {
            "finding": finding or "Inconclusive",
            "component": rca.root_cause_component if rca else None,
            "failure_class": inc.failure_class_name,
            "confidence": rca.confidence if rca else None,
            "uncertainty_level": rca.uncertainty_level if rca else None,
            "evidence_coverage": rca.evidence_coverage if rca else None,
        },
        "evidence": [
            {
                "evidence_id": eid,
                "source_type": ledger[eid].source_type,
                "source_ref": ledger[eid].source_ref,
                "title": ledger[eid].title,
            }
            for eid in resolved
        ],
        "unresolved_evidence_ids": unresolved,
        "evidence_retrieved": len(inc.evidence_ledger),
        "uncertainty": uncertainty,
        "next_step": next_step,
        "proposed_remediation_applied": False,
        "production_changes_made": False,
        "engine": {
            "provider": llm.get("provider") if llm.get("configured") else None,
            "model": llm.get("model") if llm.get("configured") else None,
            "execution_mode": m.execution_mode if m else None,
            "llm_calls": m.llm_calls if m else 0,
        },
        "metrics": {
            "tool_calls": m.tool_calls_count if m else len(inc.tool_calls),
            "total_tokens": m.total_tokens if m and m.token_measurement == "provider_reported" else None,
            "token_measurement": m.token_measurement if m else "unavailable",
            "investigation_loops": m.investigation_loops if m else inc.current_loop,
            "engine_wall_clock_ms": m.wall_clock_ms if m else None,
            "cli_elapsed_s": round(elapsed_s, 2),
        },
        "incident_report": (rep_full := build_incident_report(inc)),
        "remediation": rep_full.get("remediation"),
        "decisions": [d.model_dump() for d in inc.decisions],
        "reports": reports,
    }


def _print_result(r: dict[str, Any]) -> None:
    label, tone = {
        "completed": ("COMPLETE", "ok"),
        "inconclusive": ("INCONCLUSIVE", "warn"),
        "false_alarm": ("COMPLETE (FALSE ALARM)", "ok"),
        "provider_failure": ("COMPLETE (PROVIDER FAILURE, DETERMINISTIC FALLBACK)", "warn"),
        "failed": ("FAILED", "err"),
    }[r["outcome"]]
    th = Theme(sys.stdout)
    rep = r["incident_report"]
    _out(f"{th.c('INVESTIGATION', 'bold')} {th.c(label, tone + ' bold')}  {th.c('/', 'dim')}  {th.c(r['incident_id'], 'soft')}")
    _out("")
    for line in render_text(rep, width=min(100, shutil.get_terminal_size((100, 20)).columns - 2)).split("\n")[2:]:
        if line[:2] in {"1.", "2.", "3.", "4.", "5."}:
            _out(th.c(line, "accent bold"))
        else:
            _out(re.sub(r"\bEV-\d+\b", lambda m: th.c(m.group(0), "cyan"), line))
    if r["uncertainty"]:
        _out("")
        _out(th.c("Verifier notes", "dim"))
        for u in r["uncertainty"][:4]:
            _out(th.c(_wrap(f"- {_clip(u, 220)}"), "dim"))
    _out("")
    _out(th.c("No production changes were made.", "ok"))
    if r["reports"].get("report"):
        if r["reports"].get("pdf"):
            _out(f"{th.c('PDF    ', 'dim')}{r['reports']['pdf']}")
        _out(f"{th.c('Report ', 'dim')}{r['reports']['report']}")
        _out(f"{th.c('Package ', 'dim')}{r['reports']['package']}  {th.c('|', 'dim')}  {th.c('Trace ', 'dim')}{r['reports']['trace']}")
    if r["outcome"] != "failed":
        _out(f"{th.c('Review ', 'dim')}nirnay decide {th.c(r['incident_id'], 'soft')} approve | reject --reason \"…\" | more --note \"…\"")


def _print_summary(r: dict[str, Any]) -> None:
    """Clean post-run screen: diagnosis, confidence, status, then a menu (details on demand)."""
    label, tone = {
        "completed": ("Diagnosed", "ok"),
        "inconclusive": ("Inconclusive", "warn"),
        "false_alarm": ("False alarm", "ok"),
        "provider_failure": ("Diagnosed (fallback engine)", "warn"),
        "failed": ("Failed", "err"),
    }[r["outcome"]]
    th = Theme(sys.stdout)
    rep = r["incident_report"]
    rc, det = rep["root_cause"], rep["detection"]
    finding = rc["finding"] if rc["finding"] else r["root_cause"]["finding"]
    finding = re.sub(r"^\s*leading hypothesis \(not yet verified\):\s*", "", finding, flags=re.I)
    finding = re.sub(r"\s*\(\d+% confidence\)", "", finding)
    conf = rc["confidence_pct"]
    level = {"HIGH_CONFIDENCE": "high", "MODERATE_CONFIDENCE": "moderate", "LOW_CONFIDENCE_UNCERTAIN": "low"}.get(
        r["root_cause"].get("uncertainty_level") or "", "")
    cites = ", ".join(k["evidence_id"] for k in rep["evidence"]["key"]) or "none"
    w = max(40, min(96, shutil.get_terminal_size((100, 20)).columns - 21))

    def row(name: str, value: str, style: str = "") -> None:
        lines = textwrap.wrap(value, w) or [""]
        _out(f"  {th.c(name.ljust(16), 'dim')}{th.c(lines[0], style) if style else lines[0]}")
        for extra in lines[1:]:
            _out(f"  {' ' * 16}{th.c(extra, style) if style else extra}")

    _out("")
    _out(f"  {th.c('INVESTIGATION COMPLETE', 'accent bold')}  {th.c(r['incident_id'], 'dim')}")
    _out("")
    row("Verdict", det.get("verdict", ""))
    row("Probable cause" if rc["hypothesis_unverified"] else "Root cause", finding, "bold")
    row("Confidence", f"{conf}%" + (f" ({level})" if level else ""))
    for chk in rc.get("to_confirm_next", [])[:2]:
        row("Confirm", chk)
    row("Status", f"{label}  ·  {det['severity']}  ·  {det['failure_domain']}", tone)
    row("Evidence", cites, "cyan")
    rem = rep.get("remediation")
    if rem:
        row("Fix", _clip(f"{rem['title']} ({rem['file']}) - proposed, not applied", 160))
    nxt = re.split(r"(?<=[.)])\s+(?=[A-Z])", rep["investigation"]["next_step"].strip(), maxsplit=1)[0]
    row("Next step", _clip(nxt, 150))
    _out("")
    _out(th.c("  No production changes were made.", "ok"))


def _post_run_menu(r: dict[str, Any], args: argparse.Namespace, store: PlatformStore) -> None:
    th = Theme(sys.stdout)
    while True:
        _out("")
        _out(f"  {th.c('What would you like to do?', 'bold')}")
        _out(f"  {th.c('[r]', 'accent')} Run another investigation")
        _out(f"  {th.c('[v]', 'accent')} View detailed evidence")
        _out(f"  {th.c('[s]', 'accent')} Exit")
        choice = _ask("\n  Select an option", "s").strip().lower()[:1]
        if choice == "v":
            _out("")
            _print_result(r)
        elif choice == "r":
            nxt = _ask("\n  Path to the incident file or folder (blank to cancel)", "").strip().strip('"')
            if not nxt:
                continue
            nargs = argparse.Namespace(**{**vars(args), "path": nxt, "description": None})
            try:
                cmd_investigate(nargs, store=store)
                args._last_incident_id = getattr(nargs, "_last_incident_id", getattr(args, "_last_incident_id", None))
            except CliError as exc:
                _err(f"  {exc}")
            return
        else:
            _out(th.c(f"\n  Review later: nirnay decide {r['incident_id']} approve | reject --reason \"...\" | more --note \"...\"", "dim"))
            return


def _write_reports(inc: IncidentRecord, out_dir: Path) -> dict[str, str]:
    if inc.approval_package is None:
        return {}
    _write_incident_artifacts(inc, out_dir)
    pdf_path = out_dir / f"{inc.incident_id}_incident_report.pdf"
    try:
        from backend.report_pdf import render_report_pdf

        pdf_path.write_bytes(render_report_pdf(inc))
        pdf = str(pdf_path)
    except Exception:  # a missing/failed PDF must never break an investigation
        pdf = ""
    return {
        **({"pdf": pdf} if pdf else {}),
        "report": str(out_dir / f"{inc.incident_id}_approval_package.md"),
        "package": str(out_dir / f"{inc.incident_id}_approval_package.json"),
        "trace": str(out_dir / f"{inc.incident_id}_reasoning_trace.json"),
    }


# ---------------------------------------------------------------- commands

def _new_incident_id() -> str:
    return f"INC-{time.strftime('%Y%m%d', time.gmtime())}-{uuid.uuid4().hex[:6].upper()}"


def _mark_failed(store: PlatformStore, incident_id: str, message: str) -> None:
    inc = store.incidents.get(incident_id)
    if inc is None:
        return
    inc.status = IncidentStatus.FAILED
    if any(e.event_type == "ERROR" and e.message == message for e in inc.events[-3:]):
        inc.updated_at = utc_now_iso()
        return
    inc.events.append(
        AgentEvent(
            event_id=f"EVT-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id=incident_id,
            agent="CLI",
            phase=inc.events[-1].phase if inc.events else "DETECTION",
            event_type="ERROR",
            message=message,
            loop_number=inc.current_loop,
        )
    )
    inc.updated_at = utc_now_iso()
    try:
        store.persistence.save_incident_state(inc, store.bundles_by_incident.get(incident_id, {}))
    except Exception:
        pass


def _input_fingerprint(path: str | None, description: str | None) -> str:
    """Hash of the raw input (file bytes / folder contents / description), so identical input is recognised."""
    import hashlib

    h = hashlib.sha256()
    if path:
        root = Path(path).expanduser()
        files = sorted(f for f in root.rglob("*") if f.is_file()) if root.is_dir() else [root]
        for f in files:
            h.update(f.name.encode("utf-8") if root.is_file() else str(f.relative_to(root)).replace("\\", "/").encode("utf-8"))
            try:
                h.update(f.read_bytes())
            except OSError:
                h.update(b"?")
    h.update((description or "").encode("utf-8"))
    return h.hexdigest()


def _find_previous(store: PlatformStore, fp: str) -> IncidentRecord | None:
    """Most recent finished run on identical input with the same engine kind (LLM runs only)."""
    want = "live_llm"
    best: IncidentRecord | None = None
    for iid, b in store.bundles_by_incident.items():
        inc = store.incidents.get(iid)
        if not inc or inc.rca is None or inc.status == IncidentStatus.FAILED or not inc.approval_package:
            continue
        if inc.metrics and inc.metrics.execution_mode != want and not rule_based_allowed():
            continue
        if b.get("input_fingerprint") == fp and (best is None or (inc.updated_at or "") > (best.updated_at or "")):
            best = inc
    return best


def _present_result(inc: IncidentRecord, llm: dict[str, Any], prep: dict[str, Any], reports: dict[str, str], elapsed: float, args: argparse.Namespace, store: PlatformStore) -> int:
    result = _build_result(inc, llm, lead_only=prep["lead_only"], reports=reports, elapsed_s=elapsed)
    if result["outcome"] == "provider_failure":
        _err(
            f"Provider failure: {llm['provider_label']} ({llm['model']}) returned no usable response for any agent call"
            f"{': ' + _last_err if (_last_err := last_llm_error()) else ''}. "
            "Check the key and model with `nirnay doctor --test-provider`."
        )
    if args.json:
        _out(json.dumps(result, indent=2, default=str))
    elif _is_interactive() and sys.stdout.isatty() and result["outcome"] != "failed" and not getattr(args, "_in_guided", False):
        _print_summary(result)
        args._last_incident_id = inc.incident_id
        _post_run_menu(result, args, store)
    else:
        _print_result(result)
    args._last_incident_id = inc.incident_id  # used by the guided flow
    return int(result["exit_code"])


def cmd_investigate(args: argparse.Namespace, *, store: PlatformStore | None = None) -> int:
    data_dir = _resolve_data_dir(getattr(args, "data_dir", None))
    prep = _prepare_input(args.path, args.description)  # validate before touching storage
    store = store or _open_store(data_dir)
    cfg, llm = _resolve_llm(store, args.provider, args.model)
    _print_preview(prep)
    if prep["errors"]:
        _err("\nInput rejected. Nothing was investigated.")
        return EXIT_USAGE

    if not llm["configured"] and not rule_based_allowed():
        if _is_interactive() and _onboard_provider(store):
            cfg, llm = _resolve_llm(store, args.provider, args.model)
        if not llm["configured"]:
            _err(
                "\nNo LLM provider is configured. NIRNAY investigates with an LLM agent by default.\n"
                "  Set one up:   nirnay            (guided setup, saves the key to .env)\n"
                "  Or one run:   set GEMINI_API_KEY (or OPENAI_API_KEY) and pass --provider gemini|openai"
            )
            return EXIT_USAGE
    _err(f"\n  Engine:          {_llm_line(llm)}")
    _err(f"  Storage:         SQLite {store.persistence.db_path}")

    if getattr(args, "confirm", False) and not args.yes:  # only the guided flow asks; an explicit command is the intent
        if not _confirm("\nStart investigation?", True):
            _err("Cancelled. Nothing was investigated.")
            return EXIT_OK

    out_dir = Path(args.out).expanduser().resolve() if args.out else (data_dir / "reports")
    fp = _input_fingerprint(args.path, args.description)
    prep["bundle"]["input_fingerprint"] = fp
    prev = None if getattr(args, "fresh", False) else _find_previous(store, fp)
    if prev is not None:
        _err(f"\n  Saved result  This input was already investigated ({prev.incident_id}, {(prev.updated_at or '')[:16].replace('T', ' ')}). "
             "Showing it without re-running.\n                Use --fresh to investigate again.")
        try:
            reports = _write_reports(prev, out_dir)
        except OSError:
            reports = {}
        return _present_result(prev, llm, prep, reports, 0.0, args, store)
    incident_id = _new_incident_id()
    renderer = ProgressRenderer(incident_id, enabled=not args.quiet)
    renderer.header()
    store.config = cfg  # applies to this run only; not persisted
    try:
        try:
            inc = store.create_and_run_incident(
                prep["bundle"],
                source_bundle_id=str(prep["bundle"].get("bundle_id") or "") or None,
                run_async=False,
                step_delay_s=0.0,
                on_event=renderer,
                incident_id=incident_id,
            )
        finally:
            renderer.close()
    except KeyboardInterrupt:
        _mark_failed(store, incident_id, "Run interrupted by the user (Ctrl+C); partial results were not verified.")
        _err(
            f"\nInterrupted (Ctrl+C). The run happened inside this process and has stopped; nothing continues in the background.\n"
            f"Incident {incident_id} is saved with status FAILED and no RCA. This CLI has no resume command; "
            f"re-run `nirnay investigate` to start over.\nNo production changes were made."
        )
        return EXIT_INTERRUPTED
    except LLMUnavailableError as exc:
        _mark_failed(store, incident_id, f"Investigation stopped: {exc}")
        _err(f"\nInvestigation stopped: {exc}\nNo result was produced and nothing was changed. Fix the issue above and run the command again.")
        _err(f"Incident {incident_id} saved with status FAILED. No production changes were made.")
        return EXIT_FAILURE
    except Exception as exc:
        _mark_failed(store, incident_id, f"Run failed: {type(exc).__name__}")
        _err(f"\nInvestigation failed: {type(exc).__name__}: {_safe(exc)}")
        _err(f"Incident {incident_id} saved with status FAILED. No production changes were made.")
        return EXIT_FAILURE

    renderer.footer(inc)
    try:
        reports = _write_reports(inc, out_dir)
    except OSError as exc:
        _err(f"Warning: could not write report files to {out_dir}: {_safe(exc)}")
        reports = {}
    return _present_result(inc, llm, prep, reports, renderer.elapsed_s(), args, store)


DECISION_MAP = {
    "approve": ApprovalDecisionType.APPROVE,
    "reject": ApprovalDecisionType.REJECT,
    "more": ApprovalDecisionType.REQUEST_MORE_INVESTIGATION,
}
DECIDABLE_STATUSES = {IncidentStatus.PENDING_APPROVAL, IncidentStatus.NEEDS_MORE_INFO, IncidentStatus.FALSE_ALARM}


def _default_reviewer() -> str:
    import getpass

    env = (os.getenv("NIRNAY_REVIEWER") or "").strip()
    if env:
        return env
    try:
        return f"cli:{getpass.getuser()}"
    except Exception:
        return "cli-reviewer"


def cmd_decide(args: argparse.Namespace, *, store: PlatformStore | None = None) -> int:
    data_dir = _resolve_data_dir(getattr(args, "data_dir", None))
    store = store or _open_store(data_dir)
    action = args.action
    decision = DECISION_MAP[action]
    interactive = _is_interactive()

    inc = store.incidents.get(args.incident_id)
    if inc is None:
        _err(f"Incident '{args.incident_id}' not found in {store.persistence.db_path}. See `nirnay history`.")
        return EXIT_DECISION
    if inc.approval_package is None or inc.status not in DECIDABLE_STATUSES:
        _err(
            f"Incident {inc.incident_id} has status {inc.status.value}; a decision can only be recorded when it is "
            f"{' / '.join(sorted(s.value for s in DECIDABLE_STATUSES))} and has an approval package."
        )
        return EXIT_DECISION

    # `--reason` is the documented flag for reject and `--note` for more; either is accepted for both.
    note = ((args.reason if action == "reject" else args.note) or args.note or args.reason or "").strip()
    if action in {"reject", "more"} and not note:
        flag = "--reason" if action == "reject" else "--note"
        if interactive:
            q = "Reason for rejection" if action == "reject" else "What should be investigated further"
            note = _ask(f"{q} (required): ").strip()
        if not note:
            _err(f"`decide {action}` requires {flag} \"…\".")
            return EXIT_USAGE

    reviewer = (args.reviewer or _default_reviewer()).strip()
    effect = {
        "approve": "Records approval of the investigation package only. No remediation is executed; nothing in production changes.",
        "reject": "Records the rejection and your reason. No changes are applied.",
        "more": "Records your request and runs one additional read-only investigation loop using your note as guidance.",
    }[action]
    _err(f"\nIncident:        {inc.incident_id} — {_clip(inc.title, 70)}")
    _err(f"Current status:  {inc.status.value}")
    _err(f"Requested:       {decision.value}")
    if note:
        _err(f"{'Reason:' if action == 'reject' else 'Note:':<17}{_clip(note, 200)}")
    _err(f"Reviewer:        {reviewer}")
    _err(f"Effect:          {effect}")

    if not args.yes:
        if not interactive:
            _err("\nRefusing to record a decision without confirmation in a non-interactive session. Re-run with --yes.")
            return EXIT_USAGE
        if not _confirm("\nRecord this decision?", False):
            _err("Cancelled. No decision recorded.")
            return EXIT_OK

    cfg, llm = _resolve_llm(store)
    store.config = cfg
    renderer = ProgressRenderer(inc.incident_id, enabled=(action == "more" and not args.quiet))
    if action == "more":
        renderer.header("RE-INVESTIGATING")
    try:
        try:
            inc = store.record_human_decision(inc.incident_id, decision, reviewer, note, on_event=renderer)
        finally:
            renderer.close()
    except PermissionError as exc:
        _err(f"Decision blocked by approval-gate policy: {_safe(exc)}")
        return EXIT_DECISION
    except KeyboardInterrupt:
        _err("\nInterrupted during the additional investigation loop. The decision may be only partially saved; check `nirnay history`.")
        return EXIT_INTERRUPTED
    except Exception as exc:
        _err(f"Could not record decision: {type(exc).__name__}: {_safe(exc)}")
        return EXIT_DECISION

    rec = inc.decisions[-1]
    out_dir = Path(args.out).expanduser().resolve() if getattr(args, "out", None) else (data_dir / "reports")
    try:
        reports = _write_reports(inc, out_dir)
    except OSError:
        reports = {}

    payload: dict[str, Any] = {
        "incident_id": inc.incident_id,
        "decision": rec.decision.value,
        "decision_id": rec.decision_id,
        "reviewer": rec.reviewer,
        "notes": rec.notes,
        "timestamp": rec.timestamp,
        "status": inc.status.value,
        "execution_performed": rec.execution_performed,
        "production_changes_made": False,
        "recorded_in": str(store.persistence.db_path),
        "reports": reports,
    }
    if action == "more":
        renderer.footer(inc)
        payload["result"] = _build_result(inc, llm, lead_only=False, reports=reports, elapsed_s=renderer.elapsed_s())
    if args.json:
        _out(json.dumps(payload, indent=2, default=str))
    else:
        _out(f"Recorded {rec.decision.value} for {inc.incident_id} ({rec.decision_id}) by {rec.reviewer} at {rec.timestamp}.")
        _out(f"Status: {inc.status.value}. Stored in {store.persistence.db_path} (decision + audit log).")
        _out("No remediation was executed. No production changes were made.")
        if action == "more":
            _out("")
            _print_result(payload["result"])
    return EXIT_OK


def cmd_history(args: argparse.Namespace) -> int:
    data_dir = _resolve_data_dir(getattr(args, "data_dir", None))
    store = _open_store(data_dir)
    rows = sorted(store.incidents.values(), key=lambda i: i.updated_at or "", reverse=True)[: max(1, args.limit)]
    if args.json:
        _out(json.dumps([
            {
                "incident_id": i.incident_id,
                "title": i.title,
                "status": i.status.value,
                "confidence": i.rca.confidence if i.rca else None,
                "uncertainty_level": i.rca.uncertainty_level if i.rca else None,
                "created_at": i.created_at,
                "updated_at": i.updated_at,
                "last_decision": i.decisions[-1].decision.value if i.decisions else None,
            }
            for i in rows
        ], indent=2))
        return EXIT_OK
    _err(f"Incidents in {store.persistence.db_path} ({len(store.incidents)} total)")
    if not rows:
        _out("No incidents yet. Start one with: nirnay investigate <path>")
        return EXIT_OK
    _out(f"{'INCIDENT':<24} {'STATUS':<17} {'CONF':>5}  {'UPDATED':<19}  TITLE")
    for i in rows:
        conf = f"{int(i.rca.confidence * 100)}%" if i.rca else "-"
        dec = f" [{i.decisions[-1].decision.value}]" if i.decisions else ""
        _out(f"{i.incident_id:<24} {i.status.value:<17} {conf:>5}  {(i.updated_at or '')[:19]:<19}  {_clip(i.title, 60)}{dec}")
    return EXIT_OK


def cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    if getattr(args, "data_dir", None):
        os.environ["NIRNAY_DATA_DIR"] = str(args.data_dir)
    root = Path(__file__).resolve().parent
    reload = not args.no_reload
    _err(f"NIRNAY web app  http://{args.host}:{args.port}/app   ({'auto-reload on' if reload else 'auto-reload off'}; Ctrl+C to stop)")
    try:
        uvicorn.run(
            "backend.main:app",
            host=args.host,
            port=args.port,
            reload=reload,
            reload_dirs=[str(root)] if reload else None,  # watch backend code only, never the database files
            log_level="warning",
        )
    except KeyboardInterrupt:
        pass
    _err("\nNIRNAY web app stopped.")
    return EXIT_OK


def cmd_doctor(args: argparse.Namespace) -> int:
    from backend import __version__
    from backend.orchestrator.llm_client import validate_provider_key

    data_dir = _resolve_data_dir(getattr(args, "data_dir", None))
    report: dict[str, Any] = {"version": __version__, "python": sys.version.split()[0]}
    code = EXIT_OK
    storage = _storage_check(data_dir)
    report["storage"] = storage
    store = None
    if storage["writable"]:
        try:
            store = _open_store(data_dir)
        except CliError as exc:
            storage["writable"], storage["error"] = False, str(exc)
    if not storage["writable"]:
        code = EXIT_USAGE

    llm: dict[str, Any] = {"configured": False}
    if store is not None:
        try:
            _, llm = _resolve_llm(store, getattr(args, "provider", None), getattr(args, "model", None))
        except CliError as exc:
            llm = {"configured": False, "error": str(exc)}
            code = EXIT_USAGE
        mem_repo = type(getattr(store.memory, "repo", None)).__name__
        report["investigation_memory"] = "PostgreSQL/Supabase" if "Postgres" in mem_repo else f"SQLite ({storage['path']})"
        report["playbooks"] = len(store.registry.list_all())
        report["guardrails"] = {
            "read_only_tools": store.config.enforce_read_only_tools,
            "human_approval_gate": store.config.require_human_approval_gate,
            "secret_redaction": store.config.enable_secret_redaction,
        }
    report["llm"] = llm

    test_res = None
    if args.test_provider:
        if llm.get("configured"):
            key_vars = {"gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY"), "openai": ("OPENAI_API_KEY",)}[llm["provider"]]
            key = next((os.getenv(v) for v in key_vars if (os.getenv(v) or "").strip()), "")
            if not args.json:
                _err("Testing provider with a small request…")
            ok, msg = validate_provider_key(llm["provider"], key or "", llm["model"])
            test_res = {"ok": ok, "message": msg}
            if not ok:
                code = EXIT_FAILURE
        else:
            test_res = {"ok": False, "message": "No provider configured; nothing to test."}
            code = code or EXIT_USAGE
    report["provider_test"] = test_res
    report["exit_code"] = code

    if args.json:
        _out(json.dumps(report, indent=2, default=str))
        return code

    g = _glyphs()
    ok_s, bad_s = g["done"], g["fail"]
    _out(f"NIRNAY doctor  (v{__version__}, Python {report['python']})")
    _out("")
    if llm.get("error"):
        _out(f"  {bad_s} LLM provider         {llm['error']}")
    elif llm.get("configured"):
        _out(f"  {ok_s} LLM provider         {_llm_line(llm)}")
        _out(f"                         provider from {llm['provider_source']}, model from {llm['model_source']}")
    else:
        _out(f"  {g['pending']} LLM provider         {_llm_line(llm) if 'engine_mode' in llm else 'Not configured'}")
        _out("                         investigations run the deterministic fallback; run `nirnay` to configure Gemini or OpenAI")
    if test_res is None:
        _out(f"  {g['pending']} Provider test        skipped (`nirnay doctor --test-provider` makes one small real request)")
    else:
        _out(f"  {ok_s if test_res['ok'] else bad_s} Provider test        {test_res['message']}")
    if storage["writable"]:
        _out(f"  {ok_s} Incident storage     SQLite {storage['path']} (writable, {storage['incidents']} incident(s))")
        _out(f"                         {storage['durability']}")
    else:
        _out(f"  {bad_s} Incident storage     SQLite {storage['path']} NOT writable: {storage['error']}")
    if "investigation_memory" in report:
        _out(f"  {ok_s} Investigation memory {report['investigation_memory']}")
        _out(f"  {ok_s} Playbooks            {report['playbooks']} loaded")
        gr = report["guardrails"]
        _out(f"  {ok_s} Guardrails           read-only tools={gr['read_only_tools']}, human approval gate={gr['human_approval_gate']}, redaction={gr['secret_redaction']}")
    _out(f"  {ok_s} Reports directory    {data_dir / 'reports'}")
    return code


def cmd_guided(args: argparse.Namespace) -> int:
    data_dir = _resolve_data_dir(getattr(args, "data_dir", None))
    from backend import __version__

    theme = Theme(sys.stderr)
    _err("")
    enc = (getattr(sys.stderr, "encoding", None) or "ascii").lower()
    try:
        if os.getenv("NIRNAY_ASCII") == "1":
            raise UnicodeError
        "▀▄█".encode(enc)
        show_banner(
            theme,
            subtitle=[("v" + __version__, "dim"), ("  ·  read-only  ·  human approval gate  ·  no production changes", "dim")],
            tagline=TAGLINE,
        )
    except UnicodeError:
        _err(LOGO_ASCII.strip("\n"))
        _err(f"\n{TAGLINE}")
    g = _glyphs()
    storage = _storage_check(data_dir)
    _errp("")
    _errp(("Setup check", "accent bold"))
    if not storage["writable"]:
        _errp("  ", (g["fail"], "err"), " ", ("Incident storage  ", "dim"), (f"SQLite NOT writable at {storage['path']}: {storage['error']}", "err"))
        return EXIT_USAGE
    store = _open_store(data_dir)
    _, llm = _resolve_llm(store)
    if llm["configured"]:
        _errp("  ", (g["done"], "ok"), " ", ("LLM provider     ", "dim"), _llm_line(llm))
    else:
        _errp("  ", (g["pending"], "warn"), " ", ("LLM provider     ", "dim"), ("Not configured", "warn"))
    _errp("  ", (g["done"], "ok"), " ", ("Incident storage ", "dim"), f"SQLite available ({storage['path']})")

    if not llm["configured"]:
        if _confirm("\nConfigure your LLM provider now?", True):
            if not _onboard_provider(store):
                _err("Continuing without an LLM provider: investigations use the deterministic fallback (no LLM calls).")
        else:
            _err("Continuing without an LLM provider: investigations use the deterministic fallback (no LLM calls).")

    _err("\nIncident input")
    _err("  Enter a path to a JSON incident bundle (or a directory / .zip of incident files),")
    _err("  or press Enter to describe the incident in words.")
    path = _ask("  Path: ").strip().strip('"').strip("'")
    description = None
    if not path:
        description = _ask("  Describe the incident: ").strip()
        if not description:
            _err("No input given. Nothing to investigate.")
            return EXIT_USAGE
    inv_args = argparse.Namespace(
        path=path or None, description=description, yes=False, json=False, quiet=False,
        provider=None, model=None, out=None, confirm=True, data_dir=getattr(args, "data_dir", None),
    )
    code = cmd_investigate(inv_args, store=store)
    inc_id = getattr(inv_args, "_last_incident_id", None)
    if not inc_id or code not in {EXIT_OK, EXIT_INCONCLUSIVE}:
        return code
    choice = _ask("\nRecord a review decision now? [a]pprove / [r]eject / [m]ore investigation / [s]kip (default s): ", "s").lower()
    action = {"a": "approve", "r": "reject", "m": "more"}.get(choice[:1])
    if not action:
        _err(f"Skipped. Decide later with: nirnay decide {inc_id} approve|reject|more")
        return code
    dec_args = argparse.Namespace(
        incident_id=inc_id, action=action, reason=None, note=None, reviewer=None,
        yes=False, json=False, quiet=False, out=None, data_dir=getattr(args, "data_dir", None),
    )
    dcode = cmd_decide(dec_args, store=store)
    return dcode if dcode != EXIT_OK else code


# ---------------------------------------------------------------- parser

HELP_EPILOG = """\
examples:
  nirnay                                   guided start (terminal only)
  nirnay investigate ./incident.json       preview, run, summarise  
  nirnay investigate ./incident.json --yes --json > result.json
  nirnay investigate --description "Pipeline is failing"
  nirnay decide INC-20261224-ABC123 approve
  nirnay decide INC-20261224-ABC123 reject --reason "Evidence does not support RCA"
  nirnay decide INC-20261224-ABC123 more --note "Check deployment history"
  nirnay history
  nirnay doctor --test-provider

supported input: a .json incident bundle; a directory or .zip of incident files; or a single
.yaml/.yml/.csv/.log/.txt/.diff/.patch/.jsonl file (parsed by the existing ingestion adapters).

configuration precedence: command-line option > environment (NIRNAY_PROVIDER, NIRNAY_MODEL,
GEMINI_API_KEY / OPENAI_API_KEY, NIRNAY_DATA_DIR) > saved config (.env + SQLite) > defaults.

exit codes: 0 ok | 1 investigation/runtime/provider failure | 2 invalid arguments, input or config
            3 completed but root cause inconclusive | 4 decision not recorded / rejected by validation

Approving never executes a remediation. NIRNAY makes no production changes.
"""


def _add_legacy_parsers(sub: Any) -> None:
    """Pre-existing commands, kept working but hidden from --help."""
    run_p = sub.add_parser("run")
    run_p.add_argument("bundle", nargs="?")
    run_p.add_argument("--sample")
    run_p.add_argument("--signal", "--alert", dest="signal")
    run_p.add_argument("--log-file", type=Path)
    run_p.add_argument("--log", action="append", default=[])
    run_p.add_argument("--component")
    run_p.add_argument("--severity", default="HIGH")
    run_p.add_argument("--stdin", action="store_true")
    run_p.add_argument("-i", "--interactive", action="store_true")
    run_p.add_argument("--engine", choices=["gemini_agentic", "openai_agentic", "deterministic_framework", "deterministic", "mock", "live_llm"])
    run_p.add_argument("--model")
    run_p.add_argument("--api-key")
    run_p.add_argument("--out", type=Path, default=Path("deliverables/custom"))
    run_p.add_argument("--no-out", action="store_true")
    run_p.add_argument("--save", action="store_true")
    run_p.add_argument("--decide", choices=["APPROVE", "REJECT", "REQUEST_MORE_INVESTIGATION"])
    run_p.add_argument("--reviewer", default="oncall-engineer")
    run_p.add_argument("--notes", default="")
    run_p.add_argument("--json", action="store_true")
    run_p.add_argument("-q", "--quiet", action="store_true")
    int_p = sub.add_parser("interactive")
    int_p.add_argument("--out", type=Path, default=Path("deliverables/custom"))
    int_p.add_argument("--save", action="store_true")
    sub.add_parser("samples")
    sub.add_parser("status")
    exp_p = sub.add_parser("export-deliverables")
    exp_p.add_argument("--dir", type=Path, default=ROOT_DIR / "deliverables")


def build_parser() -> argparse.ArgumentParser:
    from backend import __version__

    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--data-dir", default=argparse.SUPPRESS, help="Incident storage directory (default: <repo>/.platform_data; env NIRNAY_DATA_DIR)")

    parser = argparse.ArgumentParser(
        prog="nirnay",
        description=_logo() + "\n\n" + TAGLINE + "\nEvidence-grounded incident investigation from your terminal.",
        epilog=HELP_EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--version", action="version", version=f"nirnay {__version__}")
    parser.add_argument("--data-dir", default=None, help=argparse.SUPPRESS)
    sub = parser.add_subparsers(dest="command", metavar="<command>")

    inv = sub.add_parser("investigate", parents=[common], help="Investigate an incident input",
                         description="Preview and validate the input, confirm, run the existing agent engine, and print an evidence-backed summary.")
    inv.add_argument("path", nargs="?", help="Incident input: .json bundle, directory, .zip, or a supported single file")
    inv.add_argument("-d", "--description", help="Free-text incident description (treated as an initial lead, not evidence)")
    inv.add_argument("-y", "--yes", action="store_true", help="Accepted for compatibility; investigate no longer asks for confirmation")
    inv.add_argument("--json", action="store_true", help="Print the result as JSON on stdout (progress stays on stderr)")
    inv.add_argument("-q", "--quiet", action="store_true", help="Do not print live progress events")
    inv.add_argument("--provider", choices=["gemini", "openai"], help="LLM provider for this run (overrides env/saved config)")
    inv.add_argument("--model", help="Model id for this run (e.g. gemini-3.1-flash-lite, gpt-4o-mini)")
    inv.add_argument("--fresh", action="store_true", help="Re-run the investigation even if this exact input was already investigated")
    inv.add_argument("--out", help="Directory for report files (default: <data-dir>/reports)")

    dec = sub.add_parser("decide", parents=[common], help="Record a human review decision (approve | reject | more)",
                         description="Record a human review decision in the incident and audit records. Approval never executes a remediation.")
    dec.add_argument("incident_id", help="Incident ID (see `nirnay history`)")
    dec.add_argument("action", choices=["approve", "reject", "more"], help="approve the package | reject it | request more investigation")
    dec.add_argument("--reason", help="Reason for rejection (required for reject)")
    dec.add_argument("--note", help="Note/question for further investigation (required for more)")
    dec.add_argument("--reviewer", help="Reviewer identity for the audit log (default: env NIRNAY_REVIEWER or cli:<os user>)")
    dec.add_argument("-y", "--yes", action="store_true", help="Record without the confirmation prompt (required when non-interactive)")
    dec.add_argument("--json", action="store_true", help="Print the recorded decision as JSON on stdout")
    dec.add_argument("-q", "--quiet", action="store_true", help="Do not print live progress for `more`")
    dec.add_argument("--out", help="Directory for updated report files (default: <data-dir>/reports)")

    his = sub.add_parser("history", parents=[common], help="List stored incidents and their review status")
    his.add_argument("-n", "--limit", type=int, default=20, help="Number of incidents to show (default 20)")
    his.add_argument("--json", action="store_true", help="Print as JSON")

    srv = sub.add_parser("serve", help="Start the web app (auto-reloads when backend code changes)")
    srv.add_argument("--port", type=int, default=8000)
    srv.add_argument("--host", default="127.0.0.1")
    srv.add_argument("--no-reload", action="store_true", help="Do not restart automatically on code changes")
    srv.add_argument("--data-dir", default=argparse.SUPPRESS, help=argparse.SUPPRESS)

    doc = sub.add_parser("doctor", parents=[common], help="Check provider configuration and incident storage")
    doc.add_argument("--test-provider", action="store_true", help="Make one small real request to validate the configured provider key/model")
    doc.add_argument("--provider", choices=["gemini", "openai"], help=argparse.SUPPRESS)
    doc.add_argument("--model", help=argparse.SUPPRESS)
    doc.add_argument("--json", action="store_true", help="Print as JSON")

    _add_legacy_parsers(sub)
    return parser


def _run_legacy(args: argparse.Namespace, parser: argparse.ArgumentParser) -> int:
    """Pre-existing commands (run / interactive / samples / status / export-deliverables)."""
    if args.command == "samples":
        print("Built-in NIRNAY Sample Bundles:")
        for b in SAMPLE_BUNDLES:
            print(f"  {b['bundle_id']}  -  {b['title']}")
        return 0

    if args.command == "status":
        cfg = PlatformConfig()
        reg = PlaybookRegistry()
        print(json.dumps({
            "platform": "NIRNAY — Agentic Incident Intelligence",
            "llm_status": get_llm_status(cfg),
            "playbooks_loaded": len(reg.list_all()),
            "read_only_enforced": cfg.enforce_read_only_tools,
            "human_gate_enforced": cfg.require_human_approval_gate,
        }, indent=2))
        return 0

    if args.command == "export-deliverables":
        summary = export_all_deliverables(args.dir)
        print(json.dumps(summary["totals"], indent=2))
        return 0

    if args.command == "interactive":
        bundle, source_id, cfg = _prompt_interactive_input()
        print("\nRunning 8-agent investigation pipeline...\n")
        inc = run_bundle(bundle, source_bundle_id=source_id, out_dir=args.out, config=cfg, stream_events=True, save_to_store=args.save)
        _print_report(inc, cfg)
        inc = _interactive_human_gate(inc, bundle, cfg, args.out, args.save)
        if args.out:
            print(f"Artifacts written to: {args.out / (inc.incident_id + '_approval_package.md')}")
        return 0

    if args.command == "run":
        if args.interactive and not (args.bundle or args.sample or args.signal or args.log_file or args.log or args.stdin):
            bundle, source_id, _ = _prompt_interactive_input()
        else:
            stdin_data = sys.stdin.read() if args.stdin else None
            bundle, source_id = build_input_bundle(
                bundle_arg=args.bundle, sample_id=args.sample, signal=args.signal, log_file=args.log_file,
                log_lines=args.log, component=args.component, severity=args.severity, stdin_text=stdin_data,
            )
        cfg = _build_config(engine=args.engine, model=args.model, api_key=args.api_key)
        out_target = None if args.no_out else args.out
        stream = not args.json and not args.quiet
        if stream:
            safe_hdr, _, _ = redact_sensitive_text(str(bundle.get("title") or ""), enabled=cfg.enable_secret_redaction)
            print(f"\nRunning NIRNAY agents on '{safe_hdr}'...\n")
        inc = run_bundle(bundle, source_bundle_id=source_id, out_dir=out_target, config=cfg, stream_events=stream, save_to_store=args.save)
        if args.decide:
            inc = _apply_decision(
                inc, bundle, ApprovalDecisionType(args.decide), reviewer=args.reviewer, notes=args.notes,
                config=cfg, out_dir=out_target, save_to_store=args.save, stream_events=stream,
            )
        if args.json:
            payload = inc.approval_package.one_screen_summary if inc.approval_package else {}
            print(json.dumps({"incident_id": inc.incident_id, "status": inc.status.value, "summary": payload}, indent=2))
            return 0
        _print_report(inc, cfg)
        if args.interactive:
            inc = _interactive_human_gate(inc, bundle, cfg, out_target, args.save)
        if out_target:
            print(f"Saved package & trace in: {out_target}")
        return 0

    parser.print_help()
    return EXIT_USAGE


def main(argv: list[str] | None = None) -> int:
    _ensure_utf8_stdio()
    enable_windows_vt()
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if args.command is None:
            if _is_interactive():
                return cmd_guided(args)
            parser.print_help(sys.stderr)
            return EXIT_OK
        if args.command == "investigate":
            return cmd_investigate(args)
        if args.command == "decide":
            return cmd_decide(args)
        if args.command == "history":
            return cmd_history(args)
        if args.command == "doctor":
            return cmd_doctor(args)
        if args.command == "serve":
            return cmd_serve(args)
        return _run_legacy(args, parser)
    except CliError as exc:
        _err(f"Error: {exc}")
        return exc.code
    except KeyboardInterrupt:
        _err("\nInterrupted.")
        return EXIT_INTERRUPTED
    except (ValueError, FileNotFoundError) as exc:
        _err(f"Error: {_safe(exc)}")
        return EXIT_USAGE


if __name__ == "__main__":
    raise SystemExit(main())
