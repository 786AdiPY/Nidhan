from __future__ import annotations

import hashlib
import hmac
import os
import threading
import time
from collections import defaultdict, deque
from typing import Optional

from fastapi import HTTPException, Request


def is_render_production() -> bool:
    return (os.getenv("RENDER") or "").strip().lower() in {"1", "true", "yes"}


def _configured_api_tokens() -> list[str]:
    tokens = []
    for env_name in ("NIRNAY_API_KEY", "NIRNAY_AUTH_TOKEN", "NIRNAY_ADMIN_TOKEN"):
        val = (os.getenv(env_name) or "").strip()
        if val:
            tokens.append(val)
    return tokens


def _configured_admin_tokens() -> list[str]:
    tokens = []
    for env_name in ("NIRNAY_ADMIN_TOKEN", "NIRNAY_API_KEY"):
        val = (os.getenv(env_name) or "").strip()
        if val:
            tokens.append(val)
    return tokens


def _extract_request_token(request: Request) -> str:
    auth = (request.headers.get("authorization") or "").strip()
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return (request.headers.get("x-api-key") or "").strip()


def require_api_auth(request: Request) -> None:
    """
    Enforce Bearer / X-API-Key authentication whenever NIRNAY_API_KEY / NIRNAY_AUTH_TOKEN
    is configured or NIRNAY_REQUIRE_AUTH=true.
    """
    require_flag = (os.getenv("NIRNAY_REQUIRE_AUTH") or "").strip().lower() in {"1", "true", "yes"}
    tokens = _configured_api_tokens()
    if not tokens and not require_flag:
        return
    if not tokens and require_flag:
        raise HTTPException(status_code=503, detail="API authentication required but server token is unconfigured.")
    provided = _extract_request_token(request)
    if not provided or not any(hmac.compare_digest(provided, tok) for tok in tokens):
        raise HTTPException(status_code=401, detail="Unauthorized: valid Bearer token or X-API-Key required.")


def require_admin_auth(request: Request) -> None:
    """
    Protect sensitive mutating routes (API key configuration, config updates, hook/playbook edits,
    and external notification/ticketing triggers).

    In public Render deployments without a configured admin token, blocks unauthenticated server
    mutations unless NIRNAY_ALLOW_UNAUTHENTICATED_ADMIN=true is explicitly set.
    """
    admin_tokens = _configured_admin_tokens()
    if admin_tokens:
        provided = _extract_request_token(request)
        if not provided or not any(hmac.compare_digest(provided, tok) for tok in admin_tokens):
            raise HTTPException(status_code=403, detail="Forbidden: valid admin token required for this operation.")
        return

    if is_render_production() and (os.getenv("NIRNAY_ALLOW_UNAUTHENTICATED_ADMIN") or "").strip().lower() not in {"1", "true", "yes"}:
        raise HTTPException(
            status_code=403,
            detail="Protected administrative route disabled on public deployment without NIRNAY_ADMIN_TOKEN.",
        )


def verify_webhook_signature(request: Request, raw_body: bytes) -> None:
    """
    Verify webhook HMAC-SHA256 signature (`X-Nirnay-Signature` or `X-Hub-Signature-256`) or
    shared secret (`X-Webhook-Token`) when NIRNAY_WEBHOOK_SECRET is configured (or on Render prod).
    """
    secret = (os.getenv("NIRNAY_WEBHOOK_SECRET") or "").strip()
    if not secret:
        if is_render_production() and (os.getenv("NIRNAY_ALLOW_UNSIGNED_WEBHOOKS") or "").strip().lower() not in {"1", "true", "yes"}:
            raise HTTPException(status_code=401, detail="Webhook signature verification required in production.")
        return

    token_hdr = (request.headers.get("x-webhook-token") or "").strip()
    if token_hdr and hmac.compare_digest(token_hdr, secret):
        return

    sig_hdr = (
        request.headers.get("x-nirnay-signature")
        or request.headers.get("x-hub-signature-256")
        or ""
    ).strip()
    if not sig_hdr:
        raise HTTPException(status_code=401, detail="Missing webhook signature header.")

    expected_hex = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    provided_hex = sig_hdr.split("=", 1)[1].strip() if sig_hdr.lower().startswith("sha256=") else sig_hdr
    if not hmac.compare_digest(provided_hex.lower(), expected_hex.lower()):
        raise HTTPException(status_code=401, detail="Invalid webhook signature.")


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter for ingestion & evaluation routes."""

    def __init__(self, default_limit_per_min: int = 120) -> None:
        self._default_limit = default_limit_per_min
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, request: Request, *, bucket: str = "default") -> None:
        limit_env = (os.getenv("NIRNAY_RATE_LIMIT_PER_MIN") or "").strip()
        limit = int(limit_env) if limit_env.isdigit() and int(limit_env) > 0 else self._default_limit
        client_ip = request.client.host if request.client else "unknown"
        key = f"{bucket}:{client_ip}"
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            q = self._hits[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit:
                raise HTTPException(status_code=429, detail=f"Rate limit exceeded ({limit} requests/min).")
            q.append(now)


def enforce_payload_size(raw_body: bytes, max_bytes: Optional[int] = None) -> None:
    cap = max_bytes or int(os.getenv("NIRNAY_MAX_INGEST_BYTES") or 2_000_000)
    if len(raw_body) > cap:
        raise HTTPException(status_code=413, detail=f"Request payload exceeds limit ({len(raw_body)} > {cap} bytes).")


rate_limiter = SlidingWindowRateLimiter()
