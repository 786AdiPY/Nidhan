"""Plain-language reasons for a failed investigation, safe to show (credentials redacted, length capped)."""
from __future__ import annotations

import json
from typing import Any

from backend.guardrails import redact_sensitive_text


def _clean(text: str, limit: int = 300) -> str:
    out, _, _ = redact_sensitive_text(" ".join(str(text).split()), enabled=True)
    return out if len(out) <= limit else out[: limit - 1] + "…"


def explain_failure(exc: BaseException) -> str:
    """One sentence a user can act on: what failed and, where we know it, what to do about it."""
    name = type(exc).__name__
    if name in {"LLMUnavailableError", "NotAnIncidentError"}:
        return _clean(str(exc), 400)
    if isinstance(exc, json.JSONDecodeError):
        return f"The input is not valid JSON (line {exc.lineno}, column {exc.colno}: {exc.msg}). Fix the file and try again."
    if isinstance(exc, UnicodeDecodeError):
        return "The input is not a text file NIRNAY can read (it looks binary). Upload JSON, YAML, CSV, logs, a diff or a .zip of them."
    if isinstance(exc, FileNotFoundError):
        return f"A file could not be found: {_clean(getattr(exc, 'filename', '') or exc)}."
    if isinstance(exc, PermissionError):
        return f"NIRNAY is not allowed to read or write a file: {_clean(getattr(exc, 'filename', '') or exc)}."
    if name == "ValidationError":  # pydantic: a field had the wrong shape
        errs: list[Any] = exc.errors() if hasattr(exc, "errors") else []  # type: ignore[attr-defined]
        parts = [f"{'.'.join(str(p) for p in e.get('loc', ()))}: {e.get('msg', '')}" for e in errs[:3]]
        return _clean("The incident data has fields in an unexpected format (" + "; ".join(parts) + ").")
    if name in {"OperationalError", "InterfaceError", "DatabaseError"} or "psycopg" in type(exc).__module__:
        return _clean(f"The incident store could not be reached or written ({name}: {exc}). Check the database settings and try again.")
    if isinstance(exc, MemoryError):
        return "The input is too large to process in memory. Split it into smaller files and try again."
    if isinstance(exc, TimeoutError):
        return "A step took too long and was stopped. Try again; if it keeps happening, the input may be too large."
    detail = str(exc).strip()
    return _clean(f"Internal error ({name}{': ' + detail if detail else ''}). This is a NIRNAY bug, not a problem with your input; nothing was changed.")
