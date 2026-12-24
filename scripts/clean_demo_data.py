"""Delete demo/test incidents and everything attached to them; keep real runs (INC-YYYYMMDD-XXXXXX).

Stop the web server first (it keeps writing to the database).   Usage: python scripts/clean_demo_data.py [data_dir]
"""
import os
import re
import sqlite3
import sys
from pathlib import Path

data_dir = Path(sys.argv[1] if len(sys.argv) > 1 else os.getenv("NIRNAY_DATA_DIR") or ".platform_data")
db = data_dir / "nirnay.db"
if not db.exists():
    sys.exit(f"No database at {db}")

c = sqlite3.connect(db, timeout=60)
ids = [r[0] for r in c.execute("SELECT incident_id FROM incidents_state")]
keep = [i for i in ids if re.fullmatch(r"INC-\d{8}-[0-9A-F]{6}", i)]
print(f"{len(ids)} incidents stored; keeping {len(keep)} real run(s), deleting {len(ids) - len(keep)}")
ph = ",".join("?" * len(keep)) or "''"
per_incident = [
    "incidents_state", "remediation_tickets", "team_notifications", "hook_executions", "audit_entries", "incidents",
    "evidence", "evidence_chunks", "components", "dependencies", "hypotheses", "hypothesis_evidence",
    "investigation_state", "agent_events", "rca_reports", "remediation_proposals", "approval_records",
    "audit_records", "nirnay_workflow_checkpoints",
]
for t in per_incident:
    c.execute(f"DELETE FROM {t} WHERE incident_id NOT IN ({ph})", keep)
c.execute(f"DELETE FROM artifacts WHERE scope_id LIKE 'INC-%' AND scope_id NOT IN ({ph})", keep)
c.execute("DELETE FROM artifacts WHERE category = 'incident_index'")  # rebuilt automatically from what remains
c.execute("DELETE FROM artifact_versions WHERE artifact_id NOT IN (SELECT artifact_id FROM artifacts)")
c.execute("DELETE FROM webhook_alert_events")
c.execute("DELETE FROM evaluations")
c.commit()
c.execute("VACUUM")
c.execute("PRAGMA wal_checkpoint(TRUNCATE)")  # WAL mode: fold the vacuumed file back so the size really drops
print(f"Done. {db} is now {db.stat().st_size / 1e6:.1f} MB.")
