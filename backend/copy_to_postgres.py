"""Copy completed investigations from a local SQLite data folder into the shared Postgres (Supabase) database.

    set DATABASE_URL=postgresql://...            (the Supabase *Session pooler* connection string)
    python -m backend.copy_to_postgres [--from .platform_data/declared_runs] [--all]

By default only investigations that completed with the live LLM agents are copied; failed runs and runs made
without an LLM are skipped (``--all`` copies everything). Platform configuration, connectors and API keys are
never copied. Safe to run twice: rows that already exist are left untouched.
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

from backend.models import IncidentRecord

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = REPO_ROOT / ".platform_data" / "declared_runs"


def _select_incidents(src: sqlite3.Connection, copy_all: bool) -> list[sqlite3.Row]:
    rows = src.execute("SELECT * FROM incidents_state ORDER BY created_at").fetchall()
    if copy_all:
        return rows
    keep = []
    for r in rows:
        if r["status"] == "FAILED":
            continue
        metrics = (json.loads(r["incident_json"]).get("metrics") or {})
        if metrics.get("execution_mode") == "live_llm" and metrics.get("llm_calls"):
            keep.append(r)
    return keep


def _copy_rows(dst, table: str, rows: list[sqlite3.Row]) -> int:
    if not rows:
        return 0
    cols = list(rows[0].keys())
    if table == "webhook_alert_events":
        cols = [c for c in cols if c != "id"]
    sql = f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' for _ in cols)}) ON CONFLICT DO NOTHING"
    n = 0
    for r in rows:
        cur = dst._conn.execute(sql, tuple(r[c] for c in cols))
        n += max(cur.rowcount, 0)
    return n


def copy_runs(source_dir: Path, *, copy_all: bool = False) -> dict[str, int]:
    from backend.orchestrator import llm_client  # noqa: F401  (loads DATABASE_URL from the git-ignored .env)

    dsn = (os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or "").strip()
    if not dsn:
        raise SystemExit("Set DATABASE_URL in .env or the environment (Supabase: the Session pooler connection string).")
    db = Path(source_dir) / "nirnay.db"
    if not db.exists():
        raise SystemExit(f"No nirnay.db in {source_dir}")

    from backend.persistence import ArtifactPersistence

    src = sqlite3.connect(str(db))
    src.row_factory = sqlite3.Row
    with tempfile.TemporaryDirectory() as scratch:
        dst = ArtifactPersistence(Path(scratch))  # connects to Postgres and creates the tables
        if not dst.is_postgres:
            raise SystemExit("DATABASE_URL was not used; refusing to continue.")

        chosen = _select_incidents(src, copy_all)
        ids = [r["incident_id"] for r in chosen]
        counts = {"incidents": _copy_rows(dst, "incidents_state", chosen)}
        for table, key in (("audit_entries", "incident_id"), ("hook_executions", "incident_id"),
                           ("remediation_tickets", "incident_id"), ("team_notifications", "incident_id")):
            rows = [r for iid in ids for r in src.execute(f"SELECT * FROM {table} WHERE {key} = ?", (iid,)).fetchall()]
            counts[table] = _copy_rows(dst, table, rows)
        arts = [r for iid in ids for r in src.execute("SELECT * FROM artifacts WHERE scope_id = ?", (iid,)).fetchall()]
        counts["artifacts"] = _copy_rows(dst, "artifacts", arts)
        vers = [r for a in arts for r in src.execute("SELECT * FROM artifact_versions WHERE artifact_id = ?", (a["artifact_id"],)).fetchall()]
        counts["artifact_versions"] = _copy_rows(dst, "artifact_versions", vers)
        for r in chosen:  # keep the platform-wide incident index in step
            dst._update_incident_index(IncidentRecord.model_validate_json(r["incident_json"]))
        counts["in_postgres_now"] = len(dst.incident_stamps())
    src.close()
    return counts


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="source", default=str(DEFAULT_SOURCE), help="local data folder holding nirnay.db")
    ap.add_argument("--all", action="store_true", help="also copy failed runs and runs made without an LLM")
    args = ap.parse_args()
    counts = copy_runs(Path(args.source), copy_all=args.all)
    print("Copied rows (existing rows are skipped):")
    for k, v in counts.items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    sys.exit(main())
