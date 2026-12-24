"""Postgres (Supabase) connection that speaks the small SQLite dialect ``ArtifactPersistence`` uses.

``persistence.py`` writes plain SQL with ``?`` placeholders, ``INSERT OR REPLACE`` and dict-style rows. This
adapter keeps that code unchanged: it rewrites those few constructs for Postgres, returns rows that support
``row["column"]``, and reconnects once if the pooler dropped an idle connection. Nothing here is
specific to an incident or a table beyond the primary-key map used to turn ``INSERT OR REPLACE`` into an upsert.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

# Primary key of each table that persistence.py writes with INSERT OR REPLACE.
_PRIMARY_KEYS = {
    "audit_entries": ("audit_id",),
    "evaluations": ("eval_id",),
    "remediation_tickets": ("ticket_id",),
    "team_notifications": ("notification_id",),
    "hook_policies": ("rule_id",),
    "hook_executions": ("execution_id",),
    "platform_kv": ("key",),
}

_INSERT_OR_REPLACE = re.compile(
    r"INSERT\s+OR\s+REPLACE\s+INTO\s+(\w+)\s*\(([^)]*)\)\s*(VALUES\s*\(.*\))\s*$", re.IGNORECASE | re.DOTALL
)

POSTGRES_SCHEMA = """
CREATE TABLE IF NOT EXISTS incidents_state (
    incident_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    severity TEXT NOT NULL,
    source_bundle_id TEXT,
    bundle_json TEXT NOT NULL,
    incident_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts (
    artifact_id TEXT PRIMARY KEY,
    scope_id TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    current_version INTEGER NOT NULL DEFAULT 1,
    last_edited_by TEXT NOT NULL DEFAULT 'agent',
    content_markdown TEXT NOT NULL DEFAULT '',
    content_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (scope_id, category, title)
);
CREATE TABLE IF NOT EXISTS artifact_versions (
    version_id TEXT PRIMARY KEY,
    artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    version_number INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'agent',
    content_markdown TEXT NOT NULL DEFAULT '',
    content_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS webhook_alert_events (
    id BIGSERIAL PRIMARY KEY,
    event_id TEXT NOT NULL,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    dedupe_key TEXT NOT NULL,
    state TEXT NOT NULL,
    title TEXT NOT NULL,
    service TEXT NOT NULL,
    severity TEXT NOT NULL,
    cloud_provider TEXT NOT NULL,
    account_or_project TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '',
    resource_id TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL,
    incident_id TEXT,
    occurred_at TEXT NOT NULL,
    received_at TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    payload_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE (source, dedupe_key)
);
CREATE TABLE IF NOT EXISTS remediation_tickets (
    ticket_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL,
    system TEXT NOT NULL,
    project_key TEXT NOT NULL,
    priority TEXT NOT NULL,
    status TEXT NOT NULL,
    summary TEXT NOT NULL,
    record_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_notifications (
    notification_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    channel TEXT NOT NULL,
    record_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hook_policies (
    rule_id TEXT PRIMARY KEY,
    hook_type TEXT NOT NULL,
    priority INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    rule_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hook_executions (
    execution_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL,
    rule_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    record_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_entries (
    audit_id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    incident_id TEXT NOT NULL,
    category TEXT NOT NULL,
    entry_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS evaluations (
    eval_id TEXT PRIMARY KEY,
    evaluated_at TEXT NOT NULL,
    eval_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS platform_kv (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


def translate_sql(sql: str) -> str:
    """Rewrite the SQLite constructs persistence.py uses into Postgres SQL."""
    m = _INSERT_OR_REPLACE.search(sql.strip())
    if m:
        table, cols, values = m.group(1), m.group(2), m.group(3)
        pk = _PRIMARY_KEYS.get(table)
        if not pk:
            raise ValueError(f"INSERT OR REPLACE into '{table}' has no primary key registered in pg_compat")
        names = [c.strip() for c in cols.split(",")]
        updates = ", ".join(f"{c} = EXCLUDED.{c}" for c in names if c not in pk)
        sql = f"INSERT INTO {table} ({cols}) {values} ON CONFLICT ({', '.join(pk)}) DO UPDATE SET {updates}"
    return sql.replace("?", "%s")


_DSN = re.compile(r"^(?P<scheme>postgres(?:ql)?://)(?P<user>[^:@/]+):(?P<pw>.*)@(?P<rest>[^@/?]+(?:[/?].*)?)$", re.DOTALL)
_ALREADY_ENCODED = re.compile(r"(?:[A-Za-z0-9\-._~!$&'()*+,;=]|%[0-9A-Fa-f]{2})*")


def normalize_dsn(dsn: str) -> str:
    """Percent-encode a raw password (one containing ? # / % + @ ...) so the URL parses. Already-valid strings pass through."""
    dsn = dsn.strip()
    m = _DSN.match(dsn)
    if not m or _ALREADY_ENCODED.fullmatch(m.group("pw")):
        return dsn
    from urllib.parse import quote

    return f"{m.group('scheme')}{m.group('user')}:{quote(m.group('pw'), safe='')}@{m.group('rest')}"


def redacted_label(dsn: str) -> str:
    """host/database of a connection string, with no user or password, for logs and status screens."""
    p = urlsplit(normalize_dsn(dsn))
    return f"postgres://{p.hostname or 'unknown'}{p.path or ''}"


class _Cursor:
    def __init__(self, owner: "PgConnection") -> None:
        self._owner = owner
        self._cur = owner._conn.cursor()

    def execute(self, sql: str, params: Any = ()) -> "_Cursor":
        import psycopg

        stmt, args = translate_sql(sql), tuple(params)
        try:
            self._cur.execute(stmt, args)
        except psycopg.OperationalError:
            # The pooler or server closed an idle connection: reconnect once and retry on a fresh cursor.
            self._owner._connect()
            self._cur = self._owner._conn.cursor()
            self._cur.execute(stmt, args)
        return self

    def fetchone(self) -> Any:
        return self._cur.fetchone() if self._cur.description else None

    def fetchall(self) -> list[Any]:
        return list(self._cur.fetchall()) if self._cur.description else []

    @property
    def rowcount(self) -> int:
        return self._cur.rowcount


class PgConnection:
    """Minimal sqlite3-style connection over psycopg 3: ``execute``, ``cursor``, ``commit``."""

    def __init__(self, dsn: str) -> None:
        self.dsn = dsn
        self._conn: Any = None
        self._connect()

    def _connect(self) -> None:
        try:
            import psycopg
            from psycopg.rows import dict_row
        except ImportError as exc:  # pragma: no cover - exercised only when the driver is missing
            raise RuntimeError(
                "DATABASE_URL is set but psycopg is not installed. Add `psycopg[binary]` to the environment."
            ) from exc
        # autocommit: every statement is durable at once and no idle transaction is held open on the pooler.
        # prepare_threshold=None: Supabase's transaction pooler does not support server-side prepared statements.
        try:
            self._conn = psycopg.connect(normalize_dsn(self.dsn), autocommit=True, row_factory=dict_row, prepare_threshold=None, connect_timeout=15)
        except psycopg.ProgrammingError:
            # psycopg quotes the offending part of the string, which can be the password. Say nothing about it.
            raise RuntimeError("DATABASE_URL could not be parsed. Expected postgresql://USER:PASSWORD@HOST:PORT/DATABASE.") from None

    def cursor(self) -> _Cursor:
        return _Cursor(self)

    def execute(self, sql: str, params: Any = ()) -> _Cursor:
        return self.cursor().execute(sql, params)

    def executescript(self, script: str) -> None:
        for stmt in (s.strip() for s in script.split(";")):
            if stmt:
                self._conn.execute(stmt)

    def commit(self) -> None:  # autocommit: nothing pending
        return None

    def close(self) -> None:
        try:
            self._conn.close()
        except Exception:
            pass
