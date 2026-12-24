"""
Deterministic parsing of semi-structured incident text (on-call tickets, chat excerpts, raw logs).

Turns lines like
    22 Dec 02:00:03 inventory_loader ERROR 390100: Incorrect username or password was specified.
    2026-12-21T03:10:00Z ERROR load_orders try=1 killed: execution_timeout 600s exceeded
    22 Dec 01:00:12 secrets-bot: rotated password for user svc_loader
into (timestamp, component, level, message) so the original wording, time and source are preserved, and pulls
explicit statements out of prose: dependency chains ("A feeds B, which feeds C", "A -> B") and Kubernetes secret
facts ("reads its password from k8s secret "loader-creds", last updated 14 Oct").

Nothing here infers causes. It only extracts what the text literally says.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Optional

LEVELS = ("CRITICAL", "FATAL", "ERROR", "WARNING", "WARN", "INFO", "DEBUG", "TRACE")
_LVL = "|".join(LEVELS)
_IDENT = r"[A-Za-z_][\w.\-/]*"

_MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}

_ISO_LINE = re.compile(
    r"^(?P<ts>\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(?P<rest>.*)$"
)
_DMY_LINE = re.compile(
    r"^(?P<d>\d{1,2})\s+(?P<mon>[A-Za-z]{3,9})\.?(?:\s+(?P<y>\d{4}))?[ ,]+(?P<time>\d{2}:\d{2}(?::\d{2})?)\s+(?P<rest>.*)$"
)
_LEVEL_FIRST = re.compile(rf"^\[?(?P<lvl>{_LVL})\]?:?\s+\[?(?P<comp>{_IDENT})\]?:?\s+(?P<msg>.*)$", re.I)
_COMP_FIRST = re.compile(rf"^\[?(?P<comp>{_IDENT})\]?\s+\[?(?P<lvl>{_LVL})\]?:?\s+(?P<msg>.*)$", re.I)
_COMP_COLON = re.compile(rf"^(?P<comp>{_IDENT}(?:\s[A-Za-z]+)?):\s+(?P<msg>.*)$")
_YEAR_HINT = re.compile(r"\b(20\d{2})[-/]\d{1,2}[-/]\d{1,2}\b")

_ERROR_WORDS = ("ERROR", "EXCEPTION", "TRACEBACK", "FAILED", "DENIED", "REFUSED", "TIMEOUT", "INCORRECT", "UNAUTHORIZED")


@dataclass
class ParsedLine:
    timestamp: str  # ISO-8601 (UTC assumed when the source gives no offset)
    component: str
    level: str
    message: str
    raw: str


def year_hint(text: str, default: int) -> int:
    m = _YEAR_HINT.search(text)
    return int(m.group(1)) if m else default


_CRIT_RE = re.compile(r"\b(CRITICAL|FATAL|OOMKILLED|PANIC)\b", re.I)
_ERR_RE = re.compile(
    r"\b(ERRORS?|EXCEPTIONS?|TRACEBACK|FAILED|FAILURE|DENIED|REFUSED|TIMEOUT|TIMED OUT|INCORRECT|UNAUTHORIZED|FORBIDDEN)\b"
    r"|\b(?:HTTP|STATUS|CODE|RESPONSE)[\s=:/]*(?:5\d\d|40[13]|429)\b|\b(?:5\d\d|40[13]|429)\s+(?:ERROR|UNAUTHORI[SZ]ED|FORBIDDEN|TOO MANY|INTERNAL|BAD GATEWAY|SERVICE UNAVAILABLE)\b",
    re.I,
)
_WARN_RE = re.compile(r"\bWARN(ING)?\b", re.I)


def infer_level(text: str) -> str:
    """Level from explicit words/codes only: numbers inside data (budget=125000) are not HTTP 500s."""
    if _CRIT_RE.search(text):
        return "CRITICAL"
    if _ERR_RE.search(text):
        return "ERROR"
    if _WARN_RE.search(text):
        return "WARN"
    return "INFO"


def _norm_level(lvl: str) -> str:
    lvl = lvl.upper()
    return {"WARNING": "WARN", "FATAL": "CRITICAL"}.get(lvl, lvl)


def _iso(ts: str) -> str:
    ts = ts.strip().replace(" ", "T")
    if len(ts) == 16:  # YYYY-MM-DDTHH:MM
        ts += ":00"
    if not re.search(r"(Z|[+-]\d{2}:?\d{2})$", ts):
        ts += "Z"
    return ts


def _split_rest(rest: str) -> Optional[tuple[str, str, str]]:
    """-> (component, level, message) or None when no component can be identified."""
    rest = rest.strip()
    m = _LEVEL_FIRST.match(rest)
    if m and m.group("comp").upper() not in LEVELS:
        return m.group("comp"), _norm_level(m.group("lvl")), m.group("msg").strip()
    m = _COMP_FIRST.match(rest)
    if m and m.group("comp").upper() not in LEVELS:
        return m.group("comp"), _norm_level(m.group("lvl")), m.group("msg").strip()
    m = _COMP_COLON.match(rest)
    if m:
        comp = re.sub(r"\s+", "_", m.group("comp").strip())
        msg = m.group("msg").strip()
        return comp, infer_level(msg), msg
    return None


def parse_log_line(line: str, default_year: int) -> Optional[ParsedLine]:
    """Parse one timestamped log/chat line. Returns None if it has no recognisable timestamp + component."""
    raw = line.strip()
    m = _ISO_LINE.match(raw)
    if m:
        ts, rest = _iso(m.group("ts")), m.group("rest")
    else:
        m = _DMY_LINE.match(raw)
        if not m:
            return None
        mon = _MONTHS.get(m.group("mon")[:3].lower())
        if not mon:
            return None
        t = m.group("time")
        t = t if len(t) == 8 else t + ":00"
        ts = f"{int(m.group('y') or default_year):04d}-{mon:02d}-{int(m.group('d')):02d}T{t}Z"
        rest = m.group("rest")
    parts = _split_rest(rest)
    if not parts:
        return None
    comp, lvl, msg = parts
    return ParsedLine(timestamp=ts, component=comp, level=lvl, message=msg, raw=raw)


def is_ticket_header(line: str) -> Optional[str]:
    """'2026-12-22 06:30 UTC, from on-call chat:' -> ISO timestamp (the header introduces the next line)."""
    m = _ISO_LINE.match(line.strip())
    if m and re.match(r"^(UTC|GMT)?\s*,?\s*(from|via|reported|ticket)\b.*:\s*$", m.group("rest"), re.I):
        return _iso(m.group("ts"))
    return None


# ---------------------------------------------------------------- explicit statements in prose

_FEEDS = re.compile(rf"\b({_IDENT})\s+feeds\s+({_IDENT})((?:\s*,?\s*(?:which|and|then)\s+feeds\s+{_IDENT})*)", re.I)
_ARROW = re.compile(rf"{_IDENT}(?:\s*(?:->|→|=>)\s*{_IDENT})+")
_DEPENDS = re.compile(rf"\b({_IDENT})\s+depends\s+on\s+({_IDENT})", re.I)


def extract_lineage(text: str) -> list[tuple[str, str]]:
    """Dependency edges the text states explicitly, in order. 'A feeds B, which feeds C' -> [(A,B),(B,C)]."""
    edges: list[tuple[str, str]] = []

    def add(u: str, d: str) -> None:
        u, d = u.strip(".,;:"), d.strip(".,;:")
        if u and d and u.lower() != d.lower() and (u, d) not in edges:
            edges.append((u, d))

    for m in _FEEDS.finditer(text):
        chain = [m.group(1), m.group(2)] + re.findall(rf"feeds\s+({_IDENT})", m.group(3) or "", re.I)
        for a, b in zip(chain, chain[1:]):
            add(a, b)
    for m in _ARROW.finditer(text):
        chain = re.split(r"\s*(?:->|→|=>)\s*", m.group(0))
        for a, b in zip(chain, chain[1:]):
            add(a, b)
    for m in _DEPENDS.finditer(text):
        add(m.group(2), m.group(1))
    return edges


_SECRET = re.compile(
    r"(?:k8s|kubernetes)\s+secret\s+[\"'“]?(?P<name>[\w\-./]+)[\"'”]?(?P<tail>[^\n]*)", re.I
)
_UPDATED = re.compile(r"last\s+(?:updated|rotated|modified)\s+(?P<d>\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{4})?|\d{4}-\d{2}-\d{2})", re.I)
_SUBJECT = re.compile(rf"^\s*(?P<subj>{_IDENT})\s+(?:reads|uses|loads|mounts|pulls|gets)\b", re.I)


@dataclass
class SecretFact:
    secret: str
    last_updated: str  # as written, e.g. "14 Oct"
    last_updated_iso: str  # ISO date at 00:00Z, using the year hint
    subject: str  # the word naming the consumer, e.g. "Loader"
    sentence: str


def extract_secret_fact(text: str, default_year: int) -> Optional[SecretFact]:
    m = _SECRET.search(text)
    if not m:
        return None
    u = _UPDATED.search(text)
    if not u:
        return None
    when = u.group("d").strip()
    iso = when
    dm = re.match(r"(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?$", when)
    if dm and _MONTHS.get(dm.group(2)[:3].lower()):
        iso = f"{int(dm.group(3) or default_year):04d}-{_MONTHS[dm.group(2)[:3].lower()]:02d}-{int(dm.group(1)):02d}T00:00:00Z"
    elif re.match(r"\d{4}-\d{2}-\d{2}$", when):
        iso = when + "T00:00:00Z"
    s = _SUBJECT.match(text)
    return SecretFact(m.group("name"), when, iso, s.group("subj") if s else "", text.strip())


# ---------------------------------------------------------------- component resolution

def resolve_component(word: str, known: list[str]) -> str:
    """Map a loose mention ('Loader', 'inventory table') onto a known component name; '' if ambiguous/unknown."""
    w = re.sub(r"[\s\-]+", "_", word.strip().lower())
    if not w:
        return ""
    for k in known:
        if k.lower() == w:
            return k
    hits = [k for k in known if w in k.lower().replace("-", "_").split("_") or k.lower().endswith(w)]
    return hits[0] if len(set(hits)) == 1 else ""


def mention_component(text: str, known: list[str]) -> str:
    """First known component mentioned in `text` (as identifier or 'two words')."""
    best, best_pos = "", len(text) + 1
    low = text.lower()
    for k in known:
        for variant in {k.lower(), k.lower().replace("_", " "), k.lower().replace("-", " ")}:
            pos = low.find(variant)
            if pos != -1 and pos < best_pos:
                best, best_pos = k, pos
    return best


def dominant_error_component(entries: list[tuple[str, str]]) -> str:
    """entries = (component, level). Component with the most ERROR/CRITICAL lines; ties -> earliest."""
    counts: Counter[str] = Counter()
    order: dict[str, int] = {}
    for i, (comp, lvl) in enumerate(entries):
        if not comp or comp == "unknown":
            continue
        order.setdefault(comp, i)
        if lvl in {"ERROR", "CRITICAL"}:
            counts[comp] += 1
    if not counts:
        return ""
    top = max(counts.values())
    return min((c for c, n in counts.items() if n == top), key=lambda c: order[c])
