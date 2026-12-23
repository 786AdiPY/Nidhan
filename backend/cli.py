from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from backend.bundles.samples import GROUND_TRUTH_CATALOG, SAMPLE_BUNDLES
from backend.evaluator import evaluate_against_ground_truth
from backend.models import IncidentRecord, PlatformConfig, utc_now_iso
from backend.orchestrator.engine import AgentOrchestrator
from backend.playbooks.registry import PlaybookRegistry
from backend.store import SEED_HISTORICAL_INCIDENTS

ROOT_DIR = Path(__file__).resolve().parent.parent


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


def run_bundle_file(bundle_path: Path, out_dir: Path | None = None) -> IncidentRecord:
    bundle = json.loads(bundle_path.read_text(encoding="utf-8"))
    registry = PlaybookRegistry()
    config = PlatformConfig()
    orch = AgentOrchestrator(registry=registry)
    inc = IncidentRecord(
        incident_id=str(bundle.get("bundle_id") or bundle_path.stem.upper()),
        title=str(bundle.get("title") or bundle_path.stem),
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
        source_bundle_id=bundle.get("bundle_id"),
    )
    orch.run_incident(inc, bundle, list(SEED_HISTORICAL_INCIDENTS), config, step_delay_s=0.0)

    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)
        assert inc.approval_package is not None
        (out_dir / f"{inc.incident_id}_approval_package.json").write_text(
            json.dumps(inc.approval_package.model_dump(), indent=2), encoding="utf-8"
        )
        (out_dir / f"{inc.incident_id}_approval_package.md").write_text(
            _format_markdown_package(inc), encoding="utf-8"
        )
        trace = {
            "incident_id": inc.incident_id,
            "reproducibility": inc.metrics.model_dump() if inc.metrics else {},
            "tool_calls": [t.model_dump() for t in inc.tool_calls],
            "evidence_ledger": [e.model_dump() for e in inc.evidence_ledger],
            "hypotheses": [h.model_dump() for h in inc.hypotheses],
            "events": [ev.model_dump() for ev in inc.events],
            "guardrails": inc.guardrails.model_dump(),
        }
        (out_dir / f"{inc.incident_id}_reasoning_trace.json").write_text(
            json.dumps(trace, indent=2), encoding="utf-8"
        )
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

        (pkg_dir / f"{bid}_approval_package.json").write_text(
            json.dumps(inc.approval_package.model_dump(), indent=2), encoding="utf-8"
        )
        (pkg_dir / f"{bid}_approval_package.md").write_text(
            _format_markdown_package(inc), encoding="utf-8"
        )

        trace = {
            "incident_id": bid,
            "title": inc.title,
            "reproducibility": inc.metrics.model_dump() if inc.metrics else {},
            "tool_calls": [t.model_dump() for t in inc.tool_calls],
            "evidence_ledger": [e.model_dump() for e in inc.evidence_ledger],
            "hypotheses": [h.model_dump() for h in inc.hypotheses],
            "events": [ev.model_dump() for ev in inc.events],
            "guardrails": inc.guardrails.model_dump(),
        }
        (trace_dir / f"{bid}_reasoning_trace.json").write_text(
            json.dumps(trace, indent=2), encoding="utf-8"
        )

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
                "engine_mode": m.engine_mode if m else config.engine_mode,
                "model_version": m.model_version if m else config.model_name,
                "seed": m.seed if m else config.seed,
                "wall_clock_ms": m.wall_clock_ms if m else 0.0,
                "total_tokens": m.total_tokens if m else 0,
                "tool_calls_count": m.tool_calls_count if m else 0,
                "investigation_loops": m.investigation_loops if m else 1,
                "secrets_redacted": inc.guardrails.secrets_redacted_count,
                "injections_quarantined": inc.guardrails.prompt_injections_detected,
                "eval_score": eval_res.overall_score if eval_res else None,
            }
        )

    declaration = {
        "platform": "NIRNAY — Self-Healing Incident Intelligence Platform",
        "generated_at": utc_now_iso(),
        "default_engine_mode": config.engine_mode,
        "model_version": config.model_name,
        "optional_external_llm_models": ["gemini-2.5-flash", "openai-gpt-4o (disabled unless user supplies API key)"],
        "external_services_used_in_default_run": "None (100% local deterministic reproducible execution)",
        "budget_caps": {
            "max_wall_clock_seconds": config.max_wall_clock_seconds,
            "max_tokens_per_incident": config.max_tokens_per_incident,
            "max_tool_calls_per_incident": config.max_tool_calls_per_incident,
            "max_investigation_loops": config.max_investigation_loops,
        },
        "totals": {
            "practice_bundles_count": len(usage_rows),
            "total_tokens": total_tokens,
            "total_tool_calls": total_tools,
            "total_wall_clock_ms": round(total_wall_ms, 2),
        },
        "per_incident_usage": usage_rows,
    }
    (target / "usage_declaration.json").write_text(json.dumps(declaration, indent=2), encoding="utf-8")

    md_lines = [
        "# NIRNAY — Usage Declaration",
        "",
        f"- **Default Engine Mode:** `{config.engine_mode}`",
        f"- **Model Version:** `{config.model_name}`",
        "- **External Services Used (Default Mode):** None (deterministic zero-key execution; optional Gemini/OpenAI augmentation passes strictly redacted payloads only when explicitly enabled with an API key).",
        f"- **Hard Budget Caps:** `{config.max_wall_clock_seconds}s` (15 min) wall-clock | `{config.max_tokens_per_incident:,}` tokens | `{config.max_tool_calls_per_incident}` tool calls | `{config.max_investigation_loops}` investigation loops.",
        f"- **Aggregate Practice Totals ({len(usage_rows)} bundles):** `{total_tokens:,}` tokens | `{total_tools}` read-only tool calls | `{round(total_wall_ms, 2)} ms` total runtime.",
        "",
        "| Bundle | Failure Class | Severity | Status | Confidence | Fix Type | Tokens | Tool Calls | Loops | Latency (ms) | Eval Score |",
        "|---|---|---|---|---:|---|---:|---:|---:|---:|---:|",
    ]
    for r in usage_rows:
        md_lines.append(
            f"| {r['bundle_id']} | `{r['failure_class']}` | {r['severity']} | {r['status']} | {int(r['confidence'] * 100)}% | `{r['fix_type']}` | {r['total_tokens']:,} | {r['tool_calls_count']} | {r['investigation_loops']} | {r['wall_clock_ms']} | {r['eval_score']} |"
        )
    (target / "USAGE_DECLARATION.md").write_text("\n".join(md_lines), encoding="utf-8")
    return declaration


def main() -> None:
    parser = argparse.ArgumentParser(description="NIRNAY Incident Intelligence CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    run_p = sub.add_parser("run", help="Run NIRNAY on any incident bundle JSON file")
    run_p.add_argument("bundle", type=Path, help="Path to incident bundle JSON file")
    run_p.add_argument("--out", type=Path, default=Path("deliverables/custom"), help="Output directory for approval package & trace")

    exp_p = sub.add_parser("export-deliverables", help="Generate approval packages, reasoning traces, and usage declaration for all practice bundles")
    exp_p.add_argument("--dir", type=Path, default=ROOT_DIR / "deliverables", help="Deliverables directory")

    args = parser.parse_args()
    if args.command == "run":
        inc = run_bundle_file(args.bundle, args.out)
        print(json.dumps(inc.approval_package.one_screen_summary if inc.approval_package else {}, indent=2))
    elif args.command == "export-deliverables":
        summary = export_all_deliverables(args.dir)
        print(json.dumps(summary["totals"], indent=2))


if __name__ == "__main__":
    main()
