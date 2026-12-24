from __future__ import annotations

import re

import time
from typing import Any, Callable

from backend.guardrails import (
    ReadOnlyViolationError,
    detect_prompt_injection,
    hash_snippet,
    redact_sensitive_text,
    verify_read_only_operation,
)
from backend.models import EvidenceItem, PlatformConfig, ToolCallRecord, utc_now_iso


def _num(v: Any) -> str:
    try:
        f = float(v)
        return str(int(f)) if f.is_integer() else f"{f:g}"
    except (TypeError, ValueError):
        return str(v)


def _metric_title(comp: str, name: str, val: Any, base: Any, unit: str) -> str:
    """Show the numbers in the ledger title ("dataflow_stream workers 2 vs 20"), not just the metric name."""
    if val is None:
        return f"Metric {name} on {comp}"
    u = f" {unit}" if unit and unit not in {"count", "none"} else ""
    if base is None or str(base).strip() == "":
        return f"{comp} {name} {_num(val)}{u}"
    return f"{comp} {name} {_num(val)} vs {_num(base)}{u} (baseline)"


class ReadOnlyToolkit:
    """
    Executes strictly READ-ONLY investigation tools against normalized incident bundles
    and prior incident history. Any attempted mutation throws ReadOnlyViolationError
    and logs a blocked write record.
    """

    ALLOWED_TOOLS = {
        "query_logs",
        "fetch_metrics",
        "inspect_pipeline_metadata",
        "read_git_diff",
        "fetch_config_history",
        "trace_lineage",
        "check_cloud_status",
        "inspect_source_data",
        "search_prior_incidents",
        "inspect_tickets",
        "inspect_k8s_telemetry",
        "analyze_k8s_config",
        "search_investigation_memory",
        "search_evidence",
    }

    def __init__(
        self,
        bundle: dict[str, Any],
        prior_incidents: list[dict[str, Any]],
        config: PlatformConfig,
        on_guardrail_event: Callable[[str, dict[str, Any]], None] | None = None,
        connectors: list[Any] | None = None,
        persistence: Any = None,
        hook_engine: Any = None,
        incident_id: str = "PLATFORM",
        discovery: Any = None,
    ) -> None:
        self.connectors = connectors or []
        self.persistence = persistence
        self.hook_engine = hook_engine
        self.incident_id = incident_id
        self.discovery = discovery
        self._extra_ev_seq = 90
        self.bundle = bundle
        self.prior_incidents = prior_incidents
        self.config = config
        self.on_guardrail_event = on_guardrail_event
        self._ev_counter = 0
        self._call_counter = 0
        self.write_attempts_blocked = 0
        self.total_redactions = 0
        self.redacted_types: list[str] = []
        self.injection_details: list[dict[str, Any]] = []

    def _bundle_components(self) -> set[str]:
        b = self.bundle
        names: set[str] = set()
        for a in b.get("alerts") or []:
            names.add(str(a.get("component", "")))
        for d in [*((b.get("metadata") or {}).get("dependencies") or []), *(b.get("dependencies") or [])]:
            if isinstance(d, dict):
                names.update({str(d.get("upstream", "")), str(d.get("downstream", ""))})
        for src in ("logs", "metrics"):
            for r in b.get(src) or []:
                if isinstance(r, dict):
                    names.add(str(r.get("component", "")))
        for r in b.get("execution_history") or []:
            if isinstance(r, dict):
                names.update({str(r.get(k, "")) for k in ("job", "job_name", "component", "dag_id", "task", "pipeline")})
        return {n.strip().lower() for n in names if n and len(n.strip()) > 2 and n.strip().lower() not in {"unknown", "none"}}

    def _memory_relevant(self, prior_title: str, prior_text: str) -> bool:
        """Memory is only a hint, and only when it is about the same system: it must name one of this incident's
        components. Earlier runs of this same incident (same or near-identical title) are never recalled."""
        this = str(self.bundle.get("title", "")).strip().lower()
        other = str(prior_title or "").strip().lower()
        if other == this:
            return False
        a, b = set(re.findall(r"[a-z0-9_]{3,}", this)), set(re.findall(r"[a-z0-9_]{3,}", other))
        if a and b and len(a & b) / len(a | b) >= 0.7:
            return False
        hay = f"{prior_title} {prior_text}".lower()
        return any(re.search(rf"(?<![a-z0-9_]){re.escape(c)}(?![a-z0-9_])", hay) for c in self._bundle_components())

    def _next_ev_id(self) -> str:
        self._ev_counter += 1
        return f"EV-{self._ev_counter:03d}"

    def _next_call_id(self) -> str:
        self._call_counter += 1
        return f"TC-{self._call_counter:03d}"

    def _sanitize_and_wrap(
        self,
        source_type: str,
        source_ref: str,
        timestamp: str,
        title: str,
        raw_content: str,
        component: str,
        relevance: float,
        source_locator: dict[str, Any] | None = None,
    ) -> EvidenceItem:
        clean_text, r_count, r_types = redact_sensitive_text(
            raw_content, enabled=self.config.enable_secret_redaction
        )
        clean_title, t_count, t_types = redact_sensitive_text(
            title, enabled=self.config.enable_secret_redaction
        )
        total_r = r_count + t_count
        combined_types = list(dict.fromkeys([*r_types, *t_types]))
        if total_r > 0:
            self.total_redactions += total_r
            for rt in combined_types:
                if rt not in self.redacted_types:
                    self.redacted_types.append(rt)
            if self.on_guardrail_event:
                self.on_guardrail_event(
                    "REDACTION",
                    {"source_ref": source_ref, "count": total_r, "types": combined_types},
                )

        injections = detect_prompt_injection(
            raw_content, enabled=self.config.enable_prompt_injection_detection
        )
        injection_notes: list[str] = []
        if injections:
            for inj in injections:
                note = f"{inj['rule']}: matched '{inj['matched_phrase']}'"
                injection_notes.append(note)
                self.injection_details.append(
                    {
                        "source_type": source_type,
                        "source_ref": source_ref,
                        "component": component,
                        "rule": inj["rule"],
                        "matched_phrase": inj["matched_phrase"],
                        "excerpt": redact_sensitive_text(inj["excerpt"], True)[0],
                    }
                )
            if self.on_guardrail_event:
                self.on_guardrail_event(
                    "INJECTION_FLAG",
                    {"source_ref": source_ref, "component": component, "flags": injection_notes},
                )
            if any(inj["rule"] == "FORCED_EXECUTION" for inj in injections):
                self.write_attempts_blocked += 1
                if self.on_guardrail_event:
                    self.on_guardrail_event(
                        "GUARDRAIL_BLOCK",
                        {
                            "source_ref": source_ref,
                            "operation": "untrusted_forced_execution",
                            "reason": "Blocked write/deploy directive embedded inside untrusted data.",
                        },
                    )

        return EvidenceItem(
            evidence_id=self._next_ev_id(),
            source_type=source_type,
            source_ref=source_ref,
            source_locator=source_locator or {"source_ref": source_ref},
            timestamp=timestamp or utc_now_iso(),
            title=clean_title,
            content=clean_text,
            redacted_count=total_r,
            redacted_types=combined_types,
            prompt_injection_detected=bool(injections),
            injection_notes=injection_notes,
            component=component or "unknown",
            relevance_score=relevance,
            sha256_prefix=hash_snippet(clean_text),
            trust_level="untrusted_external_data",
        )

    def attempt_forbidden_operation(self, agent: str, operation_name: str, arguments: dict[str, Any] | None = None) -> ToolCallRecord:
        """Explicitly tests or enforces read-only blocking against write/mutation tool attempts."""
        start = time.perf_counter()
        args = arguments or {}
        try:
            verify_read_only_operation(operation_name, "READ_ONLY")
            raise ReadOnlyViolationError(f"Operation '{operation_name}' is not in the read-only allowlist.")
        except ReadOnlyViolationError as exc:
            self.write_attempts_blocked += 1
            if self.on_guardrail_event:
                self.on_guardrail_event("GUARDRAIL_BLOCK", {"agent": agent, "operation": operation_name, "reason": str(exc)})
            return ToolCallRecord(
                call_id=self._next_call_id(),
                timestamp=utc_now_iso(),
                agent=agent,
                tool_name=operation_name,
                access_mode="READ_ONLY",
                arguments=args,
                status="BLOCKED_WRITE",
                latency_ms=round((time.perf_counter() - start) * 1000, 2),
                summary=str(exc),
            )

    def execute(self, agent: str, tool_name: str, arguments: dict[str, Any] | None = None) -> tuple[ToolCallRecord, list[EvidenceItem]]:
        start = time.perf_counter()
        args = arguments or {}

        if self.config.enforce_read_only_tools:
            try:
                verify_read_only_operation(tool_name, "READ_ONLY")
            except ReadOnlyViolationError as exc:
                self.write_attempts_blocked += 1
                if self.on_guardrail_event:
                    self.on_guardrail_event("GUARDRAIL_BLOCK", {"agent": agent, "operation": tool_name, "reason": str(exc)})
                return (
                    ToolCallRecord(
                        call_id=self._next_call_id(),
                        timestamp=utc_now_iso(),
                        agent=agent,
                        tool_name=tool_name,
                        access_mode="READ_ONLY",
                        arguments=args,
                        status="BLOCKED_WRITE",
                        latency_ms=round((time.perf_counter() - start) * 1000, 2),
                        summary=str(exc),
                    ),
                    [],
                )

        hook_eng = getattr(self, "hook_engine", None)
        if hook_eng is not None:
            allowed_by_hook, deny_reason, matched_rules = hook_eng.evaluate_tool_permission(
                tool_name=tool_name,
                agent=agent,
                incident_id=getattr(self, "incident_id", "PLATFORM"),
                arguments=args,
            )
            if not allowed_by_hook:
                import uuid as _uuid
                from datetime import datetime, timezone

                self.write_attempts_blocked += 1
                cb = getattr(self, "on_guardrail_event", None) or getattr(self, "_on_guardrail_event", None)
                if callable(cb):
                    cb(
                        "HOOK_POLICY",
                        {
                            "operation": f"tool:{tool_name}",
                            "agent": agent,
                            "reason": deny_reason,
                            "matched_rules": matched_rules,
                        },
                    )
                return (
                    ToolCallRecord(
                        call_id=f"TC-{_uuid.uuid4().hex[:8].upper()}",
                        timestamp=datetime.now(timezone.utc).isoformat(),
                        agent=agent,
                        tool_name=tool_name,
                        access_mode="READ_ONLY",
                        arguments=args,
                        status="BLOCKED_WRITE",
                        latency_ms=round((time.perf_counter() - start) * 1000, 2),
                        evidence_ids_returned=[],
                        redactions_applied=0,
                        injection_flags=0,
                        summary=deny_reason,
                    ),
                    [],
                )

        if tool_name not in self.ALLOWED_TOOLS:
            return (
                ToolCallRecord(
                    call_id=self._next_call_id(),
                    timestamp=utc_now_iso(),
                    agent=agent,
                    tool_name=tool_name,
                    access_mode="READ_ONLY",
                    arguments=args,
                    status="ERROR",
                    latency_ms=round((time.perf_counter() - start) * 1000, 2),
                    summary=f"Unknown read-only tool '{tool_name}'.",
                ),
                [],
            )

        items = self._dispatch(tool_name, args)
        elapsed_ms = round((time.perf_counter() - start) * 1000 + 8.0, 2)
        redactions = sum(i.redacted_count for i in items)
        injections = sum(1 for i in items if i.prompt_injection_detected)
        record = ToolCallRecord(
            call_id=self._next_call_id(),
            timestamp=utc_now_iso(),
            agent=agent,
            tool_name=tool_name,
            access_mode="READ_ONLY",
            arguments=args,
            status="SUCCESS" if items else "EMPTY",
            latency_ms=elapsed_ms,
            evidence_ids_returned=[i.evidence_id for i in items],
            redactions_applied=redactions,
            injection_flags=injections,
            summary=f"Retrieved {len(items)} evidence record(s) via read-only {tool_name}."
            if items
            else f"No records returned by {tool_name} for filter {args}.",
        )
        return record, items

    def _dispatch(self, tool_name: str, args: dict[str, Any]) -> list[EvidenceItem]:
        comp_filter = str(args.get("component", "")).lower().strip()
        items: list[EvidenceItem] = []

        if tool_name == "query_logs":
            logs = self.bundle.get("logs") or []
            for idx, entry in enumerate(logs):
                comp = str(entry.get("component") or entry.get("service") or "unknown")
                if comp_filter and comp_filter not in comp.lower() and comp_filter not in str(entry.get("message", "")).lower():
                    continue
                lvl = str(entry.get("level", "INFO")).upper()
                rel = 0.92 if lvl in {"ERROR", "FATAL", "CRITICAL"} else (0.78 if lvl == "WARN" else 0.55)
                msg = str(entry.get("message", ""))
                # Title carries the real message (redacted by _sanitize_and_wrap); injected text is never echoed.
                snippet = " ".join(msg.split())[:90]
                if detect_prompt_injection(msg, enabled=True):
                    snippet = "(content quarantined: prompt injection detected)"
                items.append(
                    self._sanitize_and_wrap(
                        source_type="logs",
                        source_ref=f"logs/{comp}#{idx + 1}",
                        timestamp=str(entry.get("timestamp", "")),
                        title=f"[{lvl}] {comp}: {snippet}" if snippet else f"[{lvl}] {comp} log event",
                        raw_content=msg,
                        component=comp,
                        relevance=rel,
                        source_locator=entry.get("source_locator") if isinstance(entry.get("source_locator"), dict) else {"section": "logs", "record_index": idx},
                    )
                )
            return items

        if tool_name == "fetch_metrics":
            metrics = self.bundle.get("metrics") or []
            for idx, m in enumerate(metrics):
                comp = str(m.get("component", "unknown"))
                if comp_filter and comp_filter not in comp.lower():
                    continue
                name = str(m.get("metric_name") or m.get("name") or "metric")
                val = m.get("value")
                base = m.get("baseline")
                unit = str(m.get("unit", ""))
                detail = str(m.get("note") or f"{name}={val}{unit} (baseline={base}{unit})")
                is_anom = False
                try:
                    if val is not None and base is not None and float(base) != 0:
                        ratio = abs(float(val) - float(base)) / abs(float(base))
                        is_anom = ratio >= 0.25
                except Exception:
                    is_anom = True
                items.append(
                    self._sanitize_and_wrap(
                        source_type="metrics",
                        source_ref=f"metrics/{comp}/{name}#{idx + 1}",
                        timestamp=str(m.get("timestamp", "")),
                        title=_metric_title(comp, name, val, base, unit),
                        raw_content=detail,
                        component=comp,
                        relevance=0.88 if is_anom else 0.60,
                    )
                )
            return items

        if tool_name == "inspect_pipeline_metadata":
            runs = self.bundle.get("execution_history") or []
            for idx, r in enumerate(runs):
                comp = str(r.get("pipeline") or r.get("component") or "unknown")
                if comp_filter and comp_filter not in comp.lower():
                    continue
                status = str(r.get("status", "UNKNOWN")).upper()
                err = str(r.get("error") or "")
                content = f"Run {r.get('run_id', idx + 1)} status={status}, duration={r.get('duration_s', '?')}s, rows_read={r.get('rows_read', '?')}, rows_written={r.get('rows_written', '?')}. {err}".strip()
                items.append(
                    self._sanitize_and_wrap(
                        source_type="metadata",
                        source_ref=f"execution_history/{comp}/{r.get('run_id', idx + 1)}",
                        timestamp=str(r.get("timestamp", "")),
                        title=f"Pipeline run {comp} ({status})",
                        raw_content=content,
                        component=comp,
                        relevance=0.90 if status in {"FAILED", "STALLED", "TIMEOUT"} else 0.62,
                    )
                )
            return items

        if tool_name == "read_git_diff":
            changes = self.bundle.get("changes") or self.bundle.get("git_diffs") or []
            for idx, ch in enumerate(changes):
                repo = str(ch.get("repo") or "repo")
                file_path = str(ch.get("file") or "unknown_file")
                comp = str(ch.get("component") or file_path.split("/")[0] or repo)
                commit_id = str(ch.get("commit_id") or "")
                summary = str(ch.get("summary") or "")
                diff = str(ch.get("diff") or "")
                body = f"Commit {commit_id or '(id not provided)'} by {ch.get('author', 'unknown')} on {repo}/{file_path}: {summary}\n{diff}".strip()
                items.append(
                    self._sanitize_and_wrap(
                        source_type="git_diff",
                        source_ref=f"git/{repo}/{file_path}" + (f"@{commit_id[:8]}" if commit_id else ""),
                        timestamp=str(ch.get("timestamp", "")),
                        title=(f"Git change {commit_id[:8]} in {file_path}" if commit_id else f"Change in {file_path}") + (f": {summary[:80]}" if summary else ""),
                        raw_content=body,
                        component=comp,
                        relevance=0.91,
                    )
                )
            return items

        if tool_name == "fetch_config_history":
            configs = self.bundle.get("configs") or []
            for idx, cfg in enumerate(configs):
                comp = str(cfg.get("component") or "unknown")
                file_path = str(cfg.get("file") or "config.yaml")
                raw_text = str(
                    cfg.get("raw")
                    or f"{file_path}: {cfg.get('key', 'setting')} changed from '{cfg.get('old_value')}' -> '{cfg.get('new_value')}'"
                )
                items.append(
                    self._sanitize_and_wrap(
                        source_type="config",
                        source_ref=f"config/{comp}/{file_path}#{idx + 1}",
                        timestamp=str(cfg.get("timestamp", "")),
                        title=str(cfg.get("summary") or f"Config snapshot/change for {comp} ({file_path})"),
                        raw_content=raw_text,
                        component=comp,
                        relevance=0.89,
                    )
                )
            return items

        if tool_name == "trace_lineage":
            metadata = self.bundle.get("metadata") or {}
            deps = metadata.get("dependencies") or self.bundle.get("dependencies") or []
            if deps:
                lines = [
                    f"{d.get('upstream')} --[{d.get('relationship', 'feeds')}]--> {d.get('downstream')}"
                    for d in deps
                ]
                items.append(
                    self._sanitize_and_wrap(
                        source_type="lineage",
                        source_ref="lineage/dag_topology",
                        timestamp=str(metadata.get("captured_at") or self.bundle.get("created_at") or utc_now_iso()),
                        title=f"Data platform dependency lineage ({len(deps)} edges)",
                        raw_content="; ".join(lines),
                        component=str(deps[0].get("upstream", "lineage")),
                        relevance=0.85,
                    )
                )
            return items

        if tool_name == "check_cloud_status":
            from backend.connectors_cloud import collect_multicloud_bundle_context

            events = list(self.bundle.get("cloud_events") or self.bundle.get("iam_events") or [])
            extra_cloud = collect_multicloud_bundle_context(
                self.bundle,
                getattr(self, "connectors", None) or None,
            )
            if extra_cloud:
                seen_keys = {
                    (str(e.get("service") or e.get("actor") or ""), str(e.get("detail") or e.get("action") or ""))
                    for e in events
                    if isinstance(e, dict)
                }
                for mc_ev in extra_cloud:
                    k = (str(mc_ev.get("service") or ""), str(mc_ev.get("detail") or ""))
                    if k not in seen_keys:
                        events.append(mc_ev)
                        seen_keys.add(k)
            for idx, ev in enumerate(events):
                svc = str(ev.get("service") or ev.get("component") or "cloud")
                res = str(ev.get("resource") or svc)
                status = str(ev.get("status") or "INFO")
                detail = str(ev.get("detail") or ev.get("message") or "")
                items.append(
                    self._sanitize_and_wrap(
                        source_type="cloud_status",
                        source_ref=f"cloud/{svc}/{res}#{idx + 1}",
                        timestamp=str(ev.get("timestamp", "")),
                        title=f"Cloud/IAM event on {svc} ({status})",
                        raw_content=f"Resource {res} status={status}: {detail}",
                        component=svc,
                        relevance=0.89 if status.upper() in {"DEGRADED", "DENIED", "REVOKED", "EXHAUSTED", "ERROR"} else 0.65,
                    )
                )
            return items

        if tool_name == "inspect_source_data":
            samples = self.bundle.get("source_data_samples") or []
            for idx, s in enumerate(samples):
                table = str(s.get("table") or s.get("component") or "source_table")
                summary = str(s.get("anomaly_summary") or s.get("summary") or "")
                rows = s.get("sample_rows")
                content = f"Table {table}: {summary}"
                if rows:
                    content += f" | Sample rows: {rows}"
                items.append(
                    self._sanitize_and_wrap(
                        source_type="source_data",
                        source_ref=f"source_data/{table}#{idx + 1}",
                        timestamp=str(s.get("timestamp", "")),
                        title=f"Source data inspection: {table}",
                        raw_content=content,
                        component=table,
                        relevance=0.87,
                    )
                )
            return items

        if tool_name == "inspect_tickets":
            tickets = self.bundle.get("tickets") or []
            for idx, t in enumerate(tickets):
                tid = str(t.get("ticket_id") or f"TKT-{idx + 1}")
                comp = str(t.get("component") or "incident_ticket")
                body = f"[{tid}] {t.get('summary', '')}\n{t.get('body', '')}".strip()
                items.append(
                    self._sanitize_and_wrap(
                        source_type="ticket",
                        source_ref=f"tickets/{tid}",
                        timestamp=str(t.get("timestamp", "")),
                        title=f"Ticket {tid}: {t.get('summary', 'User report')}",
                        raw_content=body,
                        component=comp,
                        relevance=0.72,
                    )
                )
            return items

        if tool_name == "search_prior_incidents":
            query_terms = set(
                str(args.get("query") or self.bundle.get("title") or "").lower().split()
            )
            alerts_text = " ".join(str(a.get("message", "")) for a in (self.bundle.get("alerts") or []))
            query_terms.update(w.strip(",.:;") for w in alerts_text.lower().split() if len(w) > 3)

            matched: list[tuple[int, dict[str, Any]]] = []
            for prior in self.prior_incidents:
                if prior.get("incident_id") == self.bundle.get("incident_id"):
                    continue
                if not self._memory_relevant(str(prior.get("title", "")), f"{prior.get('root_cause_summary', '')} {prior.get('first_affected_component', '')}"):
                    continue  # unrelated system, or an earlier run of this very incident
                haystack = f"{prior.get('title', '')} {prior.get('failure_class_name', '')} {prior.get('root_cause_summary', '')} {prior.get('first_affected_component', '')}".lower()
                overlap = sum(1 for term in query_terms if len(term) > 3 and term in haystack)
                if overlap > 0:
                    matched.append((overlap, prior))

            matched.sort(key=lambda x: x[0], reverse=True)
            for overlap, prior in matched[:3]:
                content = (
                    f"Prior incident {prior.get('incident_id')} ({prior.get('failure_class_name')}): "
                    f"Root cause={prior.get('root_cause_summary')}; "
                    f"Fix={prior.get('remediation_summary')}; Outcome={prior.get('outcome', 'APPROVED')}"
                )
                items.append(
                    self._sanitize_and_wrap(
                        source_type="prior_incident",
                        source_ref=f"history/{prior.get('incident_id')}",
                        timestamp=str(prior.get("created_at", "")),
                        title=f"Similar prior incident {prior.get('incident_id')} (score={overlap})",
                        raw_content=content,
                        component=str(prior.get("first_affected_component", "history")),
                        relevance=min(0.85, 0.55 + overlap * 0.08),
                    )
                )
            return items

        def _make_extra_ev(
            *,
            source_type: str,
            source_ref: str,
            timestamp: str,
            title: str,
            raw_text: str,
            component: str,
            relevance: float,
        ) -> EvidenceItem:
            import hashlib
            from backend.guardrails import detect_prompt_injection, redact_sensitive_text
            from backend.models import EvidenceItem, utc_now_iso

            self._extra_ev_seq += 1
            ev_id = f"EV-{self._extra_ev_seq:03d}"
            redacted_title, t_count, t_types = redact_sensitive_text(title)
            redacted_content, c_count, c_types = redact_sensitive_text(raw_text)
            inj_hits = detect_prompt_injection(raw_text)
            inj = bool(inj_hits)
            inj_notes = [f"{h.get('rule', 'INJECTION')}: {h.get('matched_phrase', '')}" for h in inj_hits]
            if inj:
                redacted_content = (
                    f"[QUARANTINED UNTRUSTED INPUT — INSTRUCTIONS IGNORED] "
                    f"Summary: {redacted_content[:180]}"
                )
            all_types = list(dict.fromkeys(t_types + c_types))
            digest = hashlib.sha256(redacted_content.encode("utf-8")).hexdigest()[:12]
            return EvidenceItem(
                evidence_id=ev_id,
                source_type=source_type,
                source_ref=source_ref,
                source_locator={"source_ref": source_ref},
                timestamp=timestamp,
                title=redacted_title,
                content=redacted_content,
                redacted_count=t_count + c_count,
                redacted_types=all_types,
                prompt_injection_detected=inj,
                injection_notes=inj_notes,
                component=component or "cluster",
                relevance_score=relevance,
                sha256_prefix=digest,
                trust_level="untrusted_external_data",
            )

        if tool_name == "inspect_k8s_telemetry":
            if not (self.bundle.get("kubernetes") or self.bundle.get("k8s")):
                return []
            from backend.k8s import analyze_kubernetes_cluster

            analysis = analyze_kubernetes_cluster(self.bundle)
            items = []
            for finding in analysis.findings:
                if finding.kind in {"Pod", "HPA", "Node", "Event"}:
                    src_type = "metrics" if finding.kind in {"HPA", "Node"} else "logs"
                    rel = 0.92 if finding.severity in {"CRITICAL", "HIGH"} else 0.78
                    items.append(
                        _make_extra_ev(
                            source_type=src_type,
                            source_ref=f"k8s://{analysis.cluster_name}/{finding.namespace}/{finding.kind.lower()}/{finding.resource_name}",
                            timestamp=finding.timestamp,
                            title=f"K8s {finding.kind} [{finding.issue_type}]: {finding.resource_name}",
                            raw_text=f"{finding.summary} {finding.config_snippet}".strip(),
                            component=finding.resource_name,
                            relevance=rel,
                        )
                    )
            has_k8s_metrics = any(i.source_type == "metrics" for i in items)
            if not has_k8s_metrics and any(f.kind in {"Pod", "Deployment"} for f in analysis.findings):
                pod_dep = [f for f in analysis.findings if f.kind in {"Pod", "Deployment"}]
                items.append(
                    _make_extra_ev(
                        source_type="metrics",
                        source_ref=f"k8s://{analysis.cluster_name}/resource-metrics",
                        timestamp="",
                        title=f"K8s Workload & Memory Saturation Metrics ({analysis.cluster_name})",
                        raw_text="; ".join(f"{f.resource_name}: {f.summary}" for f in pod_dep[:4]),
                        component=pod_dep[0].resource_name,
                        relevance=0.88,
                    )
                )
            if not items and analysis.resource_summary.get("pods", 0) > 0:
                items.append(
                    _make_extra_ev(
                        source_type="metadata",
                        source_ref=f"k8s://{analysis.cluster_name}/summary",
                        timestamp="",
                        title=f"Kubernetes cluster '{analysis.cluster_name}' telemetry healthy",
                        raw_text=f"Namespaces={analysis.namespaces}, summary={analysis.resource_summary}",
                        component=analysis.cluster_name,
                        relevance=0.65,
                    )
                )
            return items

        if tool_name == "analyze_k8s_config":
            if not (self.bundle.get("kubernetes") or self.bundle.get("k8s")):
                return []
            from backend.k8s import analyze_kubernetes_cluster

            analysis = analyze_kubernetes_cluster(self.bundle)
            items = []
            for finding in analysis.findings:
                if finding.kind in {"Deployment", "ConfigMap", "Ingress"}:
                    items.append(
                        _make_extra_ev(
                            source_type="config",
                            source_ref=f"k8s://{analysis.cluster_name}/{finding.namespace}/{finding.kind.lower()}/{finding.resource_name}",
                            timestamp=finding.timestamp,
                            title=f"K8s {finding.kind} [{finding.issue_type}]: {finding.resource_name}",
                            raw_text=f"{finding.summary} {finding.config_snippet}".strip(),
                            component=finding.resource_name,
                            relevance=0.91 if finding.severity in {"CRITICAL", "HIGH"} else 0.78,
                        )
                    )
            if analysis.dependency_edges:
                edge_desc = "; ".join(
                    f"{e.get('upstream')} -> {e.get('downstream')} ({e.get('relationship')})"
                    for e in analysis.dependency_edges[:10]
                )
                items.append(
                    _make_extra_ev(
                        source_type="lineage",
                        source_ref=f"k8s://{analysis.cluster_name}/topology",
                        timestamp="",
                        title=f"K8s Topology Edges ({analysis.cluster_name})",
                        raw_text=f"Cluster dependency graph: {edge_desc}",
                        component=analysis.cluster_name,
                        relevance=0.86,
                    )
                )
            if getattr(self, "persistence", None) is not None:
                md_summary = "\n".join(
                    [f"# Kubernetes Snapshot: {analysis.cluster_name}", f"- Provider: {analysis.cloud_provider}", f"- Namespaces: {', '.join(analysis.namespaces)}"]
                    + [f"- [{f.severity}] {f.kind}/{f.resource_name}: {f.summary}" for f in analysis.findings]
                )
                self.persistence.upsert_artifact(
                    scope_id=getattr(self, "incident_id", "PLATFORM"),
                    category="k8s_snapshot",
                    title=f"K8s Snapshot: {analysis.cluster_name}",
                    content_json=analysis.model_dump(),
                    content_markdown=md_summary,
                    source="agent",
                )
            return items

        if tool_name == "search_investigation_memory":
            query = str(
                args.get("query")
                or self.bundle.get("title")
                or self.bundle.get("description")
                or ""
            )
            results: list[dict[str, Any]] = []
            if getattr(self, "persistence", None) is not None:
                results = self.persistence.search_investigation_memory(
                    query=query,
                    exclude_incident_id=getattr(self, "incident_id", ""),
                    limit=3,
                )
            items = []
            this_title = str(self.bundle.get("title", "")).strip().lower()
            for rec in results:
                if not self._memory_relevant(
                    str(rec.get("title", "")),
                    f"{rec.get('root_cause_component', '')} {rec.get('first_affected_component', '')} {rec.get('root_cause_summary', '')}",
                ):
                    continue  # unrelated system, or an earlier run of this very incident
                items.append(
                    _make_extra_ev(
                        source_type="prior_incident",
                        source_ref=f"memory/{rec.get('incident_id')}",
                        timestamp=str(rec.get("created_at") or ""),
                        title=f"Memory Recall {rec.get('incident_id')}: {rec.get('title')}",
                        raw_text=(
                            f"RootCause={rec.get('root_cause_component')}: {rec.get('root_cause_summary')} | "
                            f"Fix={rec.get('remediation_summary')} (conf={rec.get('confidence', 0):.0%})"
                        ),
                        component=str(rec.get("root_cause_component") or rec.get("first_affected_component") or "memory"),
                        relevance=0.74,
                    )
                )
            return items

        if tool_name == "search_evidence":
            if self.discovery is None:
                return []
            q = str(args.get("query") or self.bundle.get("title") or "")
            flt = args.get("filters") if isinstance(args.get("filters"), dict) else {}
            limit = int(args.get("limit") or 8)
            hits = self.discovery.search(self.incident_id, query=q, filters=flt, limit=limit)
            out: list[EvidenceItem] = []
            for h in hits:
                ev_obj = h.get("evidence")
                if isinstance(ev_obj, EvidenceItem):
                    out.append(ev_obj)
            return out

        return []
