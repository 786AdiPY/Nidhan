from __future__ import annotations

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
    }

    def __init__(
        self,
        bundle: dict[str, Any],
        prior_incidents: list[dict[str, Any]],
        config: PlatformConfig,
        on_guardrail_event: Callable[[str, dict[str, Any]], None] | None = None,
    ) -> None:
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
                items.append(
                    self._sanitize_and_wrap(
                        source_type="logs",
                        source_ref=f"logs/{comp}#{idx + 1}",
                        timestamp=str(entry.get("timestamp", "")),
                        title=f"[{lvl}] {comp} log event",
                        raw_content=msg,
                        component=comp,
                        relevance=rel,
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
                        title=f"Metric {name} on {comp}",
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
                commit_id = str(ch.get("commit_id") or f"commit-{idx + 1}")
                summary = str(ch.get("summary") or "")
                diff = str(ch.get("diff") or "")
                body = f"Commit {commit_id} by {ch.get('author', 'unknown')} on {repo}/{file_path}: {summary}\n{diff}".strip()
                items.append(
                    self._sanitize_and_wrap(
                        source_type="git_diff",
                        source_ref=f"git/{repo}/{file_path}@{commit_id[:8]}",
                        timestamp=str(ch.get("timestamp", "")),
                        title=f"Git change {commit_id[:8]} in {file_path}",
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
                        title=f"Config snapshot/change for {comp} ({file_path})",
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
            events = self.bundle.get("cloud_events") or self.bundle.get("iam_events") or []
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

        return []
