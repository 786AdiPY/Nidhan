from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from backend import cli
from backend.bundles.samples import SAMPLE_BUNDLES


@pytest.fixture()
def env(tmp_path, monkeypatch):
    data = tmp_path / "data"
    monkeypatch.setenv("NIRNAY_DATA_DIR", str(data))
    for var in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "NIRNAY_PROVIDER", "NIRNAY_MODEL"):
        monkeypatch.delenv(var, raising=False)
    return data


def _bundle_file(tmp_path: Path, idx: int = 0) -> Path:
    p = tmp_path / "incident.json"
    p.write_text(json.dumps(SAMPLE_BUNDLES[idx]), encoding="utf-8")
    return p


def _investigate(tmp_path, capsys, *extra):
    code = cli.main(["investigate", str(_bundle_file(tmp_path)), "--yes", "--json", *extra])
    cap = capsys.readouterr()
    return code, cap


def test_version_and_help(capsys):
    with pytest.raises(SystemExit) as e:
        cli.main(["--version"])
    assert e.value.code == 0
    assert capsys.readouterr().out.startswith("nirnay ")
    with pytest.raises(SystemExit):
        cli.main(["--help"])
    out = capsys.readouterr().out
    for cmd in ("investigate", "decide", "history", "doctor"):
        assert cmd in out
    assert "SUPPRESS" not in out


def test_json_stdout_is_pure_and_progress_on_stderr(env, tmp_path, capsys):
    code, cap = _investigate(tmp_path, capsys)
    assert code == 0
    data = json.loads(cap.out)  # raises if progress leaked into stdout
    assert data["outcome"] == "completed" and data["production_changes_made"] is False
    assert "Investigation" in cap.err and "EV-001" in cap.err


def test_evidence_references_resolve_to_retrieved_records(env, tmp_path, capsys):
    code, cap = _investigate(tmp_path, capsys)
    data = json.loads(cap.out)
    assert data["evidence"] and data["unresolved_evidence_ids"] == []
    trace = json.loads(Path(data["reports"]["trace"]).read_text(encoding="utf-8"))
    ledger_ids = {e["evidence_id"] for e in trace["evidence_ledger"]}
    assert {e["evidence_id"] for e in data["evidence"]} <= ledger_ids


def test_explicit_command_runs_without_confirmation(env, tmp_path, capsys):
    code = cli.main(["investigate", str(_bundle_file(tmp_path)), "--json", "-q"])
    assert code in (cli.EXIT_OK, cli.EXIT_INCONCLUSIVE)
    assert json.loads(capsys.readouterr().out)["incident_id"]


@pytest.mark.parametrize(
    "content",
    ["{not json", "[1, 2]", '{"logs": [1, 2]}', '{"alerts": []}', ""],
)
def test_malformed_input_rejected_safely(env, tmp_path, capsys, content):
    p = tmp_path / "bad.json"
    p.write_text(content, encoding="utf-8")
    assert cli.main(["investigate", str(p), "--yes"]) == cli.EXIT_USAGE
    assert cli.main(["investigate", str(tmp_path / "missing.json"), "--yes"]) == cli.EXIT_USAGE
    assert cli.main(["investigate", str(tmp_path / "x.exe"), "--yes"]) == cli.EXIT_USAGE


def test_description_only_is_lead_and_inconclusive(env, capsys):
    code = cli.main(["investigate", "--description", "Pipeline is failing", "--yes", "--json", "-q"])
    cap = capsys.readouterr()
    data = json.loads(cap.out)
    assert code == cli.EXIT_INCONCLUSIVE == data["exit_code"]
    assert data["outcome"] == "inconclusive"
    assert any("lead" in u.lower() for u in data["uncertainty"])
    assert Path(data["reports"]["report"]).exists()  # inconclusive still saves the report


def test_provider_failure_stops_with_no_result_and_never_leaks_key(env, tmp_path, capsys, monkeypatch):
    secret = "FAKEKEY-abcdef-123456-SECRET"
    monkeypatch.delenv("NIRNAY_ALLOW_RULE_BASED")  # real behaviour: LLM only, no silent fallback
    monkeypatch.setenv("GEMINI_API_KEY", secret)
    monkeypatch.setattr("urllib.request.urlopen", lambda *a, **k: (_ for _ in ()).throw(OSError(f"boom {secret}")))
    code, cap = _investigate(tmp_path, capsys)
    assert code == cli.EXIT_FAILURE
    assert cap.out == "" and "No result was produced" in cap.err
    assert secret not in cap.out and secret not in cap.err
    assert secret.encode() not in (env / "nirnay.db").read_bytes()


def test_decisions_are_recorded_and_survive_restart(env, tmp_path, capsys):
    _, cap = _investigate(tmp_path, capsys)
    iid = json.loads(cap.out)["incident_id"]

    # non-interactive without --yes, reject without reason, unknown id
    assert cli.main(["decide", iid, "approve"]) == cli.EXIT_USAGE
    assert cli.main(["decide", iid, "reject", "--yes"]) == cli.EXIT_USAGE
    assert cli.main(["decide", "INC-NOPE", "approve", "--yes"]) == cli.EXIT_DECISION
    capsys.readouterr()

    assert cli.main(["decide", iid, "reject", "--reason", "Evidence does not support RCA", "--yes", "--json"]) == 0
    rec = json.loads(capsys.readouterr().out)
    assert rec["decision"] == "REJECT" and rec["status"] == "REJECTED"
    assert rec["notes"] == "Evidence does not support RCA" and rec["execution_performed"] is False

    # fresh store from disk (new "process"): decision persisted, further decisions refused
    store = cli._open_store(env)
    inc = store.incidents[iid]
    assert inc.status.value == "REJECTED" and inc.decisions[-1].notes == "Evidence does not support RCA"
    assert all(d.execution_performed is False for d in inc.decisions)
    assert cli.main(["decide", iid, "approve", "--yes"]) == cli.EXIT_DECISION
    audit = sqlite3.connect(env / "nirnay.db").execute(
        "SELECT entry_json FROM audit_entries WHERE incident_id=? AND category='APPROVAL_GATE'", (iid,)
    ).fetchall()
    human = [json.loads(r[0]) for r in audit if json.loads(r[0])["action"].startswith("Decision=")]
    assert len(human) == 1 and human[0]["actor"].startswith("cli:")
    assert "execution_performed=False" in human[0]["action"]


def test_approve_executes_nothing(env, tmp_path, capsys, monkeypatch):
    _, cap = _investigate(tmp_path, capsys)
    iid = json.loads(cap.out)["incident_id"]
    import backend.actions as actions

    called = []
    for name in dir(actions):
        if name.startswith(("create_", "notify_", "send_", "apply_")):
            monkeypatch.setattr(actions, name, lambda *a, _n=name, **k: called.append(_n))
    assert cli.main(["decide", iid, "approve", "--yes", "--json"]) == 0
    rec = json.loads(capsys.readouterr().out)
    assert rec["status"] == "APPROVED" and rec["production_changes_made"] is False
    assert called == []
    assert not (env.parent / "tickets").exists()


def test_decide_more_requires_note_and_runs_extra_loop(env, tmp_path, capsys):
    _, cap = _investigate(tmp_path, capsys)
    iid = json.loads(cap.out)["incident_id"]
    assert cli.main(["decide", iid, "more", "--yes"]) == cli.EXIT_USAGE
    assert cli.main(["decide", iid, "more", "--note", "Check deployment history", "--yes", "--json", "-q"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["decision"] == "REQUEST_MORE_INVESTIGATION" and out["notes"] == "Check deployment history"
    assert out["result"]["metrics"]["investigation_loops"] >= 1


def test_history_and_doctor(env, tmp_path, capsys):
    _investigate(tmp_path, capsys)
    assert cli.main(["history", "--json"]) == 0
    assert len(json.loads(capsys.readouterr().out)) == 1
    assert cli.main(["doctor", "--json"]) == 0
    rep = json.loads(capsys.readouterr().out)
    assert rep["storage"]["writable"] and rep["storage"]["incidents"] == 1
    assert rep["llm"]["configured"] is False


def test_doctor_reports_unwritable_storage(tmp_path, monkeypatch, capsys):
    blocker = tmp_path / "file"
    blocker.write_text("x")
    monkeypatch.setenv("NIRNAY_DATA_DIR", str(blocker / "sub"))
    assert cli.main(["doctor", "--json"]) == cli.EXIT_USAGE
    assert json.loads(capsys.readouterr().out)["storage"]["writable"] is False


def test_directory_input_uses_existing_ingestion(env, tmp_path, capsys):
    d = tmp_path / "bundle"
    d.mkdir()
    (d / "app.log").write_text("2026-12-24T10:02:11Z ERROR checkout OOMKilled\n2026-12-24T10:02:12Z ERROR 502\n")
    (d / "values.yaml").write_text("resources:\n  limits:\n    memory: 512Mi\n")
    (d / "pic.png").write_text("x")
    code = cli.main(["investigate", str(d), "--yes", "--json", "-q"])
    cap = capsys.readouterr()
    assert code in (0, 3)
    assert json.loads(cap.out)["evidence_retrieved"] > 0
    assert "Format:          directory" in cap.err and "pic.png" in cap.err


def test_provider_precedence(env, monkeypatch):
    store = cli._open_store(env)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-key-123456")
    _, info = cli._resolve_llm(store)
    assert info["provider"] == "gemini" and not info["configured"]  # saved/default beats stray keys
    monkeypatch.setenv("NIRNAY_PROVIDER", "openai")
    _, info = cli._resolve_llm(store)
    assert info["provider"] == "openai" and info["configured"] and info["provider_source"] == "NIRNAY_PROVIDER"
    _, info = cli._resolve_llm(store, "gemini", "gemini-2.5-pro")  # option beats env
    assert info["provider"] == "gemini" and info["model"] == "gemini-2.5-pro" and info["model_source"] == "--model option"
    monkeypatch.setenv("NIRNAY_PROVIDER", "anthropic")
    with pytest.raises(cli.CliError):
        cli._resolve_llm(store)


def test_onboarding_masks_key_validates_and_saves(env, monkeypatch, tmp_path, capsys):
    import backend.orchestrator.llm_client as llm

    monkeypatch.setattr(llm, "DOTENV_PATH", tmp_path / ".env")
    monkeypatch.setattr("getpass.getpass", lambda prompt="": "sk-test-SECRETKEY-999")
    answers = iter(["2", "gpt-4o-mini", "y"])  # provider 2 = OpenAI, model, test now
    monkeypatch.setattr("builtins.input", lambda *a: next(answers))
    seen = {}
    monkeypatch.setattr(llm, "validate_provider_key", lambda p, k, m, **kw: (seen.update(p=p, m=m) or True, "ok"))
    store = cli._open_store(env)
    assert cli._onboard_provider(store) is True
    cap = capsys.readouterr()
    assert "SECRETKEY" not in cap.out + cap.err
    assert seen == {"p": "openai", "m": "gpt-4o-mini"}
    assert "OPENAI_API_KEY=sk-test-SECRETKEY-999" in (tmp_path / ".env").read_text()
    assert cli._open_store(env).config.engine_mode == "openai_agentic"
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)


def test_running_web_store_sees_cli_runs_and_decisions(env, tmp_path, capsys):
    """A web server that is already running must show incidents the CLI wrote to the shared SQLite file."""
    from backend.store import PlatformStore

    server = PlatformStore(data_dir=env, seed_demo_incidents=False)  # long-lived "server" process
    assert server.incidents == {}

    _, cap = _investigate(tmp_path, capsys)  # separate "CLI process" writes to the same DB
    iid = json.loads(cap.out)["incident_id"]
    assert iid not in server.incidents  # not visible without a sync (this was the bug)

    assert server.sync_from_disk(min_interval_s=0) == 1
    assert server.incidents[iid].status.value == "PENDING_APPROVAL"
    assert server.incidents[iid].evidence_ledger  # full record, not a stub

    assert cli.main(["decide", iid, "approve", "--yes"]) == 0
    capsys.readouterr()
    assert server.sync_from_disk(min_interval_s=0) == 1  # later CLI decision is picked up too
    assert server.incidents[iid].status.value == "APPROVED"
    assert server.sync_from_disk(min_interval_s=0) == 0  # nothing new -> nothing reloaded


def test_sync_never_overwrites_newer_in_memory_incident(env, tmp_path, capsys):
    from backend.store import PlatformStore

    server = PlatformStore(data_dir=env, seed_demo_incidents=False)
    _, cap = _investigate(tmp_path, capsys)
    iid = json.loads(cap.out)["incident_id"]
    server.sync_from_disk(min_interval_s=0)
    server.incidents[iid].title = "edited in memory while running"
    server.incidents[iid].updated_at = "2999-01-01T00:00:00Z"
    server.sync_from_disk(min_interval_s=0)
    assert server.incidents[iid].title == "edited in memory while running"


def test_no_provider_means_no_investigation(env, tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("NIRNAY_ALLOW_RULE_BASED")
    code = cli.main(["investigate", str(_bundle_file(tmp_path)), "--yes", "--json"])
    cap = capsys.readouterr()
    assert code == cli.EXIT_USAGE and "No LLM provider is configured" in cap.err and cap.out == ""
    assert "--offline" not in cap.err


def test_same_input_reuses_saved_result_unless_fresh(env, tmp_path, capsys):
    _, first = _investigate(tmp_path, capsys)
    _, again = _investigate(tmp_path, capsys)
    _, fresh = _investigate(tmp_path, capsys, "--fresh")
    a, b, c = (json.loads(x.out)["incident_id"] for x in (first, again, fresh))
    assert a == b != c
    assert "already investigated" in again.err and "already investigated" not in fresh.err
