from __future__ import annotations

import csv
import hashlib
import io
import json
import re
from dataclasses import dataclass, field
from typing import Any, Iterable, Protocol

import yaml

from backend.ingestion import textparse as tp
from backend.models import NormalizedEvidenceRecord, utc_now_iso

_ISO_TS_RE = re.compile(
    r"(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)"
)
_STACK_CONT_RE = re.compile(
    r"^(?:\s+(?:at\s+|File\s+\"|Caused by:|Suppressed:|...)|Traceback\b|[A-Za-z_][\w.]*(?:Error|Exception):)"
)


@dataclass
class IngestionSource:
    """Normalized source wrapper passed to EvidenceAdapter implementations."""

    name: str
    content: str = ""
    raw_data: Any = None
    file_path: str = ""
    incident_id: str = ""
    default_component: str = "unknown"
    hint_type: str = ""
    metadata: dict[str, Any] = field(default_factory=dict)


class EvidenceAdapter(Protocol):
    def can_handle(self, source: IngestionSource) -> bool: ...
    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]: ...


def _hash_content(text: str) -> str:
    digest = hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()
    return f"sha256:{digest}"


_CRIT_RE = re.compile(r"\b(CRITICAL|FATAL|OOMKILLED|PANIC)\b", re.I)
_ERR_RE = re.compile(
    r"\b(ERRORS?|EXCEPTIONS?|TRACEBACK|FAILED|FAILURE|DENIED|REFUSED|TIMEOUT|TIMED OUT|INCORRECT|UNAUTHORIZED|FORBIDDEN)\b"
    r"|\b(?:HTTP|STATUS|CODE|RESPONSE)[\s=:/]*(?:5\d\d|40[13]|429)\b|\b(?:5\d\d|40[13]|429)\s+(?:ERROR|UNAUTHORI[SZ]ED|FORBIDDEN|TOO MANY|INTERNAL|BAD GATEWAY|SERVICE UNAVAILABLE)\b",
    re.I,
)
_WARN_RE = re.compile(r"\bWARN(ING)?\b", re.I)


def _infer_level(text: str) -> str:
    """Level from explicit words/codes only: numbers inside data (budget=125000) are not HTTP 500s."""
    if _CRIT_RE.search(text):
        return "CRITICAL"
    if _ERR_RE.search(text):
        return "ERROR"
    if _WARN_RE.search(text):
        return "WARN"
    return "INFO"


def _extract_ts(text: str, fallback: str) -> str:
    m = _ISO_TS_RE.search(text)
    if not m:
        return fallback
    ts = m.group(1).replace(" ", "T")
    if len(ts) == 19 and "Z" not in ts and "+" not in ts:
        ts += "Z"
    return ts


def _make_record(
    *,
    seq: int,
    incident_id: str,
    source_name: str,
    source_type: str,
    source_locator: dict[str, Any],
    event_time: str,
    ingested_at: str,
    component: str,
    content: str,
    metadata: dict[str, Any] | None = None,
) -> NormalizedEvidenceRecord:
    clean_content = content.strip()
    return NormalizedEvidenceRecord(
        evidence_id=f"EV-{seq:05d}",
        incident_id=incident_id,
        source_name=source_name,
        source_type=source_type,
        source_locator=source_locator,
        event_time=event_time or ingested_at,
        ingested_at=ingested_at,
        component=component or "unknown",
        content=clean_content,
        metadata=metadata or {},
        content_hash=_hash_content(clean_content),
        trust_level="untrusted_external_data",
    )


class JsonBundleAdapter:
    """Deterministic adapter for NIRNAY JSON bundles, arbitrary incident JSON files, and webhook payloads."""

    def can_handle(self, source: IngestionSource) -> bool:
        if isinstance(source.raw_data, (dict, list)):
            return True
        name = source.name.lower()
        if name.endswith(".json") or name.endswith(".jsonl"):
            return True
        txt = source.content.strip()
        return txt.startswith("{") or txt.startswith("[")

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        now = utc_now_iso()
        data = source.raw_data
        if data is None and source.content.strip():
            txt = source.content.strip()
            try:
                data = json.loads(txt)
            except json.JSONDecodeError:
                # Try JSON Lines (.jsonl)
                lines = []
                for idx, ln in enumerate(txt.splitlines(), start=1):
                    s = ln.strip()
                    if not s:
                        continue
                    obj = json.loads(s)
                    if isinstance(obj, dict):
                        obj.setdefault("_line_number", idx)
                    lines.append(obj)
                data = lines

        if data is None:
            return []

        records: list[NormalizedEvidenceRecord] = []
        seq = 0
        file_label = source.file_path or source.name or "bundle.json"

        def next_seq() -> int:
            nonlocal seq
            seq += 1
            return seq

        if isinstance(data, list):
            # Infer array role from filename or element keys
            lower_name = file_label.lower()
            for idx, item in enumerate(data):
                if isinstance(item, dict):
                    records.extend(
                        self._extract_dict_item(
                            item=item,
                            idx=idx,
                            file_label=file_label,
                            lower_name=lower_name,
                            source=source,
                            now=now,
                            next_seq=next_seq,
                        )
                    )
                else:
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="logs",
                            source_locator={"file": file_label, "record_index": idx},
                            event_time=now,
                            ingested_at=now,
                            component=source.default_component,
                            content=str(item),
                        )
                    )
            return records

        if not isinstance(data, dict):
            return []

        # Standard or partial multi-section bundle keys
        handled_keys = set()

        for key in ("alerts", "alert"):
            val = data.get(key)
            if isinstance(val, dict):
                val = [val]
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, a in enumerate(val):
                    if not isinstance(a, dict):
                        continue
                    comp = str(a.get("component") or a.get("service") or source.default_component)
                    msg = str(a.get("message") or a.get("summary") or a.get("title") or json.dumps(a, default=str))
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="alert",
                            source_locator={"file": file_label, "section": key, "record_index": idx},
                            event_time=str(a.get("timestamp") or a.get("occurred_at") or now),
                            ingested_at=now,
                            component=comp,
                            content=msg,
                            metadata={
                                "alert_id": a.get("alert_id") or f"ALT-{idx + 1}",
                                "severity": str(a.get("severity") or "HIGH").upper(),
                                "sla_breach": bool(a.get("sla_breach", False)),
                                "raw": a,
                            },
                        )
                    )

        for key in ("logs", "log_entries", "application_logs"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, lg in enumerate(val):
                    if isinstance(lg, str):
                        records.append(
                            _make_record(
                                seq=next_seq(),
                                incident_id=source.incident_id,
                                source_name=source.name,
                                source_type="logs",
                                source_locator={"file": file_label, "section": key, "record_index": idx},
                                event_time=_extract_ts(lg, now),
                                ingested_at=now,
                                component=source.default_component,
                                content=lg,
                                metadata={"severity": _infer_level(lg)},
                            )
                        )
                    elif isinstance(lg, dict):
                        comp = str(lg.get("component") or lg.get("service") or source.default_component)
                        lvl = str(lg.get("level") or lg.get("severity") or _infer_level(str(lg.get("message", "")))).upper()
                        msg = str(lg.get("message") or lg.get("msg") or json.dumps(lg, default=str))
                        records.append(
                            _make_record(
                                seq=next_seq(),
                                incident_id=source.incident_id,
                                source_name=source.name,
                                source_type="logs",
                                source_locator={"file": file_label, "section": key, "record_index": idx},
                                event_time=str(lg.get("timestamp") or _extract_ts(msg, now)),
                                ingested_at=now,
                                component=comp,
                                content=msg,
                                metadata={"severity": lvl, "level": lvl, "raw": lg},
                            )
                        )

        for key in ("metrics", "metric_series"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, m in enumerate(val):
                    if not isinstance(m, dict):
                        continue
                    comp = str(m.get("component") or m.get("service") or source.default_component)
                    mname = str(m.get("metric_name") or m.get("name") or m.get("metric") or "metric")
                    detail = str(
                        m.get("note")
                        or f"{mname}={m.get('value')}{m.get('unit', '')} (baseline={m.get('baseline')}{m.get('unit', '')})"
                    )
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="metrics",
                            source_locator={"file": file_label, "section": key, "record_index": idx},
                            event_time=str(m.get("timestamp") or now),
                            ingested_at=now,
                            component=comp,
                            content=detail,
                            metadata={"metric_name": mname, "raw": m},
                        )
                    )

        for key in ("configs", "config_history", "connection_history", "deployments"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, cfg in enumerate(val):
                    if not isinstance(cfg, dict):
                        continue
                    comp = str(cfg.get("component") or cfg.get("service") or source.default_component)
                    fpath = str(cfg.get("file") or cfg.get("resource") or file_label)
                    raw_txt = str(
                        cfg.get("raw")
                        or cfg.get("summary")
                        or f"{fpath}: {cfg.get('key') or cfg.get('parameter') or 'setting'} changed from '{cfg.get('old_value', cfg.get('old'))}' -> '{cfg.get('new_value', cfg.get('new'))}'"
                    )
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="config",
                            source_locator={"file": file_label, "section": key, "record_index": idx},
                            event_time=str(cfg.get("timestamp") or cfg.get("changed_at") or now),
                            ingested_at=now,
                            component=comp,
                            content=raw_txt,
                            metadata={"file": fpath, "raw": cfg},
                        )
                    )

        for key in ("changes", "git_diffs", "commits"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, ch in enumerate(val):
                    if not isinstance(ch, dict):
                        continue
                    comp = str(ch.get("component") or ch.get("service") or ch.get("repo") or source.default_component)
                    commit_id = str(ch.get("commit_id") or ch.get("sha") or "")  # never invent an id
                    body = f"Commit {commit_id or '(id not provided)'} by {ch.get('author', 'unknown')} on {ch.get('repo', 'repo')}/{ch.get('file', 'file')}: {ch.get('summary', '')}\n{ch.get('diff', '')}".strip()
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="git_diff",
                            source_locator={"file": file_label, "section": key, "record_index": idx, "commit_id": commit_id},
                            event_time=str(ch.get("timestamp") or now),
                            ingested_at=now,
                            component=comp,
                            content=body,
                            metadata={"raw": ch},
                        )
                    )

        for key in ("execution_history", "runs", "pipeline_runs"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, r in enumerate(val):
                    if not isinstance(r, dict):
                        continue
                    comp = str(r.get("pipeline") or r.get("component") or source.default_component)
                    status = str(r.get("status") or "UNKNOWN").upper()
                    run_id = str(r.get("run_id") or f"run-{idx + 1}")
                    body = f"Run {run_id} status={status}, duration={r.get('duration_s', '?')}s, rows_read={r.get('rows_read', '?')}, rows_written={r.get('rows_written', '?')}. {r.get('error', '')}".strip()
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="metadata",
                            source_locator={"file": file_label, "section": key, "record_index": idx, "run_id": run_id},
                            event_time=str(r.get("timestamp") or now),
                            ingested_at=now,
                            component=comp,
                            content=body,
                            metadata={"pipeline_run_id": run_id, "status": status, "raw": r},
                        )
                    )

        for key in ("cloud_events", "iam_events"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                for idx, ev in enumerate(val):
                    if not isinstance(ev, dict):
                        continue
                    svc = str(ev.get("service") or ev.get("component") or "cloud")
                    body = f"Resource {ev.get('resource', svc)} status={ev.get('status', 'INFO')}: {ev.get('detail') or ev.get('message') or ''}"
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="cloud_status",
                            source_locator={"file": file_label, "section": key, "record_index": idx},
                            event_time=str(ev.get("timestamp") or now),
                            ingested_at=now,
                            component=svc,
                            content=body,
                            metadata={"raw": ev},
                        )
                    )

        deps = (data.get("metadata") or {}).get("dependencies") if isinstance(data.get("metadata"), dict) else None
        if deps is None:
            deps = data.get("dependencies")
        if isinstance(deps, list):
            handled_keys.add("dependencies")
            for idx, d in enumerate(deps):
                if not isinstance(d, dict):
                    continue
                u = str(d.get("upstream") or "")
                v = str(d.get("downstream") or "")
                rel = str(d.get("relationship") or "feeds")
                if u and v:
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="lineage",
                            source_locator={"file": file_label, "section": "dependencies", "record_index": idx},
                            event_time=str(data.get("created_at") or now),
                            ingested_at=now,
                            component=u,
                            content=f"{u} --[{rel}]--> {v}",
                            metadata={"upstream": u, "downstream": v, "relationship": rel},
                        )
                    )

        for key in ("source_data_samples", "tickets"):
            val = data.get(key)
            if isinstance(val, list):
                handled_keys.add(key)
                stype = "source_data" if key == "source_data_samples" else "ticket"
                for idx, item in enumerate(val):
                    if not isinstance(item, dict):
                        continue
                    comp = str(item.get("table") or item.get("component") or source.default_component)
                    body = str(item.get("anomaly_summary") or item.get("summary") or item.get("body") or json.dumps(item, default=str))
                    records.append(
                        _make_record(
                            seq=next_seq(),
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type=stype,
                            source_locator={"file": file_label, "section": key, "record_index": idx},
                            event_time=str(item.get("timestamp") or now),
                            ingested_at=now,
                            component=comp,
                            content=body,
                            metadata={"raw": item},
                        )
                    )

        # Single-object file in folder layout (e.g. alert.json with component/message, or generic webhook JSON)
        if not records and not handled_keys:
            records.extend(
                self._extract_dict_item(
                    item=data,
                    idx=0,
                    file_label=file_label,
                    lower_name=file_label.lower(),
                    source=source,
                    now=now,
                    next_seq=next_seq,
                )
            )
        return records

    @staticmethod
    def _extract_dict_item(
        *,
        item: dict[str, Any],
        idx: int,
        file_label: str,
        lower_name: str,
        source: IngestionSource,
        now: str,
        next_seq: Any,
    ) -> list[NormalizedEvidenceRecord]:
        if "upstream" in item and "downstream" in item:
            u = str(item.get("upstream") or "")
            v = str(item.get("downstream") or "")
            rel = str(item.get("relationship") or "feeds")
            return [
                _make_record(
                    seq=next_seq(),
                    incident_id=source.incident_id,
                    source_name=source.name,
                    source_type="lineage",
                    source_locator={"file": file_label, "record_index": idx},
                    event_time=str(item.get("timestamp") or now),
                    ingested_at=now,
                    component=u or source.default_component,
                    content=f"{u} --[{rel}]--> {v}",
                    metadata={"upstream": u, "downstream": v, "relationship": rel},
                )
            ]

        comp = str(
            item.get("component")
            or item.get("pipeline")
            or item.get("service")
            or item.get("resource")
            or source.default_component
        )
        ts = str(item.get("timestamp") or item.get("event_time") or item.get("changed_at") or now)

        if "alert" in lower_name or "sla_breach" in item or ("severity" in item and ("message" in item or "title" in item) and "status" not in item):
            stype = "alert"
            content = str(item.get("message") or item.get("summary") or item.get("title") or json.dumps(item, default=str))
        elif "config" in lower_name or "connection" in lower_name or "old_value" in item or "new_value" in item:
            stype = "config"
            content = str(
                item.get("raw")
                or item.get("summary")
                or f"{item.get('file', file_label)}: {item.get('key', item.get('parameter', 'setting'))} changed '{item.get('old_value', item.get('old'))}' -> '{item.get('new_value', item.get('new'))}'"
            )
        elif "execution" in lower_name or "run_id" in item or ("pipeline" in item and "status" in item):
            stype = "metadata"
            content = f"Run {item.get('run_id', idx + 1)} status={item.get('status', 'UNKNOWN')}. {item.get('error', '')}".strip()
        elif "diff" in item or "commit_id" in item:
            stype = "git_diff"
            content = f"Commit {item.get('commit_id', '')}: {item.get('summary', '')}\n{item.get('diff', '')}".strip()
        elif "metric_name" in item or "value" in item:
            stype = "metrics"
            content = str(item.get("note") or f"{item.get('metric_name', item.get('name', 'metric'))}={item.get('value')} (baseline={item.get('baseline')})")
        elif "ticket" in lower_name or "ticket_id" in item:
            stype = "ticket"
            content = str(item.get("summary") or item.get("body") or json.dumps(item, default=str))
        else:
            stype = "logs"
            content = str(item.get("message") or item.get("summary") or json.dumps(item, default=str))

        return [
            _make_record(
                seq=next_seq(),
                incident_id=source.incident_id,
                source_name=source.name,
                source_type=stype,
                source_locator={"file": file_label, "record_index": idx},
                event_time=ts,
                ingested_at=now,
                component=comp,
                content=content,
                metadata={"raw": item, "severity": str(item.get("severity") or item.get("level") or _infer_level(content)).upper()},
            )
        ]


class YamlConfigAdapter:
    """Deterministic adapter for YAML configuration, Kubernetes manifests, and YAML incident files."""

    def can_handle(self, source: IngestionSource) -> bool:
        name = source.name.lower()
        if name.endswith((".yaml", ".yml")):
            return True
        txt = source.content.lstrip()
        return txt.startswith("---\n") or (": " in txt and not txt.startswith("{") and "\n" in txt and "apiVersion:" in txt)

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        now = utc_now_iso()
        file_label = source.file_path or source.name or "config.yaml"
        docs = [d for d in yaml.safe_load_all(source.content) if d is not None]
        records: list[NormalizedEvidenceRecord] = []
        seq = 0
        for idx, doc in enumerate(docs):
            seq += 1
            if isinstance(doc, list) and doc and all(isinstance(it, dict) for it in doc):
                for j, it in enumerate(doc, start=1):
                    when = _yaml_ts(it.get("timestamp") or it.get("time"), now)
                    comp = str(it.get("component") or it.get("service") or source.default_component)
                    is_change = "diff" in it or ("file" in it and ("summary" in it or "commit_id" in it))
                    raw = {k: (_yaml_ts(v, "") if hasattr(v, "isoformat") else v) for k, v in it.items()}
                    raw["timestamp"] = when
                    raw["component"] = comp
                    text_body = str(it.get("diff") or it.get("summary") or yaml.safe_dump(it, sort_keys=False)).strip()
                    records.append(
                        _make_record(
                            seq=seq * 100 + j,
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="git_diff" if is_change else "config",
                            source_locator={"file": file_label, "document_index": idx, "item_index": j},
                            event_time=when,
                            ingested_at=now,
                            component=comp,
                            content=(f"{it['summary']}\n{text_body}" if is_change and it.get("summary") and it.get("diff") else text_body),
                            metadata={"raw": raw},
                        )
                    )
                continue
            if isinstance(doc, dict) and "message" in doc and ("severity" in doc or "title" in doc):
                when = _yaml_ts(doc.get("timestamp") or doc.get("time"), now)
                comp = str(doc.get("component") or doc.get("service") or source.default_component)
                sev = str(doc.get("severity") or "HIGH").upper()
                alert = {
                    "alert_id": str(doc.get("alert_id") or f"ALT-{source.name}"),
                    "timestamp": when,
                    "component": comp,
                    "severity": sev,
                    "message": str(doc["message"]),
                    "title": str(doc.get("title") or ""),
                    "sla_breach": bool(doc["sla_breach"]) if "sla_breach" in doc else None,  # unknown unless stated
                }
                records.append(
                    _make_record(
                        seq=seq,
                        incident_id=source.incident_id,
                        source_name=source.name,
                        source_type="alert",
                        source_locator={"file": file_label, "document_index": idx},
                        event_time=when,
                        ingested_at=now,
                        component=comp,
                        content=alert["message"],
                        metadata={"raw": alert, "severity": sev},
                    )
                )
                continue
            if isinstance(doc, dict):
                if any(k in doc for k in ("alerts", "logs", "metrics", "configs", "changes", "execution_history", "dependencies")):
                    sub_src = IngestionSource(
                        name=source.name,
                        raw_data=doc,
                        file_path=file_label,
                        incident_id=source.incident_id,
                        default_component=source.default_component,
                    )
                    records.extend(JsonBundleAdapter().extract(sub_src))
                    continue
                comp = str(
                    doc.get("component")
                    or (doc.get("metadata") or {}).get("name")
                    or source.default_component
                )
                content = yaml.safe_dump(doc, sort_keys=False).strip()
                records.append(
                    _make_record(
                        seq=seq,
                        incident_id=source.incident_id,
                        source_name=source.name,
                        source_type="config",
                        source_locator={"file": file_label, "document_index": idx},
                        event_time=str(doc.get("timestamp") or now),
                        ingested_at=now,
                        component=comp,
                        content=content,
                        metadata={"raw": doc},
                    )
                )
            else:
                records.append(
                    _make_record(
                        seq=seq,
                        incident_id=source.incident_id,
                        source_name=source.name,
                        source_type="config",
                        source_locator={"file": file_label, "document_index": idx},
                        event_time=now,
                        ingested_at=now,
                        component=source.default_component,
                        content=str(doc),
                    )
                )
        return records


class CsvTelemetryAdapter:
    """Deterministic adapter for CSV metrics, execution records, and structured tabular logs."""

    def can_handle(self, source: IngestionSource) -> bool:
        if source.name.lower().endswith(".csv"):
            return True
        lines = [ln.strip() for ln in source.content.splitlines() if ln.strip()]
        if len(lines) >= 2 and "," in lines[0] and not lines[0].startswith("{"):
            hdr = lines[0].lower()
            return any(tok in hdr for tok in ("timestamp", "metric", "component", "service", "status", "duration", "level", "message"))
        return False

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        now = utc_now_iso()
        file_label = source.file_path or source.name or "telemetry.csv"
        reader = csv.DictReader(io.StringIO(source.content.strip()))
        records: list[NormalizedEvidenceRecord] = []
        for idx, row in enumerate(reader, start=1):
            clean_row = {str(k).strip(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k is not None}
            comp = str(
                clean_row.get("component")
                or clean_row.get("pipeline")
                or clean_row.get("service")
                or source.default_component
            )
            ts = str(clean_row.get("timestamp") or clean_row.get("time") or clean_row.get("event_time") or now)

            if "upstream" in clean_row and "downstream" in clean_row:
                up, down = str(clean_row["upstream"]), str(clean_row["downstream"])
                records.append(
                    _make_record(
                        seq=idx,
                        incident_id=source.incident_id,
                        source_name=source.name,
                        source_type="lineage",
                        source_locator={"file": file_label, "row_number": idx, "line_number": idx + 1},
                        event_time=now,
                        ingested_at=now,
                        component=down,
                        content=f"{up} feeds {down}",
                        metadata={"upstream": up, "downstream": down, "relationship": str(clean_row.get("relationship") or "feeds")},
                    )
                )
                continue
            if "metric_name" in clean_row or "metric" in clean_row or ("value" in clean_row and "baseline" in clean_row):
                mname = str(clean_row.get("metric_name") or clean_row.get("metric") or "metric")
                val = clean_row.get("value")
                base = clean_row.get("baseline")
                unit = clean_row.get("unit", "")
                content = str(clean_row.get("note") or f"{mname}={val}{unit} (baseline={base}{unit})")
                stype = "metrics"
            elif "run_id" in clean_row or ("status" in clean_row and "duration_s" in clean_row):
                stype = "metadata"
                content = (
                    f"Run {clean_row.get('run_id', idx)} status={clean_row.get('status', 'UNKNOWN')}, "
                    f"duration={clean_row.get('duration_s', '?')}s. {clean_row.get('error', '')}"
                ).strip()
            else:
                stype = "logs"
                content = str(clean_row.get("message") or json.dumps(clean_row, default=str))

            records.append(
                _make_record(
                    seq=idx,
                    incident_id=source.incident_id,
                    source_name=source.name,
                    source_type=stype,
                    source_locator={"file": file_label, "row_number": idx, "line_number": idx + 1},
                    event_time=ts,
                    ingested_at=now,
                    component=comp,
                    content=content,
                    metadata={"raw": clean_row},
                )
            )
        return records


class TraceSpanAdapter:
    """Deterministic adapter for trace/span exports (OpenTelemetry / Jaeger JSON)."""

    def can_handle(self, source: IngestionSource) -> bool:
        data = source.raw_data
        if data is None and source.content.strip().startswith(("{", "[")):
            try:
                data = json.loads(source.content)
            except Exception:
                return False
        if isinstance(data, dict) and isinstance(data.get("spans"), list):
            return True
        if isinstance(data, list) and data and isinstance(data[0], dict) and ("span_id" in data[0] or "trace_id" in data[0]):
            return True
        return False

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        now = utc_now_iso()
        file_label = source.file_path or source.name or "traces.json"
        data = source.raw_data if source.raw_data is not None else json.loads(source.content)
        spans = data.get("spans", []) if isinstance(data, dict) else data
        records: list[NormalizedEvidenceRecord] = []
        span_service_by_id: dict[str, str] = {}
        for sp in spans:
            if isinstance(sp, dict) and sp.get("span_id"):
                span_service_by_id[str(sp["span_id"])] = str(sp.get("service") or sp.get("component") or "unknown")

        seq = 0
        for idx, sp in enumerate(spans):
            if not isinstance(sp, dict):
                continue
            seq += 1
            svc = str(sp.get("service") or sp.get("component") or source.default_component)
            op = str(sp.get("operation") or sp.get("name") or "span")
            status = str(sp.get("status") or "OK").upper()
            dur = sp.get("duration_ms") or sp.get("latency_ms") or "?"
            err = str(sp.get("error") or sp.get("status_message") or "")
            content = f"Span {op} on {svc} status={status} duration_ms={dur} {err}".strip()
            records.append(
                _make_record(
                    seq=seq,
                    incident_id=source.incident_id,
                    source_name=source.name,
                    source_type="logs" if status in {"ERROR", "FAILED", "TIMEOUT"} else "metrics",
                    source_locator={"file": file_label, "span_index": idx, "trace_id": sp.get("trace_id"), "span_id": sp.get("span_id")},
                    event_time=str(sp.get("timestamp") or sp.get("start_time") or now),
                    ingested_at=now,
                    component=svc,
                    content=content,
                    metadata={"raw": sp, "severity": "ERROR" if status in {"ERROR", "FAILED"} else "INFO"},
                )
            )
            parent_id = sp.get("parent_span_id")
            if parent_id and str(parent_id) in span_service_by_id:
                parent_svc = span_service_by_id[str(parent_id)]
                if parent_svc != svc:
                    seq += 1
                    records.append(
                        _make_record(
                            seq=seq,
                            incident_id=source.incident_id,
                            source_name=source.name,
                            source_type="lineage",
                            source_locator={"file": file_label, "span_index": idx},
                            event_time=str(sp.get("timestamp") or now),
                            ingested_at=now,
                            component=parent_svc,
                            content=f"{parent_svc} --[calls]--> {svc}",
                            metadata={"upstream": parent_svc, "downstream": svc, "relationship": "calls"},
                        )
                    )
        return records


class RepositoryDiffAdapter:
    """Deterministic adapter for unified git diffs (.diff / .patch)."""

    def can_handle(self, source: IngestionSource) -> bool:
        name = source.name.lower()
        if name.endswith((".diff", ".patch")):
            return True
        txt = source.content.lstrip()
        return txt.startswith("diff --git ") or ("\n--- a/" in txt and "\n+++ b/" in txt) or (txt.startswith("--- a/") and "\n+++ b/" in txt)

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        now = utc_now_iso()
        file_label = source.file_path or source.name or "changes.diff"
        return [
            _make_record(
                seq=1,
                incident_id=source.incident_id,
                source_name=source.name,
                source_type="git_diff",
                source_locator={"file": file_label, "line_start": 1, "line_end": len(source.content.splitlines())},
                event_time=_extract_ts(source.content, now),
                ingested_at=now,
                component=source.default_component,
                content=source.content,
                metadata={"file": file_label},
            )
        ]


def _yaml_ts(v: Any, fallback: str) -> str:
    """YAML turns unquoted ISO timestamps into datetime objects; render them back as ISO-8601 'Z' strings."""
    if v is None or v == "":
        return fallback
    if hasattr(v, "isoformat"):
        out = v.isoformat()
        return out.replace("+00:00", "Z") if "+00:00" in out else (out if "T" not in out or out.endswith("Z") else out + "Z")
    return str(v)


def _parse_text_source(source: IngestionSource, *, as_log_file: bool) -> list[NormalizedEvidenceRecord]:
    """
    Line-aware extraction for logs, on-call tickets and chat excerpts. Every record keeps the line's original
    wording, its own timestamp, the component named on the line, and a file/line source reference.
    Explicit statements in prose become lineage and Kubernetes-secret records; everything else is a ticket note.
    """
    now = utc_now_iso()
    file_label = source.file_path or source.name or "input.txt"
    text = source.content
    year = tp.year_hint(text, int(now[:4]))

    # group stack-trace continuation lines onto the line above
    grouped: list[tuple[int, int, str]] = []
    for idx, raw_line in enumerate(text.splitlines(), start=1):
        if not raw_line.strip():
            continue
        if grouped and _STACK_CONT_RE.match(raw_line) and not _ISO_TS_RE.match(raw_line.lstrip()):
            a, _, prev = grouped[-1]
            grouped[-1] = (a, idx, f"{prev}\n{raw_line}")
        else:
            grouped.append((idx, idx, raw_line.strip()))

    parsed = [(a, b, blk, tp.parse_log_line(blk.splitlines()[0], year)) for a, b, blk in grouped]
    all_edges = tp.extract_lineage(text)
    known = sorted({p.component for *_, p in parsed if p} | {n for e in all_edges for n in e})

    records: list[NormalizedEvidenceRecord] = []

    def add(stype: str, l_start: int, l_end: int, when: str, comp: str, content: str, meta: dict[str, Any]) -> None:
        records.append(
            _make_record(
                seq=len(records) + 1,
                incident_id=source.incident_id,
                source_name=source.name,
                source_type=stype,
                source_locator={"file": file_label, "line_start": l_start, "line_end": l_end},
                event_time=when or now,
                ingested_at=now,
                component=comp or source.default_component,
                content=content,
                metadata=meta,
            )
        )

    header_ts, header_line = "", ""
    for l_start, l_end, block, p in parsed:
        first = block.splitlines()[0]
        hdr = tp.is_ticket_header(first)
        if hdr:
            header_ts, header_line = hdr, first
            continue
        if p:
            msg = p.message + ("\n" + "\n".join(block.splitlines()[1:]) if "\n" in block else "")
            add("logs", l_start, l_end, p.timestamp, p.component, msg,
                {"severity": p.level, "level": p.level, "raw_line": p.raw})
            continue

        edges = tp.extract_lineage(block)
        fact = tp.extract_secret_fact(block, year)
        if edges:
            for u, d in edges:
                add("lineage", l_start, l_end, header_ts or now, d, f"{u} feeds {d}",
                    {"upstream": u, "downstream": d, "relationship": "feeds", "stated_text": block})
            continue
        if fact:
            comp = tp.resolve_component(fact.subject, known) or tp.mention_component(block, known)
            add("config", l_start, l_end, fact.last_updated_iso, comp,
                block,
                {"raw": {"kind": "k8s_secret", "secret": fact.secret, "last_updated": fact.last_updated,
                         "consumer": comp, "file": f"k8s/secret/{fact.secret}", "summary": f"Kubernetes secret '{fact.secret}' last updated {fact.last_updated}"},
                 "secret": fact.secret, "last_updated": fact.last_updated})
            continue
        if as_log_file:
            lvl = tp.infer_level(block)
            add("logs", l_start, l_end, _extract_ts(block, now), source.default_component, block,
                {"severity": lvl, "level": lvl})
            continue
        content = f"{header_line} {block}".strip() if header_line else block
        when = header_ts or _extract_ts(block, now)
        header_ts, header_line = "", ""
        add("ticket", l_start, l_end, when, tp.mention_component(block, known), content,
            {"severity": tp.infer_level(block), "reporter_statement": True})
    return records


class PlainTextLogAdapter:
    """Deterministic line/stack-trace preserving adapter for application logs, tickets and chat excerpts."""

    def can_handle(self, source: IngestionSource) -> bool:
        name = source.name.lower()
        if name.endswith((".log", ".out")):
            return True
        lines = source.content.splitlines()
        return any(_ISO_TS_RE.search(ln) or any(lvl in ln.upper() for lvl in ("ERROR", "WARN", "CRITICAL", "TRACEBACK", "EXCEPTION")) for ln in lines[:20])

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        return _parse_text_source(source, as_log_file=source.name.lower().endswith((".log", ".out")))


class FreeTextTicketAdapter:
    """Fallback deterministic adapter for free-text tickets, notes, and unstructured signals."""

    def can_handle(self, source: IngestionSource) -> bool:
        return bool(source.content.strip())

    def extract(self, source: IngestionSource) -> Iterable[NormalizedEvidenceRecord]:
        records = _parse_text_source(source, as_log_file=False)
        if records:
            return records
        now = utc_now_iso()
        file_label = source.file_path or source.name or "ticket.txt"
        txt = source.content.strip()
        return [
            _make_record(
                seq=1,
                incident_id=source.incident_id,
                source_name=source.name,
                source_type="ticket",
                source_locator={"file": file_label, "line_start": 1, "line_end": len(txt.splitlines())},
                event_time=_extract_ts(txt, now),
                ingested_at=now,
                component=source.default_component,
                content=txt,
                metadata={"severity": _infer_level(txt)},
            )
        ]
