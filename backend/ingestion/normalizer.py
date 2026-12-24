from __future__ import annotations

import re

import json
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from backend.guardrails import detect_prompt_injection, redact_sensitive_text
from backend.ingestion import textparse as tp
from backend.ingestion.adapters import (
    CsvTelemetryAdapter,
    EvidenceAdapter,
    FreeTextTicketAdapter,
    IngestionSource,
    JsonBundleAdapter,
    PlainTextLogAdapter,
    RepositoryDiffAdapter,
    TraceSpanAdapter,
    YamlConfigAdapter,
)
from backend.models import NormalizedEvidenceRecord, utc_now_iso

_SUPPORTED_TEXT_EXTS = {".json", ".jsonl", ".yaml", ".yml", ".csv", ".log", ".txt", ".diff", ".patch", ".md"}


@dataclass
class IngestionResult:
    incident_id: str
    records: list[NormalizedEvidenceRecord]
    bundle: dict[str, Any]
    warnings: list[str] = field(default_factory=list)
    unsupported_files: list[str] = field(default_factory=list)
    deduplicated_count: int = 0
    secrets_redacted_count: int = 0
    prompt_injections_detected: int = 0


class FlexibleIngestor:
    """
    Format- and layout-agnostic ingestion pipeline normalizing directories, archives,
    virtual multi-file maps, JSON/YAML/CSV/diff/log/trace files, and free text into:
      1. `NormalizedEvidenceRecord[]` with provenance locators & SHA-256 hashes
      2. A backward-compatible normalized `bundle` dict for NIRNAY's orchestrator
    """

    def __init__(self, adapters: list[EvidenceAdapter] | None = None) -> None:
        self.adapters: list[EvidenceAdapter] = adapters or [
            TraceSpanAdapter(),
            JsonBundleAdapter(),
            YamlConfigAdapter(),
            CsvTelemetryAdapter(),
            RepositoryDiffAdapter(),
            PlainTextLogAdapter(),
            FreeTextTicketAdapter(),
        ]

    def ingest(
        self,
        payload: Path | str | dict[str, Any],
        *,
        incident_id: str = "",
        title: str | None = None,
        component: str | None = None,
        severity: str = "",
        enable_redaction: bool = True,
    ) -> IngestionResult:
        warnings: list[str] = []
        unsupported: list[str] = []
        sources: list[IngestionSource] = []
        default_comp = component or "unknown"
        base_bundle: dict[str, Any] = {}

        if isinstance(payload, Path):
            if not payload.exists():
                raise FileNotFoundError(f"Incident source path does not exist: {payload}")
            if payload.is_dir():
                sources.extend(self._collect_directory_sources(payload, incident_id, default_comp, unsupported, warnings))
            elif payload.suffix.lower() == ".zip":
                sources.extend(self._collect_zip_sources(payload, incident_id, default_comp, unsupported, warnings))
            else:
                if payload.suffix.lower() not in _SUPPORTED_TEXT_EXTS and payload.suffix != "":
                    warnings.append(f"Attempting text extraction on uncommon extension '{payload.suffix}' ({payload.name}).")
                sources.append(
                    IngestionSource(
                        name=payload.name,
                        file_path=payload.name,
                        content=payload.read_text(encoding="utf-8", errors="replace"),
                        incident_id=incident_id,
                        default_component=default_comp,
                    )
                )
        elif isinstance(payload, dict):
            # Support virtual file map: {"files": {"alert.json": ..., "logs/app.log": ...}}
            if isinstance(payload.get("files"), dict):
                for fname, fval in payload["files"].items():
                    if isinstance(fval, (dict, list)):
                        sources.append(
                            IngestionSource(
                                name=str(fname),
                                file_path=str(fname),
                                raw_data=fval,
                                incident_id=incident_id,
                                default_component=default_comp,
                            )
                        )
                    else:
                        sources.append(
                            IngestionSource(
                                name=str(fname),
                                file_path=str(fname),
                                content=str(fval),
                                incident_id=incident_id,
                                default_component=default_comp,
                            )
                        )
                if payload.get("title"):
                    base_bundle["title"] = payload["title"]
                if payload.get("description"):
                    base_bundle["description"] = payload["description"]
            else:
                base_bundle = dict(payload)
                if not component:
                    alerts = payload.get("alerts") or []
                    if isinstance(alerts, list) and alerts and isinstance(alerts[0], dict):
                        default_comp = str(alerts[0].get("component") or default_comp)
                    elif payload.get("component"):
                        default_comp = str(payload["component"])
                sources.append(
                    IngestionSource(
                        name=str(payload.get("bundle_id") or "bundle.json"),
                        file_path="bundle.json",
                        raw_data=payload,
                        incident_id=incident_id,
                        default_component=default_comp,
                    )
                )
        elif isinstance(payload, str):
            sources.append(
                IngestionSource(
                    name="inline_signal.txt",
                    file_path="inline_signal.txt",
                    content=payload,
                    incident_id=incident_id,
                    default_component=default_comp,
                )
            )
        else:
            raise TypeError(f"Unsupported ingestion input type: {type(payload).__name__}")

        raw_records: list[NormalizedEvidenceRecord] = []
        for src in sources:
            extracted_here = False
            for adapter in self.adapters:
                try:
                    if adapter.can_handle(src):
                        items = list(adapter.extract(src))
                        raw_records.extend(items)
                        extracted_here = True
                        break
                except Exception as exc:
                    warnings.append(f"Malformed or unparseable content in '{src.file_path or src.name}': {str(exc)[:180]}")
                    extracted_here = True
                    break
            if not extracted_here and (src.content.strip() or src.raw_data is not None):
                unsupported.append(src.file_path or src.name)
                warnings.append(f"Unsupported source format for '{src.file_path or src.name}'.")

        # Deduplicate by (source_type, component, content_hash) while preserving all locators
        dedup_map: dict[tuple[str, str, str], NormalizedEvidenceRecord] = {}
        dedup_order: list[tuple[str, str, str]] = []
        dedup_count = 0
        redactions_total = 0
        injections_total = 0

        for rec in raw_records:
            clean_txt, r_cnt, r_types = redact_sensitive_text(rec.content, enabled=enable_redaction)
            redactions_total += r_cnt
            inj_flags = detect_prompt_injection(rec.content, enabled=True)
            if inj_flags:
                injections_total += len(inj_flags)
            rec.content = clean_txt
            rec.metadata["redacted_count"] = r_cnt
            if r_types:
                rec.metadata["redacted_types"] = r_types
            if inj_flags:
                rec.metadata["prompt_injection_detected"] = True
                rec.metadata["injection_flags"] = inj_flags

            key = (rec.source_type, rec.component, rec.content_hash)
            if key in dedup_map:
                existing = dedup_map[key]
                existing.occurrence_count += 1
                existing.duplicate_locators.append(rec.source_locator)
                dedup_count += 1
            else:
                dedup_map[key] = rec
                dedup_order.append(key)

        final_records: list[NormalizedEvidenceRecord] = []
        for idx, k in enumerate(dedup_order, start=1):
            r = dedup_map[k]
            r.evidence_id = f"EV-{idx:05d}"
            final_records.append(r)

        bundle = self._records_to_bundle(
            final_records,
            base_bundle=base_bundle,
            title=title,
            component=component,
            severity=severity,
            warnings=warnings,
        )
        return IngestionResult(
            incident_id=incident_id,
            records=final_records,
            bundle=bundle,
            warnings=warnings,
            unsupported_files=unsupported,
            deduplicated_count=dedup_count,
            secrets_redacted_count=redactions_total,
            prompt_injections_detected=injections_total,
        )

    @staticmethod
    def _collect_directory_sources(
        root: Path,
        incident_id: str,
        default_comp: str,
        unsupported: list[str],
        warnings: list[str],
    ) -> list[IngestionSource]:
        out: list[IngestionSource] = []
        for path in sorted(root.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(root).as_posix()
            if path.suffix.lower() not in _SUPPORTED_TEXT_EXTS:
                unsupported.append(rel)
                warnings.append(f"Skipped unsupported file extension: {rel}")
                continue
            try:
                txt = path.read_text(encoding="utf-8", errors="replace")
            except Exception as exc:
                warnings.append(f"Could not read {rel}: {exc}")
                continue
            out.append(
                IngestionSource(
                    name=path.name,
                    file_path=rel,
                    content=txt,
                    incident_id=incident_id,
                    default_component=default_comp,
                )
            )
        return out

    @staticmethod
    def _collect_zip_sources(
        zip_path: Path,
        incident_id: str,
        default_comp: str,
        unsupported: list[str],
        warnings: list[str],
    ) -> list[IngestionSource]:
        out: list[IngestionSource] = []
        with zipfile.ZipFile(zip_path, "r") as zf:
            for info in sorted(zf.infolist(), key=lambda i: i.filename):
                if info.is_dir():
                    continue
                suffix = Path(info.filename).suffix.lower()
                if suffix not in _SUPPORTED_TEXT_EXTS:
                    unsupported.append(info.filename)
                    warnings.append(f"Skipped unsupported archive entry: {info.filename}")
                    continue
                raw_bytes = zf.read(info.filename)
                txt = raw_bytes.decode("utf-8", errors="replace")
                out.append(
                    IngestionSource(
                        name=Path(info.filename).name,
                        file_path=info.filename,
                        content=txt,
                        incident_id=incident_id,
                        default_component=default_comp,
                    )
                )
        return out

    @staticmethod
    def _records_to_bundle(
        records: list[NormalizedEvidenceRecord],
        *,
        base_bundle: dict[str, Any],
        title: str | None,
        component: str | None,
        severity: str,
        warnings: list[str],
    ) -> dict[str, Any]:
        # Start with base_bundle if it already came from a structured dict so no K8s/cloud fields are lost
        bundle: dict[str, Any] = dict(base_bundle) if base_bundle else {}
        if base_bundle and any(k in base_bundle for k in ("alerts", "logs", "metrics", "configs", "changes", "git_diffs", "execution_history", "kubernetes", "k8s")):
            if title and not bundle.get("title"):
                bundle["title"] = title
            bundle.setdefault("normalized_records", [r.model_dump() for r in records])
            if warnings:
                bundle["ingestion_warnings"] = warnings
            return bundle

        alerts: list[dict[str, Any]] = []
        logs: list[dict[str, Any]] = []
        metrics: list[dict[str, Any]] = []
        configs: list[dict[str, Any]] = []
        changes: list[dict[str, Any]] = []
        exec_hist: list[dict[str, Any]] = []
        deps: list[dict[str, Any]] = []
        source_samples: list[dict[str, Any]] = []
        tickets: list[dict[str, Any]] = []

        for r in records:
            raw = r.metadata.get("raw") if isinstance(r.metadata.get("raw"), dict) else {}
            if r.source_type == "alert":
                alerts.append(
                    raw
                    or {
                        "timestamp": r.event_time,
                        "component": r.component,
                        "severity": r.metadata.get("severity") or severity or "HIGH",
                        "message": r.content,
                        "sla_breach": r.metadata.get("sla_breach"),  # None = not stated
                    }
                )
            elif r.source_type == "logs":
                logs.append(
                    {
                        "timestamp": r.event_time,
                        "component": r.component,
                        "level": r.metadata.get("level") or r.metadata.get("severity") or "INFO",
                        "message": r.content,
                        "source_locator": r.source_locator,
                    }
                )
            elif r.source_type == "metrics":
                entry = dict(raw)
                entry.setdefault("timestamp", r.event_time)
                entry.setdefault("component", r.component)
                entry.setdefault("metric_name", r.metadata.get("metric_name") or "metric")
                entry.setdefault("note", r.content)
                metrics.append(entry)
            elif r.source_type == "config":
                entry = dict(raw)
                entry.setdefault("timestamp", r.event_time)
                entry.setdefault("component", r.component)
                entry.setdefault("file", r.source_locator.get("file") or r.source_name)
                entry.setdefault("raw", r.content)
                configs.append(entry)
            elif r.source_type == "git_diff":
                entry = dict(raw)
                entry.setdefault("timestamp", r.event_time)
                entry.setdefault("component", r.component)
                entry.setdefault("file", r.source_locator.get("file") or r.source_name)
                entry.setdefault("summary", r.content.splitlines()[0][:140] if r.content else "Diff")
                entry.setdefault("diff", r.content)
                changes.append(entry)
            elif r.source_type == "metadata":
                entry = dict(raw)
                entry.setdefault("timestamp", r.event_time)
                entry.setdefault("pipeline", r.component)
                entry.setdefault("status", r.metadata.get("status") or "FAILED")
                entry.setdefault("error", r.content)
                exec_hist.append(entry)
            elif r.source_type == "lineage":
                u = r.metadata.get("upstream")
                v = r.metadata.get("downstream")
                if u and v:
                    deps.append({"upstream": u, "downstream": v, "relationship": r.metadata.get("relationship", "feeds")})
            elif r.source_type == "source_data":
                entry = dict(raw)
                entry.setdefault("timestamp", r.event_time)
                entry.setdefault("table", r.component)
                entry.setdefault("anomaly_summary", r.content)
                source_samples.append(entry)
            elif r.source_type == "ticket":
                tickets.append(
                    {
                        "timestamp": r.event_time,
                        "component": r.component,
                        "summary": r.content.splitlines()[0][:120] if r.content else "Ticket",
                        "body": r.content,
                    }
                )

        if not alerts and records:
            # Prefer the earliest error the input itself reports; never an injected/untrusted instruction line.
            err_logs = [r for r in records if r.source_type == "logs" and r.metadata.get("severity") in {"CRITICAL", "ERROR"}
                        and not r.metadata.get("prompt_injection_detected")]
            err_logs.sort(key=lambda r: r.event_time)
            primary = err_logs[0] if err_logs else next(
                (r for r in records if r.metadata.get("severity") in {"CRITICAL", "ERROR"}), records[0]
            )
            dominant = tp.dominant_error_component([(r.component, str(r.metadata.get("level") or "")) for r in records if r.source_type == "logs"])
            comp_guess = component or dominant or (primary.component if primary.component != "unknown" else "")
            if not comp_guess:
                comp_guess = next((r.component for r in records if r.component not in {"unknown", ""}), "ingested-service")
            alerts.append(
                {
                    "alert_id": "ALT-INGEST-1",
                    "timestamp": primary.event_time,
                    "component": comp_guess,
                    # nobody raised this alert: its severity is what the evidence shows, not an assumed HIGH
                    "severity": severity or {"CRITICAL": "CRITICAL", "ERROR": "HIGH", "WARN": "MEDIUM"}.get(
                        str(primary.metadata.get("severity") or primary.metadata.get("level") or "").upper(), "LOW"
                    ),
                    "synthesized": True,
                    "message": title or primary.content.splitlines()[0][:240],
                    "sla_breach": None,  # not stated in the input, so unknown (never inferred from severity)
                    "derived_from": primary.evidence_id or primary.source_locator,
                }
            )

        inferred_title = title or str(alerts[0].get("title") or "") or (alerts[0].get("message", "")[:140] if alerts else "Normalized Incident Bundle")
        bundle = {
            "title": inferred_title,
            "alerts": alerts,
            "logs": logs,
            "metrics": metrics,
            "configs": configs,
            "changes": changes,
            "execution_history": exec_hist,
            "source_data_samples": source_samples,
            "tickets": tickets,
            "metadata": {"dependencies": deps, "ingested_at": utc_now_iso()},
            "normalized_records": [r.model_dump() for r in records],
            "ingestion_warnings": warnings,
            "incident_signals": _incident_signals(records, alerts, changes, configs),
        }
        return bundle


_FAILURE_WORDS = re.compile(
    r"\b(fail(s|ed|ing|ure)?|error|broken|down|outage|missing|late|delay(ed)?|stale|lag|wrong|incorrect|drop(ped)?|"
    r"lost|stuck|slow|timeout|timed out|crash(ed)?|not (working|loading|updating|built)|stopped|duplicate[sd]?|"
    r"spike|anomal\w*|degraded|unavailable|alert|incident|exception)\b",
    re.I,
)


def _incident_signals(records: list[Any], alerts: list[dict[str, Any]], changes: list[Any], configs: list[Any]) -> dict[str, int]:
    """Count what in the input actually points at a failure. All zero means the input names no problem at all, so
    there is nothing to investigate (checked before any model call)."""
    levels = [str(r.metadata.get("severity") or r.metadata.get("level") or "").upper() for r in records]
    text_records = [r for r in records if r.source_type in {"ticket", "tickets", "logs"}]
    return {
        "alerts_in_input": sum(1 for a in alerts if not a.get("synthesized")),
        "error_or_warning_records": sum(1 for lv in levels if lv in {"CRITICAL", "ERROR", "WARN", "WARNING"}),
        "metrics": sum(1 for r in records if r.source_type == "metrics"),
        "changes": len(changes) + len(configs),
        "failure_words": sum(1 for r in text_records if _FAILURE_WORDS.search(r.content or "")),
        # free text (tickets, descriptions) is never blocked here: the detection agent judges vague complaints
        "free_text_records": sum(1 for r in records if r.source_type in {"ticket", "tickets"}),
    }


def no_incident_signal(bundle: dict[str, Any]) -> str | None:
    """Plain reason when an ingested input names no problem at all; None when there is something to investigate."""
    sig = bundle.get("incident_signals")
    if not isinstance(sig, dict):  # a native bundle: count the same signals from its sections
        level = lambda x: str(x.get("level") or x.get("severity") or "").upper() if isinstance(x, dict) else ""
        logs = bundle.get("logs") or []
        sig = {
            "alerts_in_input": sum(1 for a in bundle.get("alerts") or [] if isinstance(a, dict) and not a.get("synthesized")),
            "error_or_warning_records": sum(1 for x in logs if level(x) in {"CRITICAL", "ERROR", "WARN", "WARNING"})
            + sum(1 for x in logs if isinstance(x, str) and _FAILURE_WORDS.search(x)),
            "metrics": len(bundle.get("metrics") or []),
            "changes": len(bundle.get("changes") or bundle.get("git_diffs") or []) + len(bundle.get("configs") or []),
            "free_text_records": len(bundle.get("tickets") or []) + (1 if str(bundle.get("description") or "").strip() else 0),
            "other_sections": sum(1 for k in ("execution_history", "kubernetes", "k8s", "source_data_samples") if bundle.get(k)),
        }
    if any(int(v or 0) > 0 for v in sig.values()):
        return None
    return (
        "This input does not look like an incident: it contains no alert, error or warning, metric, change, or "
        "description of something failing. Provide alerts, error logs, metrics, changes or a description of what is failing."
    )


def ingest_flexible(
    payload: Path | str | dict[str, Any],
    *,
    incident_id: str = "",
    title: str | None = None,
    component: str | None = None,
    severity: str = "",
) -> IngestionResult:
    return FlexibleIngestor().ingest(
        payload,
        incident_id=incident_id,
        title=title,
        component=component,
        severity=severity,
    )
