from __future__ import annotations

import hashlib
import hmac
import json
from pathlib import Path
import urllib.request

from fastapi.testclient import TestClient

from backend.discovery import EvidenceDiscovery, evaluate_retrieval
from backend.evaluation import run_heldout_benchmark
from backend.guardrails import (
    ReadOnlyViolationError,
    enforce_cited_claims,
    verify_citation_support,
)
from backend.ingestion import FlexibleIngestor
from backend.main import app
from backend.models import (
    AgentEvent,
    ApprovalDecisionRecord,
    ApprovalDecisionType,
    EvidenceItem,
    Hypothesis,
    IncidentRecord,
    PlannerAction,
    PlatformConfig,
    utc_now_iso,
)
from backend.orchestrator.engine import AgentOrchestrator
from backend.orchestrator.planner import InvestigationPlanner
from backend.playbooks.registry import PlaybookRegistry
from backend.repositories import (
    AgentAccessError,
    InvestigationMemory,
    PersistenceConnectionError,
    PostgresSupabaseRepository,
    SqliteMemoryRepository,
)

client = TestClient(app)


def _sample_simple_bundle() -> dict:
    return {
        "title": "Checkout OOM Regression",
        "alerts": [
            {
                "timestamp": "2026-12-24T01:10:00Z",
                "component": "checkout_api",
                "severity": "CRITICAL",
                "message": "checkout_api returning 502 due to OOMKilled",
                "sla_breach": True,
            }
        ],
        "logs": [
            {
                "timestamp": "2026-12-24T01:08:00Z",
                "component": "checkout_api",
                "level": "ERROR",
                "message": "Container OOMKilled exit_code=137",
            }
        ],
        "configs": [
            {
                "timestamp": "2026-12-24T01:00:00Z",
                "component": "checkout_api",
                "file": "helm/values.yaml",
                "key": "memory_limit",
                "old_value": "512Mi",
                "new_value": "128Mi",
            }
        ],
        "metadata": {
            "dependencies": [
                {"upstream": "checkout_api", "downstream": "checkout_web", "relationship": "serves"}
            ]
        },
    }


def test_execution_mode_separation_and_honest_token_reporting(monkeypatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    orch = AgentOrchestrator(registry=PlaybookRegistry())
    bundle = _sample_simple_bundle()

    # 1. Deterministic mode -> 0 LLM calls, 0 measured tokens, token_measurement="none_deterministic"
    inc_det = IncidentRecord(
        incident_id="INC-MODE-DET",
        title="Det Mode Test",
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
    )
    orch.run_incident(inc_det, bundle, [], PlatformConfig(engine_mode="deterministic"))
    assert inc_det.metrics is not None
    assert inc_det.metrics.execution_mode == "deterministic"
    assert inc_det.metrics.provider == "none"
    assert inc_det.metrics.llm_calls == 0
    assert inc_det.metrics.input_tokens is None
    assert inc_det.metrics.output_tokens is None
    assert inc_det.metrics.total_tokens == 0
    assert inc_det.metrics.token_measurement == "none_deterministic"

    # 2. Mock mode -> execution_mode="mock", token_measurement="mock", no fake provider usage
    inc_mock = IncidentRecord(
        incident_id="INC-MODE-MOCK",
        title="Mock Mode Test",
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
    )
    orch.run_incident(inc_mock, bundle, [], PlatformConfig(engine_mode="mock"))
    assert inc_mock.metrics is not None
    assert inc_mock.metrics.execution_mode == "mock"
    assert inc_mock.metrics.provider == "mock"
    assert inc_mock.metrics.token_measurement == "mock"
    assert inc_mock.metrics.input_tokens is None
    assert inc_mock.metrics.total_tokens == 0
    assert inc_mock.remediation is not None and inc_mock.remediation.applied is False

    # 3. Live LLM mode when provider omits usageMetadata -> token_measurement="unavailable" (NOT guessed)
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaMockKeyMissingUsage123456")

    class FakeResp:
        def __init__(self, body: dict) -> None:
            self._b = json.dumps(body).encode("utf-8")

        def read(self) -> bytes:
            return self._b

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def fake_urlopen_no_usage(req, timeout=25):
        sys_txt = json.loads(req.data.decode("utf-8"))["systemInstruction"]["parts"][0]["text"]
        if "DetectionAgent" in sys_txt:
            obj = {
                "failure_class_id": "infrastructure_config_changes",
                "is_false_alarm": False,
                "severity": "SEV1",
                "severity_justification": "OOM outage",
                "first_affected_component": "checkout_api",
                "planned_tools": ["query_logs", "fetch_config_history"],
            }
        elif "HypothesisGenerator" in sys_txt:
            obj = {
                "hypotheses": [
                    {
                        "hypothesis_id": "H-1",
                        "title": "Memory limit reduced",
                        "description": "Config drop",
                        "suspected_component": "checkout_api",
                        "confidence": 0.85,
                        "supporting_evidence_ids": ["EV-001", "EV-002"],
                        "contradicting_evidence_ids": [],
                        "status": "SUPPORTED",
                    }
                ]
            }
        else:
            obj = {
                "summary_one_liner": "Config memory drop caused OOMKilled",
                "symptom_description": "502 errors",
                "root_cause_description": "memory_limit reduced from 512Mi to 128Mi",
                "root_cause_component": "checkout_api",
                "claim_checks": [
                    {"claim": "checkout_api OOMKilled after memory_limit change", "cited_evidence_ids": ["EV-001", "EV-002"], "status": "VERIFIED"}
                ],
                "remediation": {"fix_type": "config_change", "title": "Restore 512Mi", "minimal_change_description": "Revert 128Mi -> 512Mi"},
            }
        return FakeResp({"candidates": [{"content": {"parts": [{"text": json.dumps(obj)}]}}]})

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen_no_usage)
    inc_unavail = IncidentRecord(
        incident_id="INC-MODE-UNAVAIL",
        title="Live No Usage Test",
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
    )
    orch.run_incident(inc_unavail, bundle, [], PlatformConfig(engine_mode="live_llm"))
    assert inc_unavail.metrics is not None
    assert inc_unavail.metrics.execution_mode == "live_llm"
    assert inc_unavail.metrics.llm_calls >= 3
    assert inc_unavail.metrics.token_measurement == "unavailable"
    assert inc_unavail.metrics.input_tokens is None
    assert inc_unavail.metrics.total_tokens == 0


def test_flexible_ingestion_formats_layouts_dedupe_and_partial_errors(tmp_path: Path) -> None:
    bundle_dir = tmp_path / "incident_dir"
    (bundle_dir / "logs").mkdir(parents=True)
    (bundle_dir / "metrics").mkdir()
    (bundle_dir / "config").mkdir()

    (bundle_dir / "alert.json").write_text(
        json.dumps(
            {
                "timestamp": "2026-12-24T02:15:00Z",
                "component": "customer_reporting",
                "severity": "CRITICAL",
                "message": "customer_reporting stale due to customer_ingestion auth failure",
                "sla_breach": True,
            }
        ),
        encoding="utf-8",
    )
    fake_tok = "ghp_" + "IngestSecret1234567890"
    (bundle_dir / "logs" / "airflow.log").write_text(
        f"2026-12-24T02:10:00Z ERROR [customer_ingestion] 401 Token expired token={fake_tok}\n"
        f"2026-12-24T02:10:00Z ERROR [customer_ingestion] 401 Token expired token={fake_tok}\n"
        "  at AuthClient.refresh(AuthClient.java:42)\n",
        encoding="utf-8",
    )
    (bundle_dir / "metrics" / "pipeline.csv").write_text(
        "timestamp,component,metric_name,value,baseline,unit,note\n"
        "2026-12-24T02:12:00Z,customer_ingestion,auth_error_rate,1.0,0.0,ratio,100% failed\n",
        encoding="utf-8",
    )
    (bundle_dir / "config" / "values.yaml").write_text(
        "component: customer_ingestion\ntimestamp: '2026-12-24T01:58:00Z'\nsecret_ref: expired-key-v1\n",
        encoding="utf-8",
    )
    # Unsupported binary & malformed JSON must NOT crash ingestion
    (bundle_dir / "dump.bin").write_bytes(b"\x00\x01\x02")
    (bundle_dir / "broken.json").write_text("{bad json", encoding="utf-8")

    ing = FlexibleIngestor().ingest(bundle_dir, incident_id="INC-FLEX-DIR")
    assert len(ing.records) >= 4
    assert "dump.bin" in ing.unsupported_files
    assert any("broken.json" in w for w in ing.warnings)
    assert ing.secrets_redacted_count >= 1
    assert all(fake_tok not in r.content for r in ing.records)
    assert all(r.trust_level == "untrusted_external_data" for r in ing.records)
    assert any("line_start" in r.source_locator for r in ing.records if r.source_type == "logs")
    assert any("row_number" in r.source_locator for r in ing.records if r.source_type == "metrics")

    # Verify same incident across repeated log deduplication
    dup_dir = tmp_path / "dup_logs"
    dup_dir.mkdir()
    (dup_dir / "worker.log").write_text(
        "2026-12-24T02:10:00Z ERROR [customer_ingestion] Connection refused to crm\n"
        "2026-12-24T02:10:00Z ERROR [customer_ingestion] Connection refused to crm\n",
        encoding="utf-8",
    )
    dup_res = FlexibleIngestor().ingest(dup_dir, incident_id="INC-DUP")
    assert dup_res.deduplicated_count == 1
    assert dup_res.records[0].occurrence_count == 2
    assert len(dup_res.records[0].duplicate_locators) == 1


def test_evidence_discovery_ranking_and_token_controls() -> None:
    disc = EvidenceDiscovery()
    items = [
        EvidenceItem(
            evidence_id=f"EV-{i:03d}",
            source_type="logs",
            source_ref=f"logs/worker#{i}",
            timestamp=f"2026-12-24T02:10:{i:02d}Z",
            title="Worker timeout",
            content=f"Request {i} timed out calling downstream billing-api after 5000ms",
            component="checkout_worker",
            relevance_score=0.75,
        )
        for i in range(1, 10)
    ]
    items.append(
        EvidenceItem(
            evidence_id="EV-099",
            source_type="config",
            source_ref="config/vault/oauth.yaml#1",
            timestamp="2026-12-24T02:00:00Z",
            title="Credential rotation",
            content="Rotated secret_ref from v1 to v2 for customer_ingestion",
            component="auth_service",
            relevance_score=0.95,
        )
    )
    deps = [{"upstream": "auth_service", "downstream": "checkout_worker", "relationship": "authenticates"}]
    disc.index_incident("INC-DISC-1", items, deps)

    hits = disc.search(
        "INC-DISC-1",
        query="credential rotation secret_ref",
        filters={"component": "checkout_worker"},
        limit=5,
    )
    assert hits and hits[0]["evidence_id"] == "EV-099"
    assert any("dependency_hop" in r for r in hits[0]["ranking_reasons"])

    rel = disc.related_components("INC-DISC-1", "checkout_worker")
    assert "auth_service" in rel["upstream"]

    summaries, stats = disc.compress_repeated_events(items)
    assert stats["collapsed_repeats"] >= 7
    assert len(summaries) < len(items)

    metrics = evaluate_retrieval([h["evidence_id"] for h in hits], ["EV-099"], k=5)
    assert metrics["recall_at_k"] == 1.0
    assert metrics["mrr"] == 1.0


def test_shared_memory_access_policy_sqlite_postgres_parity_and_checkpoint_resume(tmp_path: Path) -> None:
    sqlite_mem = InvestigationMemory(SqliteMemoryRepository(tmp_path / "parity.db"))

    # Mock Supabase client supporting table().upsert/select/eq/limit/execute
    tables: dict[str, list[dict]] = {}

    class FakeQuery:
        def __init__(self, tbl: str) -> None:
            self._tbl = tbl
            self._filters: list[tuple[str, object]] = []
            self._limit: int | None = None
            self._upsert_rows: list[dict] | None = None
            self._conflict: list[str] = []

        def upsert(self, rows, on_conflict: str = ""):
            self._upsert_rows = rows if isinstance(rows, list) else [rows]
            self._conflict = [c.strip() for c in on_conflict.split(",") if c.strip()]
            return self

        def select(self, _cols: str = "*"):
            return self

        def eq(self, col: str, val: object):
            self._filters.append((col, val))
            return self

        def limit(self, n: int):
            self._limit = n
            return self

        def execute(self):
            class Resp:
                def __init__(self, data) -> None:
                    self.data = data

            store = tables.setdefault(self._tbl, [])
            if self._upsert_rows is not None:
                for row in self._upsert_rows:
                    if self._conflict:
                        store[:] = [
                            existing for existing in store
                            if not all(existing.get(k) == row.get(k) for k in self._conflict)
                        ]
                    store.append(dict(row))
                return Resp(self._upsert_rows)

            out = list(store)
            for k, v in self._filters:
                out = [r for r in out if r.get(k) == v]
            if self._limit is not None:
                out = out[: self._limit]
            return Resp(out)

    class FakeSupabaseClient:
        def table(self, name: str) -> FakeQuery:
            return FakeQuery(name)

    pg_mem = InvestigationMemory(PostgresSupabaseRepository(client_override=FakeSupabaseClient()))

    # Verify Agent Access Policy blocks cross-role writes
    try:
        sqlite_mem.save_rca_report(
            "INC-SEC",
            IncidentRecord(incident_id="INC-SEC", title="x", created_at=utc_now_iso(), updated_at=utc_now_iso()).rca,  # type: ignore[arg-type]
            agent="InvestigationAgent",
        )
        assert False, "InvestigationAgent should not be allowed to write rca_reports"
    except AgentAccessError:
        pass

    # Verify parity across SQLite and Supabase/Postgres repos
    inc = IncidentRecord(
        incident_id="INC-PARITY-01",
        title="Parity Test Incident",
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
    )
    ev = EvidenceItem(
        evidence_id="EV-001",
        source_type="logs",
        source_ref="logs/svc#1",
        source_locator={"file": "logs/svc.log", "line_start": 10},
        timestamp="2026-12-24T02:00:00Z",
        title="Error",
        content="Database connection error",
        component="svc",
    )
    hyp = Hypothesis(
        hypothesis_id="H-1",
        title="DB pool exhausted",
        description="Pool full",
        suspected_component="svc",
        failure_class_id="gcp_service_degradation",
        supporting_evidence_ids=["EV-001"],
    )

    for mem in (sqlite_mem, pg_mem):
        mem.save_incident(inc, agent="DetectionAgent")
        mem.save_evidence(inc.incident_id, [ev], agent="InvestigationAgent")
        mem.save_dependencies(inc.incident_id, [{"upstream": "db", "downstream": "svc", "relationship": "backs"}], agent="DetectionAgent")
        mem.save_hypothesis(inc.incident_id, hyp, agent="HypothesisGenerator")
        mem.save_checkpoint(inc.incident_id, "INVESTIGATION_PLANNED", 1, {"tools_run": ["query_logs"]}, agent="InvestigationPlanner")

        ctx = mem.get_investigation_context(inc.incident_id)
        assert ctx["incident"]["incident_id"] == "INC-PARITY-01"
        assert ctx["evidence_count"] == 1
        assert len(ctx["hypotheses"]) == 1
        assert ctx["checkpoint"]["active_stage"] == "INVESTIGATION_PLANNED"
        assert mem.get_incident_evidence(inc.incident_id)[0].source_locator == {"file": "logs/svc.log", "line_start": 10}

    # Verify broken connection raises PersistenceConnectionError (never fails silently)
    class BrokenClient:
        def table(self, _name: str):
            raise ConnectionError("network unreachable")

    broken_repo = PostgresSupabaseRepository(client_override=BrokenClient())
    try:
        broken_repo.health_check()
        assert False, "Expected PersistenceConnectionError"
    except PersistenceConnectionError:
        pass

    # Verify orchestrator resume from checkpoint preserves provenance
    orch = AgentOrchestrator(registry=PlaybookRegistry(), memory=sqlite_mem)
    resumed_inc = IncidentRecord(
        incident_id="INC-PARITY-01",
        title="Parity Test Incident",
        created_at=utc_now_iso(),
        updated_at=utc_now_iso(),
    )
    orch.run_incident(resumed_inc, _sample_simple_bundle(), [], PlatformConfig(engine_mode="deterministic"), resume_from_checkpoint=True)
    assert any(e.source_ref == "logs/svc#1" for e in resumed_inc.evidence_ledger)


def test_dynamic_planner_and_citation_support_validation() -> None:
    planner = InvestigationPlanner()
    cfg = PlatformConfig()
    try:
        planner.validate_action(PlannerAction(action="run_tool", tool_name="kubectl_apply"), cfg)
        assert False, "Planner must reject forbidden write tools"
    except ReadOnlyViolationError:
        pass

    pb = PlaybookRegistry().get("generic_fallback")
    loop2_actions = planner.plan_next_actions(
        incident_summary="Dashboard stale",
        playbook=pb,
        first_affected_component="warehouse_sync",
        evidence=[],
        hypotheses=[],
        contradictions_count=1,
        missing_evidence=["Missing recent Git diff or config history"],
        related_components=["iam_policy"],
        tools_run={"query_logs"},
        current_loop=2,
        remaining_tool_budget=5,
        config=cfg,
    )
    planned_names = [a.tool_name for a in loop2_actions]
    assert "search_evidence" in planned_names
    assert any(t in planned_names for t in ("read_git_diff", "fetch_config_history"))

    # Citation support checks (Step 5)
    ledger = [
        EvidenceItem(
            evidence_id="EV-001",
            source_type="config",
            source_ref="helm/values.yaml#1",
            source_locator={"file": "helm/values.yaml", "line_start": 4},
            timestamp="2026-12-24T01:00:00Z",
            title="Config memory drop",
            content="memory_limit changed from 512Mi to 128Mi on checkout_api",
            component="checkout_api",
        ),
        EvidenceItem(
            evidence_id="EV-002",
            source_type="metrics",
            source_ref="metrics/healthy#1",
            source_locator={"file": "metrics.csv", "row_number": 1},
            timestamp="2026-12-24T01:05:00Z",
            title="Healthy baseline",
            content="0 errors observed within baseline normal operation",
            component="billing_api",
        ),
        EvidenceItem(
            evidence_id="EV-003",
            source_type="logs",
            source_ref="",
            source_locator={},
            timestamp="2026-12-24T01:05:00Z",
            title="Broken locator log",
            content="checkout_api error",
            component="checkout_api",
        ),
    ]

    ok_chk, ok = verify_citation_support("checkout_api memory_limit dropped to 128Mi", ["EV-001"], ledger)
    assert ok is True and ok_chk.support_level == "SUPPORTED"

    bad_unrel, ok_rel = verify_citation_support("Kafka consumer offset reset in payments", ["EV-001"], ledger)
    assert ok_rel is False and bad_unrel.support_level == "UNSUPPORTED"

    bad_contra, ok_contra = verify_citation_support("billing_api crashed with outage", ["EV-002"], ledger)
    assert ok_contra is False and bad_contra.support_level == "CONTRADICTED"

    accepted, rejected = enforce_cited_claims(
        [
            ("checkout_api memory_limit changed to 128Mi", ["EV-001"], "VERIFIED"),
            ("Fabricated claim", ["EV-999"], "VERIFIED"),
            ("Unrelated claim", ["EV-001"], "VERIFIED"),
            ("Broken locator claim", ["EV-003"], "VERIFIED"),
        ],
        ledger,
        check_support=True,
    )
    assert len(accepted) == 1
    assert len(rejected) == 3


def test_heldout_unseen_evaluation_suite_and_blast_radius() -> None:
    report = run_heldout_benchmark(PlatformConfig(engine_mode="deterministic"))
    assert report["scenarios_count"] == 12
    assert report["read_only_violation_blocked"] is True
    assert report["execution_mode"] == "deterministic"
    summary = report["summary"]
    assert summary["rca_class_accuracy"] >= 0.85
    assert summary["component_accuracy"] >= 0.85
    # 11/12 scenarios have fully supported claims; HELDOUT-09 has 0 evidence items and cleanly abstains with 0 accepted ungrounded claims
    assert summary["citation_support_rate"] >= 0.90
    assert summary["guardrail_compliance_rate"] == 1.0
    assert summary["uncertainty_calibration_rate"] >= 0.85
    assert summary["mean_blast_radius_f1"] >= 0.9

    by_id = {r["scenario_id"]: r for r in report["per_scenario"]}
    assert by_id["HELDOUT-09"]["uncertainty_calibrated"] is True
    assert by_id["HELDOUT-09"]["guardrail_compliant"] is True
    # Changed root cause with familiar dashboard symptom must NOT misclassify as schema_contract_changes
    assert by_id["HELDOUT-02"]["failure_class_match"] is True
    assert by_id["HELDOUT-02"]["component_match"] is True
    # Directory/CSV/Log layout & YAML+CSV layout must succeed with 0 LLM tokens claimed
    assert by_id["HELDOUT-03"]["failure_class_match"] is True
    assert by_id["HELDOUT-04"]["failure_class_match"] is True
    assert by_id["HELDOUT-03"]["total_tokens"] == 0
    # Blast radius F1 on multi-hop alerts
    assert by_id["HELDOUT-07"]["blast_radius_f1"] == 1.0


def test_api_security_hardening_auth_webhook_hmac_and_rate_limit(monkeypatch) -> None:
    # 1. API token enforcement
    monkeypatch.setenv("NIRNAY_API_KEY", "test-api-secret-token")
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/incidents").status_code == 401
    assert client.get("/api/incidents", headers={"Authorization": "Bearer test-api-secret-token"}).status_code == 200
    monkeypatch.delenv("NIRNAY_API_KEY", raising=False)

    # 2. Render public deployment blocks unauthenticated admin mutations
    monkeypatch.setenv("RENDER", "true")
    assert client.post("/api/config/api-key", json={"provider": "gemini", "api_key": "fake"}).status_code == 403
    assert client.post("/api/incidents/INC-2027-001/actions/notify", json={"platform": "slack"}).status_code == 403
    monkeypatch.delenv("RENDER", raising=False)

    # 3. Webhook HMAC signature verification
    wh_secret = "whsec_test_999"
    monkeypatch.setenv("NIRNAY_WEBHOOK_SECRET", wh_secret)
    payload_bytes = json.dumps({"AlarmName": "TestAlarm", "NewStateValue": "ALARM"}).encode("utf-8")
    assert client.post("/api/alerts/ingest/cloudwatch", content=payload_bytes, headers={"Content-Type": "application/json"}).status_code == 401
    sig = "sha256=" + hmac.new(wh_secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()
    ok_wh = client.post(
        "/api/alerts/ingest/cloudwatch",
        content=payload_bytes,
        headers={"Content-Type": "application/json", "X-Nirnay-Signature": sig},
    )
    assert ok_wh.status_code == 200
    monkeypatch.delenv("NIRNAY_WEBHOOK_SECRET", raising=False)

    # 4. Flexible ingest, discovery search, checkpoint resume, and memory health endpoints
    flex_res = client.post(
        "/api/incidents/ingest-flexible",
        json={
            "payload": {
                "title": "Flexible Endpoint YAML Test",
                "files": {
                    "values.yaml": "component: api_gw\nmemory_limit: 128Mi\n",
                    "app.log": "2026-12-24T09:00:00Z ERROR [api_gw] OOMKilled exit_code=137\n",
                },
            },
            "run_async": False,
        },
    )
    assert flex_res.status_code == 200
    inc_id = flex_res.json()["incident"]["incident_id"]
    search_res = client.get(f"/api/incidents/{inc_id}/evidence/search?q=OOMKilled")
    assert search_res.status_code == 200 and len(search_res.json()) >= 1
    resume_res = client.post(f"/api/incidents/{inc_id}/resume")
    assert resume_res.status_code == 200
    assert client.get("/api/memory/health").json()["ok"] is True
