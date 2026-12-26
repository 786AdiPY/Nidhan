from __future__ import annotations

import asyncio
import json
import os
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.bundles.samples import GROUND_TRUTH_CATALOG, SAMPLE_BUNDLES
from backend.evaluator import evaluate_against_ground_truth
from backend.guardrails import ReadOnlyViolationError, verify_read_only_operation
from backend.models import (
    ApprovalDecisionType,
    AuditEntry,
    PlatformConfig,
    PlaybookDefinition,
    utc_now_iso,
)
from backend.security import (
    enforce_payload_size,
    rate_limiter,
    require_admin_auth,
    require_api_auth,
    verify_webhook_signature,
)
from backend.report_format import build_incident_report
from backend.store import PlatformStore

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("NIRNAY_DATA_DIR") or (ROOT_DIR / ".platform_data")).expanduser()  # same default as the CLI
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

# Demo incidents are opt-in (tests set NIRNAY_SEED_DEMO=1); a normal install never shows dummy data.
store = PlatformStore(data_dir=DATA_DIR, seed_demo_incidents=os.getenv("NIRNAY_SEED_DEMO") == "1")

app = FastAPI(
    title="NIRNAY — Self-Healing Incident Intelligence Platform",
    version="1.0.0",
    description="Evidence-grounded, read-only agentic incident intelligence platform with mandatory human approval gates.",
)

_extra_cors_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(
        {
            "https://frontend-sigma-eight-44.vercel.app",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
            "http://localhost:3000",
            *_extra_cors_origins,
        }
    ),
    allow_origin_regex=r"^https://[a-zA-Z0-9-]+\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


class IngestRequest(BaseModel):
    bundle: dict[str, Any]
    source_bundle_id: Optional[str] = None
    run_async: bool = True


class FlexibleIngestRequest(BaseModel):
    payload: Any
    title: Optional[str] = None
    component: Optional[str] = None
    severity: str = ""
    run_async: bool = False


class DecisionRequest(BaseModel):
    decision: ApprovalDecisionType
    reviewer: str = "oncall-engineer@nirnay.ops"
    notes: str = ""


class EvalRunRequest(BaseModel):
    bundle_id: Optional[str] = None
    custom_bundle: Optional[dict[str, Any]] = None
    ground_truth: Optional[dict[str, Any]] = None


class ConnectorWriteProbeRequest(BaseModel):
    operation: str = "write_table"


@app.get("/api/health")
def health() -> dict[str, Any]:
    from backend.orchestrator.llm_client import get_llm_status

    return {
        "status": "ok",
        "platform": "NIRNAY Incident Intelligence",
        "read_only_enforced": store.config.enforce_read_only_tools,
        "human_gate_enforced": store.config.require_human_approval_gate,
        "incidents_count": (store.sync_from_disk(), len(store.incidents))[1],
        "connectors_connected": sum(1 for c in store.connectors.values() if c.status == "CONNECTED"),
        "memory_backend": store.memory.backend_name,
        "llm_status": get_llm_status(store.config),
    }


@app.get("/api/dashboard/summary", dependencies=[Depends(require_api_auth)])
def dashboard_summary() -> dict[str, Any]:
    store.sync_from_disk()
    incidents = list(store.incidents.values())
    sev_counts: dict[str, int] = {"SEV1": 0, "SEV2": 0, "SEV3": 0, "SEV4": 0}
    status_counts: dict[str, int] = {}
    class_counts: dict[str, int] = {}
    total_redactions = 0
    total_injections = 0
    total_tokens = 0
    latencies: list[float] = []
    coverages: list[float] = []

    for inc in incidents:
        sev_counts[inc.severity.value] = sev_counts.get(inc.severity.value, 0) + 1
        status_counts[inc.status.value] = status_counts.get(inc.status.value, 0) + 1
        class_counts[inc.failure_class_name] = class_counts.get(inc.failure_class_name, 0) + 1
        total_redactions += inc.guardrails.secrets_redacted_count
        total_injections += inc.guardrails.prompt_injections_detected
        if inc.metrics:
            total_tokens += inc.metrics.total_tokens
            latencies.append(inc.metrics.wall_clock_ms)
        if inc.rca:
            coverages.append(inc.rca.evidence_coverage)

    recent_events = []
    for inc in sorted(incidents, key=lambda x: x.updated_at, reverse=True)[:5]:
        for ev in inc.events[-4:]:
            recent_events.append(ev.model_dump())
    recent_events.sort(key=lambda e: e["timestamp"], reverse=True)

    return {
        "total_incidents": len(incidents),
        "pending_approval": status_counts.get("PENDING_APPROVAL", 0),
        "active_investigations": sum(
            status_counts.get(s, 0) for s in ["QUEUED", "DETECTING", "INVESTIGATING", "CHALLENGING", "VERIFYING", "DIAGNOSING", "RECOMMENDING"]
        ),
        "approved_count": status_counts.get("APPROVED", 0) + len(store.prior_incidents),
        "mean_evidence_coverage": round(sum(coverages) / max(1, len(coverages)), 2),
        "mean_latency_ms": round(sum(latencies) / max(1, len(latencies)), 1),
        "total_tokens": total_tokens,
        "secrets_redacted_total": total_redactions,
        "prompt_injections_quarantined": total_injections,
        "read_only_compliance_pct": 100.0,
        "severity_distribution": sev_counts,
        "status_distribution": status_counts,
        "failure_class_distribution": class_counts,
        "recent_activity": recent_events[:12],
        "playbooks_count": len(store.registry.list_all()),
        "connectors_connected": sum(1 for c in store.connectors.values() if c.status == "CONNECTED"),
    }


@app.get("/api/incidents", dependencies=[Depends(require_api_auth)])
def list_incidents() -> list[dict[str, Any]]:
    store.sync_from_disk()
    incs = sorted(store.incidents.values(), key=lambda x: x.created_at, reverse=True)
    return [inc.model_dump() for inc in incs]


@app.get("/api/incidents/{incident_id}", dependencies=[Depends(require_api_auth)])
def get_incident(incident_id: str) -> dict[str, Any]:
    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return inc.model_dump()


@app.post("/api/incidents/ingest", dependencies=[Depends(require_api_auth)])
async def ingest_incident(request: Request, req: IngestRequest) -> dict[str, Any]:
    rate_limiter.check(request, bucket="ingest")
    _require_llm_ready()
    raw = await request.body()
    enforce_payload_size(raw)
    try:
        inc = store.create_and_run_incident(
            bundle=req.bundle,
            source_bundle_id=req.source_bundle_id,
            run_async=req.run_async,
            step_delay_s=0.18 if req.run_async else 0.0,
        )
    except Exception as exc:
        from backend.errors import explain_failure

        status = 422 if type(exc).__name__ == "NotAnIncidentError" else 502 if type(exc).__name__ == "LLMUnavailableError" else 500
        raise HTTPException(status_code=status, detail=f"Investigation stopped: {explain_failure(exc)}") from exc
    return inc.model_dump()


def _ingestion_summary(res: Any) -> dict[str, Any]:
    """Honest, derived-only description of what a flexible ingest actually parsed."""
    source_types: dict[str, int] = {}
    components: dict[str, int] = {}
    files: set[str] = set()
    for rec in res.records:
        source_types[rec.source_type] = source_types.get(rec.source_type, 0) + 1
        if rec.component and rec.component != "unknown":
            components[rec.component] = components.get(rec.component, 0) + 1
        fname = (rec.source_locator or {}).get("file") or rec.source_name
        if fname:
            files.add(str(fname))
    return {
        "normalized_records_count": len(res.records),
        "deduplicated_count": res.deduplicated_count,
        "warnings": res.warnings,
        "unsupported_files": res.unsupported_files,
        "source_types": source_types,
        "components": dict(sorted(components.items(), key=lambda kv: -kv[1])[:12]),
        "parsed_file_count": len(files),
        "secrets_redacted_count": res.secrets_redacted_count,
        "prompt_injections_detected": res.prompt_injections_detected,
    }


@app.post("/api/incidents/ingest-flexible/preview", dependencies=[Depends(require_api_auth)])
async def preview_flexible_ingest(request: Request, req: FlexibleIngestRequest) -> dict[str, Any]:
    """Dry run: normalize + summarise a bundle without creating an incident or calling any agent."""
    from backend.ingestion import FlexibleIngestor

    rate_limiter.check(request, bucket="ingest")
    raw = await request.body()
    enforce_payload_size(raw)
    try:
        res = FlexibleIngestor().ingest(
            req.payload,
            title=req.title,
            component=req.component,
            severity=req.severity,
            enable_redaction=store.config.enable_secret_redaction,
        )
    except Exception as exc:
        from backend.errors import explain_failure

        raise HTTPException(status_code=422, detail=f"Could not read the input: {explain_failure(exc)}") from exc
    return _ingestion_summary(res)


def _require_llm_ready() -> None:
    from backend.orchestrator.llm_client import llm_preflight_error

    problem = llm_preflight_error(store.config)
    if problem:
        raise HTTPException(status_code=409, detail=problem)


@app.post("/api/incidents/ingest-flexible", dependencies=[Depends(require_api_auth)])
async def ingest_flexible_incident(request: Request, req: FlexibleIngestRequest) -> dict[str, Any]:
    from backend.ingestion import FlexibleIngestor

    rate_limiter.check(request, bucket="ingest")
    _require_llm_ready()
    raw = await request.body()
    enforce_payload_size(raw)
    from backend.errors import explain_failure

    try:
        ing_res = FlexibleIngestor().ingest(
            req.payload,
            title=req.title,
            component=req.component,
            severity=req.severity,
            enable_redaction=store.config.enable_secret_redaction,
        )
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not read the input: {explain_failure(exc)}") from exc
    from backend.ingestion.normalizer import no_incident_signal

    problem = no_incident_signal(ing_res.bundle)
    if problem:  # rejected before an incident record exists, so it never appears in Reports
        raise HTTPException(status_code=422, detail=problem)
    try:
        inc = store.create_and_run_incident(
            bundle=ing_res.bundle,
            run_async=req.run_async,
            step_delay_s=0.18 if req.run_async else 0.0,
        )
    except Exception as exc:  # synchronous runs: say why it stopped instead of a bare 500
        status = 422 if type(exc).__name__ == "NotAnIncidentError" else 502 if type(exc).__name__ == "LLMUnavailableError" else 500
        raise HTTPException(status_code=status, detail=f"Investigation stopped: {explain_failure(exc)}") from exc
    return {
        "incident": inc.model_dump(),
        "ingestion_summary": _ingestion_summary(ing_res),
    }


@app.get("/api/incidents/{incident_id}/evidence/search", dependencies=[Depends(require_api_auth)])
def search_incident_evidence(
    incident_id: str,
    q: str = "",
    component: str = "",
    source_type: str = "",
    limit: int = 10,
) -> list[dict[str, Any]]:
    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    deps = list((inc.raw_bundle_sanitized.get("metadata") or {}).get("dependencies") or [])
    store.discovery.index_incident(incident_id, inc.evidence_ledger, deps)
    flt: dict[str, Any] = {}
    if component:
        flt["component"] = component
    if source_type:
        flt["source_type"] = source_type
    hits = store.discovery.search(incident_id, query=q, filters=flt, limit=max(1, min(limit, 50)))
    return [
        {k: v for k, v in h.items() if k != "evidence"}
        for h in hits
    ]


@app.post("/api/incidents/{incident_id}/resume", dependencies=[Depends(require_api_auth)])
def resume_incident_endpoint(incident_id: str) -> dict[str, Any]:
    try:
        inc = store.resume_incident(incident_id)
        return inc.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/incidents/{incident_id}/replay", dependencies=[Depends(require_api_auth)])
def replay_incident(incident_id: str, run_async: bool = True) -> dict[str, Any]:
    try:
        inc = store.replay_incident(incident_id, run_async=run_async, step_delay_s=0.15 if run_async else 0.0)
        return inc.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/incidents/{incident_id}/stream")
async def stream_incident_events(incident_id: str) -> StreamingResponse:
    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    loop = asyncio.get_running_loop()
    queue = store.subscribe(incident_id, loop)

    async def event_generator():
        try:
            # Send snapshot of already emitted events first
            for existing in list(inc.events):
                yield f"data: {json.dumps(existing.model_dump())}\n\n"
            # Stream subsequent live events until terminal/gate status or timeout
            while True:
                try:
                    ev = await asyncio.wait_for(queue.get(), timeout=1.0)
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                    if inc.status.value in {"PENDING_APPROVAL", "APPROVED", "REJECTED", "FAILED", "FALSE_ALARM"} and queue.empty():
                        # Send final status marker and close cleanly after brief pause
                        yield f"event: complete\ndata: {json.dumps({'status': inc.status.value})}\n\n"
                        break
        finally:
            store.unsubscribe(incident_id, queue)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/api/incidents/{incident_id}/decision", dependencies=[Depends(require_api_auth)])
def decide_incident(incident_id: str, req: DecisionRequest) -> dict[str, Any]:
    try:
        inc = store.record_human_decision(
            incident_id=incident_id,
            decision=req.decision,
            reviewer=req.reviewer,
            notes=req.notes,
        )
        return inc.model_dump()
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/incidents/{incident_id}/report.pdf")
def incident_report_pdf(incident_id: str):
    from fastapi.responses import Response

    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    if inc.rca is None:
        raise HTTPException(status_code=409, detail="The investigation has not produced a report yet")
    from backend.report_pdf import render_report_pdf

    return Response(
        render_report_pdf(inc),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{incident_id}-incident-report.pdf"'},
    )


@app.get("/api/incident-stamps")
def incident_stamps() -> dict[str, str]:
    """Tiny change-detector for pollers: incident_id -> 'status|updated_at' (no incident bodies)."""
    store.sync_from_disk()
    return {iid: f"{inc.status.value}|{inc.updated_at}" for iid, inc in store.incidents.items()}


@app.get("/api/incidents/{incident_id}/report")
def incident_report(incident_id: str):
    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return build_incident_report(inc)


@app.get("/api/incidents/{incident_id}/approval-package")
def export_approval_package(
    incident_id: str,
    format: str = Query("json", pattern="^(json|markdown)$"),
):
    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc or not inc.approval_package:
        raise HTTPException(status_code=404, detail="Approval package not yet available")

    pkg = inc.approval_package
    if format == "json":
        return JSONResponse(
            content=pkg.model_dump(),
            headers={"Content-Disposition": f'attachment; filename="{incident_id}-approval-package.json"'},
        )

    s = pkg.one_screen_summary
    md_lines = [
        f"# Approval Package — {inc.incident_id}: {inc.title}",
        "",
        f"**Gate Status:** `{pkg.human_gate_status}` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`",
        f"**Severity:** `{s.get('severity')}` | **Failure Class:** {s.get('failure_class')} | **Confidence:** `{int(float(s.get('confidence', 0)) * 100)}%` (`{s.get('uncertainty_level')}`)",
        "",
        "## One-Screen Executive Summary",
        f"- **What Broke (Symptom):** {s.get('what_broke')}",
        f"- **First Affected Component:** `{s.get('first_affected_component')}`",
        f"- **Why It Broke (Root Cause):** {s.get('why_it_broke')}",
        f"- **Proposed Change (NOT APPLIED):** {s.get('what_to_change')}",
        "",
        "## Guardrail Compliance",
        f"- Read-Only Enforced: `{pkg.guardrails.read_only_enforced}` (Blocked writes: {pkg.guardrails.write_attempts_blocked})",
        f"- Secrets/PII Redacted: `{pkg.guardrails.secrets_redacted_count}` ({', '.join(pkg.guardrails.secret_types_masked) or 'none'})",
        f"- Prompt Injections Quarantined: `{pkg.guardrails.prompt_injections_detected}`",
        f"- Ungrounded Claims: `{pkg.guardrails.ungrounded_claims_count}`",
        "",
        "## Proposed Patch / Diff (NOT APPLIED)",
        "```diff",
        pkg.remediation.proposed_diff,
        "```",
        "",
    ]
    res = pkg.resolution
    if res:
        def bullets(items: list[str]) -> list[str]:
            return [f"- {x}" for x in items] or ["- none recorded"]

        rec = res.recommendation
        md_lines += [
            "## Agent Recommendation (NOT APPLIED)",
            f"**{rec.action.replace('_', ' ').title()}** at {rec.confidence_pct}% confidence in this change. Independent review: {res.review.verdict.replace('_', ' ').lower()}.",
            rec.summary,
            *(["", "Conditions before anyone applies this:", *[f"{i}. {c}" for i, c in enumerate(rec.conditions, 1)]] if rec.conditions else []),
            "",
            "## Impact Assessment",
            res.impact_summary or "",
            *[f"- `{c.component}` ({c.relationship}): {c.effect}" for c in res.impacted_components],
            "",
            "## Risk Assessment",
            *[f"- **{r.risk}** (likelihood {r.likelihood}, severity {r.severity}). Mitigation: {r.mitigation}" for r in res.risks],
            "",
            "## Validation Strategy",
            "Pre-checks:", *bullets(res.validation.pre_checks),
            "Staging tests:", *bullets(res.validation.staging_tests),
            "Expected results:", *bullets(res.validation.expected_results),
            "Success criteria:", *bullets(res.validation.success_criteria),
            "",
            "## Rollback Strategy",
            "Steps:", *bullets(res.rollback.steps),
            "Prerequisites:", *bullets(res.rollback.prerequisites),
            "Roll back if:", *bullets(res.rollback.trigger_conditions),
            "",
            "## Independent Review",
            res.review.reasoning or "",
            *[f"- Objection ({o.severity}): {o.concern}" for o in res.review.objections],
            "",
        ]
    md_lines += ["## Evidence Citations"]
    for ev in pkg.evidence_citations:
        flag = " [PROMPT INJECTION QUARANTINED]" if ev.prompt_injection_detected else ""
        md_lines.append(f"- **{ev.evidence_id}** (`{ev.source_type}` / `{ev.source_ref}` @ {ev.timestamp}){flag}: {ev.content}")
    return PlainTextResponse(
        content="\n".join(md_lines),
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="{incident_id}-approval-package.md"'},
    )


@app.get("/api/incidents/{incident_id}/reasoning-trace")
def export_reasoning_trace(incident_id: str) -> JSONResponse:
    store.sync_from_disk()
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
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
    return JSONResponse(
        content=trace,
        headers={"Content-Disposition": f'attachment; filename="{incident_id}-reasoning-trace.json"'},
    )


@app.get("/api/history")
def search_history(q: str = "", failure_class: str = "") -> list[dict[str, Any]]:
    results = []
    q_low = q.lower().strip()
    fc_low = failure_class.lower().strip()
    for item in store.prior_incidents:
        hay = f"{item.get('incident_id', '')} {item.get('title', '')} {item.get('root_cause_summary', '')} {item.get('first_affected_component', '')}".lower()
        if q_low and q_low not in hay:
            continue
        if fc_low and fc_low != str(item.get("failure_class_id", "")).lower():
            continue
        results.append(item)
    return results


@app.get("/api/connectors")
def list_connectors() -> list[dict[str, Any]]:
    return [c.model_dump() for c in store.connectors.values()]


@app.post("/api/connectors/{connector_id}/test")
def test_connector(connector_id: str, probe: ConnectorWriteProbeRequest | None = None) -> dict[str, Any]:
    conn = store.connectors.get(connector_id)
    if not conn:
        raise HTTPException(status_code=404, detail="Connector not found")

    conn.last_tested_at = utc_now_iso()
    write_blocked_msg = ""
    if probe and probe.operation:
        try:
            verify_read_only_operation(probe.operation, "READ_ONLY")
        except ReadOnlyViolationError as exc:
            write_blocked_msg = str(exc)
            store._append_audit(
                AuditEntry(
                    audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
                    timestamp=conn.last_tested_at,
                    incident_id="PLATFORM",
                    actor="ConnectorGuard",
                    category="GUARDRAIL_BLOCK",
                    action=f"Blocked write probe '{probe.operation}' on {conn.name}",
                    status="BLOCKED_WRITE",
                    details={"connector_id": connector_id},
                )
            )

    from backend.connectors_cloud import probe_connector_status

    probe_connector_status(conn, test_live_network=True)
    if write_blocked_msg:
        conn.last_probe_result = f"{conn.last_probe_result} Write safety test verified: {write_blocked_msg}"
    store.persistence.save_connector(conn)
    store._append_audit(
        AuditEntry(
            audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
            timestamp=conn.last_tested_at,
            incident_id="PLATFORM",
            actor="ConnectorProbe",
            category="CONNECTOR_TEST",
            action=f"Tested read-only connector '{conn.name}' ({conn.status})",
            status="OK",
        )
    )
    return conn.model_dump()


@app.get("/api/audit", dependencies=[Depends(require_api_auth)])
def list_audit(
    q: str = "",
    category: str = "",
    incident_id: str = "",
    limit: int = 200,
) -> list[dict[str, Any]]:
    q_low = q.lower().strip()
    out = []
    for entry in store.audit_log:
        if category and entry.category != category:
            continue
        if incident_id and entry.incident_id != incident_id:
            continue
        if q_low:
            hay = f"{entry.incident_id} {entry.actor} {entry.category} {entry.action} {entry.status}".lower()
            if q_low not in hay:
                continue
        out.append(entry.model_dump())
        if len(out) >= limit:
            break
    return out


@app.get("/api/config")
def get_config() -> dict[str, Any]:
    return store.config.model_dump()


@app.put("/api/config", dependencies=[Depends(require_admin_auth)])
def update_config(new_cfg: PlatformConfig) -> dict[str, Any]:
    # Enforce hard invariants even if caller tries to toggle them
    new_cfg.require_human_approval_gate = True
    store.config = new_cfg
    store.persistence.save_config(new_cfg)
    store._append_audit(
        AuditEntry(
            audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id="PLATFORM",
            actor="AdminConfigure",
            category="CONFIG_CHANGE",
            action=f"Updated platform configuration (engine={new_cfg.engine_mode}, max_loops={new_cfg.max_investigation_loops}, threshold={new_cfg.confidence_escalation_threshold})",
            status="OK",
        )
    )
    return store.config.model_dump()


@app.get("/api/config/llm-status")
def get_llm_engine_status() -> dict[str, Any]:
    from backend.orchestrator.llm_client import get_llm_status

    return get_llm_status(store.config)


class ApiKeyConfigRequest(BaseModel):
    provider: str = "gemini"
    api_key: str
    switch_to_llm_mode: bool = True


@app.post("/api/config/api-key", dependencies=[Depends(require_admin_auth)])
def set_llm_api_key(req: ApiKeyConfigRequest) -> dict[str, Any]:
    from backend.orchestrator.llm_client import get_llm_status, save_local_api_key

    try:
        res = save_local_api_key(req.provider, req.api_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if req.switch_to_llm_mode:
        store.config.engine_mode = "openai_agentic" if "openai" in req.provider.lower() else "gemini_agentic"
        store.persistence.save_config(store.config)
    store._append_audit(
        AuditEntry(
            audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id="PLATFORM",
            actor="AdminConfigure",
            category="CONFIG_CHANGE",
            action=f"Configured {res['env_var']} locally (value masked; mode={store.config.engine_mode})",
            status="OK",
        )
    )
    return get_llm_status(store.config)


@app.get("/api/playbooks")
def list_playbooks() -> list[dict[str, Any]]:
    return [pb.model_dump() for pb in store.registry.list_all()]


@app.post("/api/playbooks", dependencies=[Depends(require_admin_auth)])
def upsert_playbook(pb: PlaybookDefinition) -> dict[str, Any]:
    saved = store.registry.upsert(pb)
    store._append_audit(
        AuditEntry(
            audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id="PLATFORM",
            actor="PlaybookRegistry",
            category="CONFIG_CHANGE",
            action=f"Registered/updated failure-class playbook '{saved.class_id}' ({saved.name}) without altering agent code.",
            status="OK",
        )
    )
    return saved.model_dump()


@app.delete("/api/playbooks/{class_id}", dependencies=[Depends(require_admin_auth)])
def delete_custom_playbook(class_id: str) -> dict[str, Any]:
    removed = store.registry.delete_custom(class_id)
    if not removed:
        raise HTTPException(status_code=400, detail="Cannot delete built-in playbook or playbook not found")
    return {"deleted": class_id}


@app.get("/api/testing/bundles")
def list_sample_bundles() -> list[dict[str, Any]]:
    # Return bundles cleanly without exposing raw ground-truth secrets
    return [
        {
            "bundle_id": b["bundle_id"],
            "title": b["title"],
            "description": b["description"],
            "difficulty": b.get("difficulty", "Standard"),
            "highlights": b.get("highlights", []),
            "bundle": b,
        }
        for b in SAMPLE_BUNDLES
    ]


@app.post("/api/testing/run", dependencies=[Depends(require_api_auth)])
async def run_evaluation(request: Request, req: EvalRunRequest) -> dict[str, Any]:
    rate_limiter.check(request, bucket="eval")
    raw = await request.body()
    enforce_payload_size(raw)
    if req.bundle_id:
        bundle = next((b for b in SAMPLE_BUNDLES if b["bundle_id"] == req.bundle_id), None)
        if not bundle:
            raise HTTPException(status_code=404, detail=f"Sample bundle {req.bundle_id} not found")
        gt = req.ground_truth or GROUND_TRUTH_CATALOG.get(req.bundle_id)
        bundle_id = req.bundle_id
    elif req.custom_bundle is not None:
        bundle = req.custom_bundle
        bundle_id = str(bundle.get("bundle_id") or f"CUSTOM-{uuid.uuid4().hex[:6].upper()}")
        gt = req.ground_truth
    else:
        raise HTTPException(status_code=400, detail="Provide bundle_id or custom_bundle")

    inc = store.create_and_run_incident(
        bundle=bundle,
        source_bundle_id=bundle_id,
        run_async=False,
        step_delay_s=0.0,
    )
    eval_result = None
    if gt:
        eval_result = evaluate_against_ground_truth(inc, bundle_id, inc.title, gt)
        store.evaluations.insert(0, eval_result)
        store.persistence.save_evaluation(eval_result)

    return {
        "incident": inc.model_dump(),
        "evaluation": eval_result.model_dump() if eval_result else None,
    }


@app.get("/api/testing/evaluations", dependencies=[Depends(require_api_auth)])
def list_evaluations() -> list[dict[str, Any]]:
    return [e.model_dump() for e in store.evaluations]


@app.get("/api/testing/heldout", dependencies=[Depends(require_api_auth)])
def run_heldout_evaluation_suite(request: Request) -> dict[str, Any]:
    from backend.evaluation import run_heldout_benchmark

    rate_limiter.check(request, bucket="eval")
    return run_heldout_benchmark(store.config)


@app.get("/api/memory/health", dependencies=[Depends(require_api_auth)])
def get_memory_health() -> dict[str, Any]:
    return store.memory.health_check()


# ----------------------------------------------------------------------
# Persistent Artifacts & Investigation Memory
# ----------------------------------------------------------------------


@app.get("/api/artifacts")
def list_artifacts(
    scope_id: str | None = None,
    category: str | None = None,
) -> list[dict[str, Any]]:
    return [a.model_dump() for a in store.persistence.list_artifacts(scope_id=scope_id, category=category)]


@app.get("/api/artifacts/{artifact_id}/versions")
def get_artifact_versions(artifact_id: str) -> list[dict[str, Any]]:
    return [v.model_dump() for v in store.persistence.get_artifact_versions(artifact_id)]


@app.get("/api/memory/index")
def get_memory_index() -> dict[str, Any]:
    idx = store.persistence.get_incident_index()
    if not idx:
        return {"scope_id": "PLATFORM", "category": "incident_index", "entries": [], "content_markdown": "", "count": 0}
    data = idx.model_dump()
    data["entries"] = (idx.content_json or {}).get("entries", [])
    data["count"] = (idx.content_json or {}).get("count", len(data["entries"]))
    return data


@app.get("/api/memory/search")
def search_memory(q: str = "", limit: int = 5) -> list[dict[str, Any]]:
    return store.persistence.search_investigation_memory(query=q, limit=max(1, min(limit, 25)))


@app.get("/api/incidents/{incident_id}/memory")
def get_incident_memory(incident_id: str) -> dict[str, Any]:
    mem = store.persistence.get_investigation_memory(incident_id)
    if not mem:
        store.sync_from_disk()
        inc = store.incidents.get(incident_id)
        if not inc:
            raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")
        mem = store.persistence.save_investigation_memory(inc)
    return mem.model_dump()


# ----------------------------------------------------------------------
# Automated Actions (Reports, Remediation Tickets, Team Notifications)
# ----------------------------------------------------------------------


@app.post("/api/incidents/{incident_id}/actions/report", dependencies=[Depends(require_api_auth)])
def generate_incident_report_endpoint(
    incident_id: str,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    try:
        instructions = str((body or {}).get("custom_instructions") or "").strip() or None
        artifact = store.generate_report_action(incident_id, custom_instructions=instructions)
        return artifact.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/incidents/{incident_id}/actions/ticket", dependencies=[Depends(require_admin_auth)])
def create_remediation_ticket_endpoint(
    incident_id: str,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload = body or {}
    system = str(payload.get("system") or "jira").lower()
    if system not in {"jira", "servicenow", "linear", "github_issue"}:
        raise HTTPException(status_code=400, detail=f"Unsupported ticketing system: {system}")
    project_key = str(payload.get("project_key") or "OPS")
    try:
        ticket = store.create_ticket_action(incident_id, system=system, project_key=project_key)
        return ticket.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/incidents/{incident_id}/actions/notify", dependencies=[Depends(require_admin_auth)])
def notify_teams_endpoint(
    incident_id: str,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload = body or {}
    platform = str(payload.get("platform") or "slack").lower()
    if platform not in {"slack", "teams", "pagerduty", "webhook"}:
        raise HTTPException(status_code=400, detail=f"Unsupported notification platform: {platform}")
    channel = str(payload.get("channel") or "#incident-response")
    note = str(payload.get("custom_note") or "").strip() or None
    try:
        notif = store.notify_teams_action(incident_id, platform=platform, channel=channel, custom_note=note)
        return notif.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/actions/tickets")
def list_remediation_tickets(incident_id: str | None = None) -> list[dict[str, Any]]:
    return [t.model_dump() for t in store.persistence.list_tickets(incident_id=incident_id)]


@app.get("/api/actions/notifications")
def list_team_notifications(incident_id: str | None = None) -> list[dict[str, Any]]:
    return [n.model_dump() for n in store.persistence.list_notifications(incident_id=incident_id)]


# ----------------------------------------------------------------------
# Multi-Cloud Webhook Alert Ingestion (CloudWatch, Azure Monitor, GCP)
# ----------------------------------------------------------------------


@app.post("/api/alerts/ingest/{source}")
async def ingest_cloud_alert_webhook(source: str, request: Request, payload: dict[str, Any]) -> dict[str, Any]:
    rate_limiter.check(request, bucket="webhook")
    raw = await request.body()
    enforce_payload_size(raw)
    verify_webhook_signature(request, raw)
    try:
        return store.ingest_cloud_alert(source, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/alerts/events")
def list_ingested_cloud_alerts(limit: int = 100) -> list[dict[str, Any]]:
    return [e.model_dump() for e in store.persistence.list_webhook_events(limit=max(1, min(limit, 500)))]


# ----------------------------------------------------------------------
# Kubernetes Telemetry & Configuration Analysis (Read-Only)
# ----------------------------------------------------------------------


@app.get("/api/kubernetes/analysis")
def get_kubernetes_analysis(incident_id: str | None = None) -> dict[str, Any]:
    try:
        analysis = store.analyze_kubernetes_target(incident_id=incident_id)
        return analysis.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/kubernetes/analyze")
def analyze_kubernetes_payload(payload: dict[str, Any]) -> dict[str, Any]:
    try:
        inc_id = payload.get("incident_id")
        analysis = store.analyze_kubernetes_target(
            incident_id=str(inc_id) if inc_id else None,
            k8s_payload=None if inc_id else payload,
        )
        return analysis.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/incidents/{incident_id}/kubernetes")
def get_incident_kubernetes(incident_id: str) -> dict[str, Any]:
    try:
        return store.analyze_kubernetes_target(incident_id=incident_id).model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# ----------------------------------------------------------------------
# Extensibility Hooks (Tool Permissions, Approval Gates, Policies)
# ----------------------------------------------------------------------


@app.get("/api/hooks")
def list_hook_rules() -> list[dict[str, Any]]:
    return [r.model_dump() for r in store.hook_engine.list_rules()]


@app.post("/api/hooks", dependencies=[Depends(require_admin_auth)])
def upsert_hook_rule(payload: dict[str, Any]) -> dict[str, Any]:
    from backend.models import HookRule

    rule = HookRule(**payload)
    saved = store.hook_engine.upsert_rule(rule)
    return saved.model_dump()


@app.put("/api/hooks/{rule_id}", dependencies=[Depends(require_admin_auth)])
def update_hook_rule(rule_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    from backend.models import HookRule

    existing = {r.rule_id: r for r in store.hook_engine.list_rules()}.get(rule_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Hook rule {rule_id} not found")
    merged = existing.model_dump()
    merged.update(payload)
    merged["rule_id"] = rule_id
    rule = HookRule(**merged)
    saved = store.hook_engine.upsert_rule(rule)
    return saved.model_dump()


@app.delete("/api/hooks/{rule_id}", dependencies=[Depends(require_admin_auth)])
def delete_hook_rule(rule_id: str) -> dict[str, Any]:
    deleted = store.hook_engine.delete_rule(rule_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Hook rule {rule_id} not found")
    return {"deleted": True, "rule_id": rule_id}


@app.get("/api/hooks/executions")
def list_hook_executions(incident_id: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    return [e.model_dump() for e in store.hook_engine.list_executions(incident_id=incident_id, limit=limit)]


# Serve built frontend SPA when available
if FRONTEND_DIST.exists():
    _dist_root = FRONTEND_DIST.resolve()
    assets_dir = _dist_root / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        if full_path:
            target = (_dist_root / full_path).resolve()
            if target.is_relative_to(_dist_root) and target.exists() and target.is_file():
                headers = {"Cache-Control": "no-cache"} if target.name == "index.html" else None
                return FileResponse(target, headers=headers)
        return FileResponse(_dist_root / "index.html", headers={"Cache-Control": "no-cache"})
else:
    @app.get("/")
    @app.head("/")
    def root_status() -> dict[str, Any]:
        return {
            "service": "NIRNAY API",
            "status": "ok",
            "health": "/api/health",
            "frontend_url": "https://frontend-sigma-eight-44.vercel.app",
        }
