"""Incident persistence on Postgres (Supabase). Runs only when NIRNAY_TEST_DATABASE_URL points at a disposable database."""
from __future__ import annotations

import os
import uuid

import pytest

DSN = os.getenv("NIRNAY_TEST_DATABASE_URL", "").strip()
requires_pg = pytest.mark.skipif(not DSN, reason="set NIRNAY_TEST_DATABASE_URL to run the Postgres persistence tests")


@pytest.fixture()
def pg_env(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", DSN)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_KEY", raising=False)
    return tmp_path


def _store(data_dir):
    from backend.store import PlatformStore

    return PlatformStore(data_dir, seed_demo_incidents=False)


def test_normalize_dsn_encodes_raw_passwords_and_keeps_valid_ones():
    from backend.pg_compat import normalize_dsn, redacted_label

    raw = "postgresql://postgres.abc:p?w+d%x*y@aws-0-eu.pooler.supabase.com:5432/postgres"
    assert normalize_dsn(raw) == "postgresql://postgres.abc:p%3Fw%2Bd%25x%2Ay@aws-0-eu.pooler.supabase.com:5432/postgres"
    ok = "postgresql://u:already%40encoded@h:5432/db"
    assert normalize_dsn(ok) == ok
    assert redacted_label(raw) == "postgres://aws-0-eu.pooler.supabase.com/postgres"


def test_translate_sql_handles_placeholders_and_upserts():
    from backend.pg_compat import translate_sql

    assert translate_sql("SELECT * FROM t WHERE a = ? AND b = ?") == "SELECT * FROM t WHERE a = %s AND b = %s"
    up = translate_sql("INSERT OR REPLACE INTO platform_kv (key, value_json, updated_at) VALUES (?, ?, ?)")
    assert up == ("INSERT INTO platform_kv (key, value_json, updated_at) VALUES (%s, %s, %s) "
                  "ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = EXCLUDED.updated_at")


@requires_pg
def test_incident_survives_a_new_process_and_a_new_data_dir(pg_env, tmp_path_factory):
    from backend.bundles.samples import SAMPLE_BUNDLES

    s1 = _store(pg_env)
    assert s1.persistence.is_postgres
    bundle = dict(SAMPLE_BUNDLES[0])
    bundle["bundle_id"] = f"PGTEST-{uuid.uuid4().hex[:6]}"
    inc = s1.create_and_run_incident(bundle, run_async=False)
    assert inc.incident_id in s1.incidents

    # A brand new store on an EMPTY local directory (what a fresh Render deploy looks like) sees the same incident.
    s2 = _store(tmp_path_factory.mktemp("fresh_deploy"))
    assert inc.incident_id in s2.incidents
    loaded = s2.incidents[inc.incident_id]
    assert loaded.title == inc.title
    assert loaded.severity == inc.severity
    assert len(loaded.evidence_ledger) == len(inc.evidence_ledger)
    assert len(s2.audit_log) >= 1


@requires_pg
def test_config_connectors_and_kv_round_trip(pg_env, tmp_path_factory):
    from backend.models import PlatformConfig

    s1 = _store(pg_env)
    cfg = PlatformConfig()
    cfg.llm_model_id = "gemini-3.1-flash-lite"
    s1.persistence.save_config(cfg)
    s2 = _store(tmp_path_factory.mktemp("fresh_deploy2"))
    assert s2.persistence.load_config().llm_model_id == "gemini-3.1-flash-lite"


@requires_pg
def test_memory_repository_creates_its_tables_and_is_healthy(pg_env):
    from backend.repositories.memory_service import build_investigation_memory

    mem = build_investigation_memory(pg_env)
    assert mem.repo.backend_name == "postgres_supabase"
    assert mem.repo.health_check()["ok"] is True


@requires_pg
def test_copy_local_runs_into_postgres_is_complete_and_idempotent(monkeypatch, tmp_path_factory):
    from backend.bundles.samples import SAMPLE_BUNDLES
    from backend.copy_to_postgres import copy_runs

    local = tmp_path_factory.mktemp("local_sqlite")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    s1 = _store(local)
    assert not s1.persistence.is_postgres
    bundle = dict(SAMPLE_BUNDLES[1])
    bundle["bundle_id"] = f"COPYTEST-{uuid.uuid4().hex[:6]}"
    inc = s1.create_and_run_incident(bundle, run_async=False)

    monkeypatch.setenv("DATABASE_URL", DSN)
    first = copy_runs(local, copy_all=True)  # test runs use no live LLM, so copy everything
    assert first["incidents"] >= 1
    again = copy_runs(local, copy_all=True)
    assert again["incidents"] == 0 and again["artifacts"] == 0  # second run adds nothing

    fresh = _store(tmp_path_factory.mktemp("fresh_after_copy"))
    assert inc.incident_id in fresh.incidents
