"""Level 2: the resolution design (impact, risk, validation, rollback, independent review) is advice only."""
from fastapi.testclient import TestClient

from backend.main import app
from backend.models import ApprovalDecisionType
from backend.orchestrator.resolution import _recommend, counterfactual_check  # noqa: F401

client = TestClient(app)

BUNDLE = {
    "title": "Kafka consumer lag after memory limit drop",
    "description": "Consumer lag climbed on checkout_events_consumer after a Helm memory limit change.",
    "alerts": [{"alert_id": "R-1", "timestamp": "2026-12-22T12:00:00Z", "component": "checkout_funnel_mart", "severity": "CRITICAL",
                "message": "checkout_funnel_mart delayed > 40m due to empty Kafka batch ingestion.", "sla_breach": True}],
    "logs": [{"timestamp": "2026-12-22T11:55:00Z", "component": "checkout_events_consumer", "level": "ERROR",
              "message": "Container OOMKilled after deployment; consumer offset stalled."}],
    "configs": [{"timestamp": "2026-12-22T11:40:00Z", "component": "checkout_events_consumer", "file": "helm/values-prod.yaml",
                 "key": "memory_limit_mb", "old_value": "4096", "new_value": "512"}],
    "metadata": {"dependencies": [{"upstream": "checkout_events_consumer", "downstream": "checkout_funnel_mart", "relationship": "feeds"}]},
}


def _run() -> dict:
    r = client.post("/api/incidents/ingest", json={"bundle": BUNDLE, "run_async": False})
    assert r.status_code == 200
    return r.json()


def test_resolution_plan_is_attached_and_never_applied_without_an_llm() -> None:
    inc = _run()
    plan = inc["resolution"]
    assert plan["applied"] is False and plan["status"] == "PROPOSED_NOT_APPLIED"
    assert plan["proposed_change"]["title"]
    # impact comes from the dependency graph even when no model is available
    assert any(c["component"] == "checkout_funnel_mart" and c["source"] == "dependency_graph" for c in plan["impacted_components"])
    # without a reviewer the plan must say it was not reviewed and must not be recommended for approval
    assert plan["review"]["verdict"] == "NOT_REVIEWED"
    assert plan["recommendation"]["action"] == "INVESTIGATE_FURTHER"
    assert inc["approval_package"]["resolution"]["recommendation"]["action"] == "INVESTIGATE_FURTHER"
    assert inc["approval_package"]["one_screen_summary"]["recommendation"] == "INVESTIGATE_FURTHER"
    assert any(s["ok"] is False for s in plan["stages"])


def test_decision_memory_returns_earlier_human_decisions_on_the_same_class() -> None:
    first = _run()
    d = client.post(f"/api/incidents/{first['incident_id']}/decision",
                    json={"decision": ApprovalDecisionType.REJECT.value, "reviewer": "sre-lead", "notes": "limit was intentional"})
    assert d.status_code == 200
    second = _run()
    past = second["resolution"]["past_decisions"]
    assert any(p["incident_id"] == first["incident_id"] and p["decision"] == "REJECT" and p["reviewer"] == "sre-lead" for p in past)
    assert all(p["incident_id"] != second["incident_id"] for p in past)
