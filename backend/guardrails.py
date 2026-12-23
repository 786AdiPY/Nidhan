from __future__ import annotations

import hashlib
import re
from typing import Any

from backend.models import ConfidenceBreakdown, EvidenceItem, RCAClaimCheck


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
    "scale",
    "cordon",
    "drain",
    "taint",
    "rollout",
    "exec",
    "create",
    "terminate",
    "reboot",
    "modify",
    "attach",
    "detach",
    "set_iam",
    "put_policy",
    "upsert",
    "kubectl_apply",
    "kubectl_delete",
    "kubectl_patch",
    "kubectl_scale",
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


def enforce_cited_claims(
    claims: list[tuple[str, list[str], str]],
    evidence_ledger: list[EvidenceItem],
) -> tuple[list[RCAClaimCheck], list[str]]:
    """
    Reject any RCA claim lacking valid retrieved EvidenceItem IDs.
    Returns (accepted_grounded_checks, rejected_uncited_claim_texts).
    """
    valid_ids = {item.evidence_id for item in evidence_ledger}
    accepted: list[RCAClaimCheck] = []
    rejected: list[str] = []

    for claim_text, cited_ids, suggested_status in claims:
        verified_ids = [eid for eid in cited_ids if eid in valid_ids]
        if not verified_ids:
            rejected.append(claim_text)
            continue
        accepted.append(
            RCAClaimCheck(
                claim=claim_text,
                cited_evidence_ids=verified_ids,
                grounded=True,
                verification_status=suggested_status,  # type: ignore[arg-type]
            )
        )
    return accepted, rejected


def verify_claims_grounding(
    claims: list[tuple[str, list[str], str]],
    evidence_ledger: list[EvidenceItem],
) -> list[RCAClaimCheck]:
    """Verify claim citations against retrieved EvidenceItem IDs."""
    accepted, _ = enforce_cited_claims(claims, evidence_ledger)
    return accepted


def compute_diagnosis_confidence(
    lead_hypothesis_conf: float,
    evidence_coverage: float,
    conflicting_count: int,
    missing_count: int,
    has_causal_pillar: bool,
    evidence_count: int,
    min_evidence_required: int,
) -> tuple[float, ConfidenceBreakdown]:
    """
    Explicit, deterministic confidence formula grounded in coverage, conflicts, and missing sources:
      raw = 0.45 * lead_hypothesis_conf + 0.45 * evidence_coverage
            - 0.15 * conflicting_count - 0.08 * missing_count
      Capped <= 0.48 when causal evidence is missing or evidence count is below playbook minimum.
    """
    hyp_term = round(0.45 * max(0.0, min(1.0, lead_hypothesis_conf)), 4)
    cov_term = round(0.45 * max(0.0, min(1.0, evidence_coverage)), 4)
    conf_pen = round(0.15 * max(0, conflicting_count), 4)
    miss_pen = round(0.08 * max(0, missing_count), 4)

    score = hyp_term + cov_term - conf_pen - miss_pen
    cap_reason: str | None = None

    if evidence_count < min_evidence_required:
        score = min(score, 0.42)
        cap_reason = f"Capped <= 0.42: retrieved evidence ({evidence_count}) < minimum ({min_evidence_required})"
    elif not has_causal_pillar:
        score = min(score, 0.48)
        cap_reason = "Capped <= 0.48: missing causal trigger source (git/config/cloud/source_data)"
    elif conflicting_count > 0 and evidence_coverage < 0.80:
        score = min(score, 0.50)
        cap_reason = f"Capped <= 0.50: {conflicting_count} conflicting signal(s) with <80% coverage"

    final_score = round(max(0.10, min(0.95, score)), 2)
    breakdown = ConfidenceBreakdown(
        base_hypothesis_score=hyp_term,
        evidence_coverage_term=cov_term,
        conflict_penalty=conf_pen,
        missing_source_penalty=miss_pen,
        cap_applied=cap_reason,
        final_confidence=final_score,
    )
    return final_score, breakdown
