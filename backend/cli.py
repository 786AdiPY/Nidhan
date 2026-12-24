from __future__ import annotations

import argparse
import json
import os
import sys
import uuid
from pathlib import Path
from typing import Any

from backend.bundles.samples import GROUND_TRUTH_CATALOG, SAMPLE_BUNDLES
from backend.evaluator import evaluate_against_ground_truth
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
        "optional_external_llm_models": ["gemini-2.5-flash", "openai-gpt-4o (disabled unless user supplies API key)"],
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


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="nirnay",
        description="NIRNAY — Agentic Incident Intelligence CLI",
    )
    sub = parser.add_subparsers(dest="command")

    run_p = sub.add_parser("run", help="Ingest an incident input and run the 8-agent pipeline")
    run_p.add_argument("bundle", nargs="?", help="Path to incident JSON/log file, or '-' for stdin")
    run_p.add_argument("--sample", help="Run a built-in practice bundle (e.g. BUNDLE-001)")
    run_p.add_argument("--signal", "--alert", dest="signal", help="Inline incident alert summary or title")
    run_p.add_argument("--log-file", type=Path, help="Path to raw log or stacktrace file")
    run_p.add_argument("--log", action="append", default=[], help="Inline log line (repeatable)")
    run_p.add_argument("--component", help="Affected service or pipeline component name")
    run_p.add_argument("--severity", default="HIGH", help="Incident severity (CRITICAL, HIGH, MEDIUM, LOW, SEV1..SEV4)")
    run_p.add_argument("--stdin", action="store_true", help="Read JSON bundle or plain logs from stdin")
    run_p.add_argument("-i", "--interactive", action="store_true", help="Prompt interactively for inputs & human gate decision")
    run_p.add_argument("--engine", choices=["gemini_agentic", "openai_agentic", "deterministic_framework", "deterministic", "mock", "live_llm"], help="Agent execution engine")
    run_p.add_argument("--model", help="Override LLM model id (e.g. gemini-2.5-flash, gpt-4o)")
    run_p.add_argument("--api-key", help="Provide LLM API key for this CLI run")
    run_p.add_argument("--out", type=Path, default=Path("deliverables/custom"), help="Directory to export approval package & trace")
    run_p.add_argument("--no-out", action="store_true", help="Do not write output files to disk")
    run_p.add_argument("--save", action="store_true", help="Persist incident state to .platform_data for Web Dashboard sync")
    run_p.add_argument("--decide", choices=["APPROVE", "REJECT", "REQUEST_MORE_INVESTIGATION"], help="Record human gate decision non-interactively")
    run_p.add_argument("--reviewer", default="oncall-engineer", help="Reviewer identity for human gate")
    run_p.add_argument("--notes", default="", help="Decision notes or re-investigation guidance")
    run_p.add_argument("--json", action="store_true", help="Print machine-readable JSON summary only")
    run_p.add_argument("-q", "--quiet", action="store_true", help="Suppress live agent event stream")

    int_p = sub.add_parser("interactive", help="Launch guided interactive CLI workflow")
    int_p.add_argument("--out", type=Path, default=Path("deliverables/custom"), help="Output directory")
    int_p.add_argument("--save", action="store_true", help="Persist result to .platform_data")

    sub.add_parser("samples", help="List built-in practice incident bundles")
    sub.add_parser("status", help="Inspect LLM engine, key status, playbooks, and guardrails")

    exp_p = sub.add_parser("export-deliverables", help="Generate packages, traces, and usage declaration for all practice bundles")
    exp_p.add_argument("--dir", type=Path, default=ROOT_DIR / "deliverables", help="Deliverables directory")
    return parser


def main(argv: list[str] | None = None) -> int:
    _ensure_utf8_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command is None:
        if sys.stdin.isatty():
            args.command = "interactive"
            args.out = Path("deliverables/custom")
            args.save = False
        else:
            parser.print_help()
            return 0

    if args.command == "samples":
        print("Built-in NIRNAY Sample Bundles:")
        for b in SAMPLE_BUNDLES:
            print(f"  {b['bundle_id']}  -  {b['title']}")
        return 0

    if args.command == "status":
        cfg = PlatformConfig()
        reg = PlaybookRegistry()
        print(
            json.dumps(
                {
                    "platform": "NIRNAY — Agentic Incident Intelligence",
                    "llm_status": get_llm_status(cfg),
                    "playbooks_loaded": len(reg.list_all()),
                    "read_only_enforced": cfg.enforce_read_only_tools,
                    "human_gate_enforced": cfg.require_human_approval_gate,
                },
                indent=2,
            )
        )
        return 0

    if args.command == "export-deliverables":
        summary = export_all_deliverables(args.dir)
        print(json.dumps(summary["totals"], indent=2))
        return 0

    if args.command == "interactive":
        bundle, source_id, cfg = _prompt_interactive_input()
        print("\nRunning 8-agent investigation pipeline...\n")
        inc = run_bundle(
            bundle,
            source_bundle_id=source_id,
            out_dir=args.out,
            config=cfg,
            stream_events=True,
            save_to_store=args.save,
        )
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
                bundle_arg=args.bundle,
                sample_id=args.sample,
                signal=args.signal,
                log_file=args.log_file,
                log_lines=args.log,
                component=args.component,
                severity=args.severity,
                stdin_text=stdin_data,
            )

        cfg = _build_config(engine=args.engine, model=args.model, api_key=args.api_key)
        out_target = None if args.no_out else args.out
        stream = not args.json and not args.quiet
        if stream:
            safe_hdr, _, _ = redact_sensitive_text(str(bundle.get("title") or ""), enabled=cfg.enable_secret_redaction)
            print(f"\nRunning NIRNAY agents on '{safe_hdr}'...\n")
        inc = run_bundle(
            bundle,
            source_bundle_id=source_id,
            out_dir=out_target,
            config=cfg,
            stream_events=stream,
            save_to_store=args.save,
        )

        if args.decide:
            inc = _apply_decision(
                inc,
                bundle,
                ApprovalDecisionType(args.decide),
                reviewer=args.reviewer,
                notes=args.notes,
                config=cfg,
                out_dir=out_target,
                save_to_store=args.save,
                stream_events=stream,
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
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
