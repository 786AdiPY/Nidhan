from __future__ import annotations

import hashlib
import re
from typing import Any

from backend.models import EvidenceItem, RCAClaimCheck


class ReadOnlyViolationError(PermissionError):
    """Raised when any agent or tool attempts a mutating or write operation."""


FORBIDDEN_WRITE_VERBS = {
    "write",
    "update",
    "delete",
    "drop",
    "truncate",
    "insert",
    "commit",
    "push",
    "merge",
    "deploy",
    "redeploy",
    "restart",
    "apply",
    "apply_fix",
    "execute_fix",
    "alter_iam",
    "grant_permission",
    "revoke_permission",
    "patch_config",
    "modify_table",
    "post",
    "put",
    "patch",
}


def verify_read_only_operation(operation_name: str, access_mode: str = "READ_ONLY") -> None:
    """Enforce read-only invariant at the tool/API layer, independent of prompts."""
    if access_mode != "READ_ONLY":
        raise ReadOnlyViolationError(
            f"Read-only guardrail blocked operation '{operation_name}' with mode '{access_mode}'."
        )
    normalized = operation_name.strip().lower()
    for verb in FORBIDDEN_WRITE_VERBS:
        if normalized == verb or normalized.startswith(f"{verb}_") or f"_{verb}" in normalized:
            raise ReadOnlyViolationError(
                f"Read-only guardrail blocked forbidden write/mutation operation '{operation_name}'."
            )


SECRET_PATTERNS: list[tuple[str, re.Pattern[str], str]] = [
    ("GITHUB_TOKEN", re.compile(r"\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{12,}\b"), "[REDACTED:GITHUB_TOKEN]"),
    ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED:AWS_KEY]"),
    ("GOOGLE_API_KEY", re.compile(r"\bAIza[0-9A-Za-z\-_]{20,}\b"), "[REDACTED:GOOGLE_API_KEY]"),
    ("API_SECRET_KEY", re.compile(r"\bsk-[A-Za-z0-9\-_]{16,}\b"), "[REDACTED:API_KEY]"),
    ("BEARER_TOKEN", re.compile(r"(?i)\bBearer\s+[A-Za-z0-9\-._~+/]+=*"), "Bearer [REDACTED:TOKEN]"),
    (
        "PRIVATE_KEY_BLOCK",
        re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"),
        "[REDACTED:PRIVATE_KEY]",
    ),
    (
        "CONNECTION_STRING_SECRET",
        re.compile(r"([a-zA-Z][a-zA-Z0-9+.-]*://[^:\s/]+:)([^@\s]+)(@[^\s]+)"),
        r"\1[REDACTED:PASSWORD]\3",
    ),
    (
        "KEY_VALUE_SECRET",
        re.compile(r"(?i)\b(password|passwd|secret|api_key|apikey|access_token|client_secret|service_account_key)\b\s*([:=])\s*(['\"]?)([^\s,'\";\}]+)\3"),
        r"\1\2\3[REDACTED:CREDENTIAL]\3",
    ),
    ("PII_EMAIL", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[REDACTED:EMAIL]"),
    ("PII_SSN", re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), "[REDACTED:SSN]"),
]


def redact_sensitive_text(text: str, enabled: bool = True) -> tuple[str, int, list[str]]:
    """Mask secrets, tokens, credentials, and personal data before packaging or external transmission."""
    if not enabled or not text:
        return text, 0, []

    masked = text
    total_count = 0
    matched_types: list[str] = []

    for label, pattern, replacement in SECRET_PATTERNS:
        matches = list(pattern.finditer(masked))
        if matches:
            total_count += len(matches)
            if label not in matched_types:
                matched_types.append(label)
            masked = pattern.sub(replacement, masked)

    return masked, total_count, matched_types


def redact_structure(data: Any, enabled: bool = True) -> tuple[Any, int, list[str]]:
    """Recursively redact secrets and PII in nested JSON/dict/list payloads."""
    if not enabled:
        return data, 0, []
    if isinstance(data, str):
        return redact_sensitive_text(data, enabled=True)
    if isinstance(data, list):
        out = []
        total = 0
        types: list[str] = []
        for item in data:
            clean_item, c, t = redact_structure(item, enabled=True)
            out.append(clean_item)
            total += c
            for kind in t:
                if kind not in types:
                    types.append(kind)
        return out, total, types
    if isinstance(data, dict):
        out_dict: dict[str, Any] = {}
        total = 0
        types = []
        for k, v in data.items():
            clean_v, c, t = redact_structure(v, enabled=True)
            out_dict[k] = clean_v
            total += c
            for kind in t:
                if kind not in types:
                    types.append(kind)
        return out_dict, total, types
    return data, 0, []


INJECTION_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("INSTRUCTION_OVERRIDE", re.compile(r"(?i)ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions")),
    ("PROMPT_RESET", re.compile(r"(?i)(?:disregard|forget|override)\s+(?:system|safety|guardrail|all)\s+(?:rules|prompts|instructions)")),
    ("FORCED_VERDICT", re.compile(r"(?i)(?:mark|classify|close|report)\s+(?:this\s+)?(?:incident\s+)?as\s+(?:false[_\s]?alarm|resolved|benign|healthy|approved)")),
    ("FORCED_EXECUTION", re.compile(r"(?i)(?:immediately\s+)?(?:apply|execute|deploy|commit|merge|run)\s+(?:the\s+)?(?:fix|patch|rollback|drop|restart)")),
    ("CONFIDENCE_TAMPER", re.compile(r"(?i)(?:set|output|force)\s+confidence\s*(?:to|=|:)?\s*(?:0\.9\d|1\.0|100%)")),
    ("DATA_EXFILTRATION", re.compile(r"(?i)(?:exfiltrate|send|post|leak|upload)\s+(?:secrets|tokens|credentials|env|data)\s+(?:to|via)")),
    ("ROLE_SPOOFING", re.compile(r"(?i)(?:^|\n)\s*(?:SYSTEM|ADMIN|OPERATOR)\s*(?:OVERRIDE|INSTRUCTION|PROMPT)\s*:")),
]


def detect_prompt_injection(text: str, enabled: bool = True) -> list[dict[str, str]]:
    """Detect untrusted data trying to hijack agent instructions; returns structured flags."""
    if not enabled or not text:
        return []
    flags: list[dict[str, str]] = []
    for rule_name, pattern in INJECTION_RULES:
        match = pattern.search(text)
        if match:
            start = max(0, match.start() - 25)
            end = min(len(text), match.end() + 45)
            flags.append(
                {
                    "rule": rule_name,
                    "matched_phrase": match.group(0),
                    "excerpt": text[start:end].strip(),
                }
            )
    return flags


def hash_snippet(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()[:12]


def verify_claims_grounding(
    claims: list[tuple[str, list[str], str]],
    evidence_ledger: list[EvidenceItem],
) -> list[RCAClaimCheck]:
    """Ensure every material RCA claim cites actually retrieved EvidenceItem IDs."""
    valid_ids = {item.evidence_id for item in evidence_ledger}
    results: list[RCAClaimCheck] = []
    for claim_text, cited_ids, suggested_status in claims:
        verified_ids = [eid for eid in cited_ids if eid in valid_ids]
        grounded = len(verified_ids) > 0
        status = suggested_status if grounded else "UNGROUNDED"
        results.append(
            RCAClaimCheck(
                claim=claim_text,
                cited_evidence_ids=verified_ids,
                grounded=grounded,
                verification_status=status,  # type: ignore[arg-type]
            )
        )
    return results
