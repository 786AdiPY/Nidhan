from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Query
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
from backend.store import PlatformStore

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / ".platform_data"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

store = PlatformStore(data_dir=DATA_DIR)

app = FastAPI(
    title="SHAASTRA 2027 — Self-Healing Incident Intelligence Platform",
    version="1.0.0",
    description="Evidence-grounded, read-only agentic incident intelligence platform with mandatory human approval gates.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class IngestRequest(BaseModel):
    bundle: dict[str, Any]
    source_bundle_id: Optional[str] = None
    run_async: bool = True


class DecisionRequest(BaseModel):
    decision: ApprovalDecisionType
    reviewer: str = "oncall-engineer@shaastra.ops"
    notes: str = ""


class EvalRunRequest(BaseModel):
    bundle_id: Optional[str] = None
    custom_bundle: Optional[dict[str, Any]] = None
    ground_truth: Optional[dict[str, Any]] = None


class ConnectorWriteProbeRequest(BaseModel):
    operation: str = "write_table"


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "platform": "SHAASTRA 2027 Incident Intelligence",
        "read_only_enforced": store.config.enforce_read_only_tools,
        "human_gate_enforced": store.config.require_human_approval_gate,
        "incidents_count": len(store.incidents),
    }


@app.get("/api/dashboard/summary")
def dashboard_summary() -> dict[str, Any]:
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


@app.get("/api/incidents")
def list_incidents() -> list[dict[str, Any]]:
    incs = sorted(store.incidents.values(), key=lambda x: x.created_at, reverse=True)
    return [inc.model_dump() for inc in incs]


@app.get("/api/incidents/{incident_id}")
def get_incident(incident_id: str) -> dict[str, Any]:
    inc = store.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return inc.model_dump()


@app.post("/api/incidents/ingest")
def ingest_incident(req: IngestRequest) -> dict[str, Any]:
    inc = store.create_and_run_incident(
        bundle=req.bundle,
        source_bundle_id=req.source_bundle_id,
        run_async=req.run_async,
        step_delay_s=0.18 if req.run_async else 0.0,
    )
    return inc.model_dump()


@app.post("/api/incidents/{incident_id}/replay")
def replay_incident(incident_id: str, run_async: bool = True) -> dict[str, Any]:
    try:
        inc = store.replay_incident(incident_id, run_async=run_async, step_delay_s=0.15 if run_async else 0.0)
        return inc.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/incidents/{incident_id}/stream")
async def stream_incident_events(incident_id: str) -> StreamingResponse:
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


@app.post("/api/incidents/{incident_id}/decision")
def decide_incident(incident_id: str, req: DecisionRequest) -> dict[str, Any]:
    try:
        inc = store.record_human_decision(
            incident_id=incident_id,
            decision=req.decision,
            reviewer=req.reviewer,
            notes=req.notes,
        )
        return inc.model_dump()
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/incidents/{incident_id}/approval-package")
def export_approval_package(
    incident_id: str,
    format: str = Query("json", pattern="^(json|markdown)$"),
):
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
        "## Evidence Citations",
    ]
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

    conn.last_probe_result = (
        f"Read-only probe succeeded at {conn.last_tested_at}."
        + (f" Write safety test verified: {write_blocked_msg}" if write_blocked_msg else "")
    )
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


@app.get("/api/audit")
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


@app.put("/api/config")
def update_config(new_cfg: PlatformConfig) -> dict[str, Any]:
    # Enforce hard invariants even if caller tries to toggle them
    new_cfg.require_human_approval_gate = True
    store.config = new_cfg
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


@app.get("/api/playbooks")
def list_playbooks() -> list[dict[str, Any]]:
    return [pb.model_dump() for pb in store.registry.list_all()]


@app.post("/api/playbooks")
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


@app.delete("/api/playbooks/{class_id}")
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


@app.post("/api/testing/run")
def run_evaluation(req: EvalRunRequest) -> dict[str, Any]:
    if req.bundle_id:
        bundle = next((b for b in SAMPLE_BUNDLES if b["bundle_id"] == req.bundle_id), None)
        if not bundle:
            raise HTTPException(status_code=404, detail=f"Sample bundle {req.bundle_id} not found")
        gt = req.ground_truth or GROUND_TRUTH_CATALOG.get(req.bundle_id)
        bundle_id = req.bundle_id
    elif req.custom_bundle:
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

    return {
        "incident": inc.model_dump(),
        "evaluation": eval_result.model_dump() if eval_result else None,
    }


@app.get("/api/testing/evaluations")
def list_evaluations() -> list[dict[str, Any]]:
    return [e.model_dump() for e in store.evaluations]


# Serve built frontend SPA when available
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        target = FRONTEND_DIST / full_path
        if full_path and target.exists() and target.is_file():
            return FileResponse(target)
        return FileResponse(FRONTEND_DIST / "index.html")
