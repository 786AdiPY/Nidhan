from __future__ import annotations

import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from backend.models import EvidenceItem

_TOKEN_RE = re.compile(r"[a-zA-Z0-9_.\-/]+")
_NORM_NUM_RE = re.compile(r"\b\d+(?:\.\d+)?\b")
_NORM_HEX_RE = re.compile(r"\b[0-9a-f]{8,}\b", re.IGNORECASE)

_SOURCE_RELIABILITY: dict[str, float] = {
    "git_diff": 0.95,
    "config": 0.94,
    "metadata": 0.90,
    "cloud_status": 0.90,
    "source_data": 0.88,
    "lineage": 0.86,
    "logs": 0.82,
    "metrics": 0.80,
    "ticket": 0.70,
    "prior_incident": 0.55,
}


def _parse_iso(ts: str) -> Optional[datetime]:
    if not ts:
        return None
    s = ts.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _tokenize(text: str) -> list[str]:
    return [t.lower() for t in _TOKEN_RE.findall(text or "") if len(t) > 1]


def _normalize_log_pattern(text: str) -> str:
    s = _NORM_HEX_RE.sub("<ID>", text or "")
    s = _NORM_NUM_RE.sub("<N>", s)
    return " ".join(s.lower().split())


class EvidenceDiscovery:
    """
    Shared backend Evidence Discovery Engine providing:
      - Metadata filtering (incident, component, time range, source_type, severity, run_id)
      - Lexical + BM25 keyword search with exact error/identifier boosting
      - Dependency/lineage traversal for related upstream/downstream components
      - Multi-signal ranking with provenance locators & ranking explanations
      - Minimal token controls: event pattern deduplication, bounded time-window filtering,
        and compact agent-specific context packaging
    """

    def __init__(self, memory_repo: Any = None) -> None:
        self._memory = memory_repo
        self._ephemeral_evidence: dict[str, list[EvidenceItem]] = {}
        self._ephemeral_deps: dict[str, list[dict[str, Any]]] = {}

    def index_incident(
        self,
        incident_id: str,
        evidence: list[EvidenceItem],
        dependencies: list[dict[str, Any]] | None = None,
    ) -> None:
        self._ephemeral_evidence[incident_id] = list(evidence)
        if dependencies is not None:
            self._ephemeral_deps[incident_id] = list(dependencies)

    def _load_evidence(self, incident_id: str) -> list[EvidenceItem]:
        if self._memory is not None and hasattr(self._memory, "get_incident_evidence"):
            persisted = self._memory.get_incident_evidence(incident_id)
            if persisted:
                return persisted
        return list(self._ephemeral_evidence.get(incident_id, []))

    def _load_deps(self, incident_id: str) -> list[dict[str, Any]]:
        if self._memory is not None and hasattr(self._memory, "get_incident_dependencies"):
            persisted = self._memory.get_incident_dependencies(incident_id)
            if persisted:
                return persisted
        return list(self._ephemeral_deps.get(incident_id, []))

    def get_by_ids(self, incident_id: str, evidence_ids: list[str]) -> list[EvidenceItem]:
        wanted = set(evidence_ids)
        return [e for e in self._load_evidence(incident_id) if e.evidence_id in wanted]

    def related_components(
        self,
        incident_id: str,
        component: str,
        max_hops: int = 2,
    ) -> dict[str, Any]:
        deps = self._load_deps(incident_id)
        adj: dict[str, list[str]] = {}
        rev: dict[str, list[str]] = {}
        for d in deps:
            u = str(d.get("upstream", "")).strip()
            v = str(d.get("downstream", "")).strip()
            if u and v:
                adj.setdefault(u, []).append(v)
                rev.setdefault(v, []).append(u)

        distances: dict[str, int] = {component: 0}
        upstream: list[str] = []
        downstream: list[str] = []

        # BFS upstream
        q_up: list[tuple[str, int]] = [(component, 0)]
        while q_up:
            curr, dist = q_up.pop(0)
            if dist >= max_hops:
                continue
            for nxt in rev.get(curr, []):
                if nxt not in upstream and nxt != component:
                    upstream.append(nxt)
                    distances[nxt] = min(distances.get(nxt, 99), dist + 1)
                    q_up.append((nxt, dist + 1))

        # BFS downstream
        q_dn: list[tuple[str, int]] = [(component, 0)]
        while q_dn:
            curr, dist = q_dn.pop(0)
            if dist >= max_hops:
                continue
            for nxt in adj.get(curr, []):
                if nxt not in downstream and nxt != component:
                    downstream.append(nxt)
                    distances[nxt] = min(distances.get(nxt, 99), dist + 1)
                    q_dn.append((nxt, dist + 1))

        return {
            "component": component,
            "upstream": upstream,
            "downstream": downstream,
            "distances": distances,
        }

    def search(
        self,
        incident_id: str,
        query: str = "",
        filters: dict[str, Any] | None = None,
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        flt = filters or {}
        items = self._load_evidence(incident_id)
        if not items:
            return []

        comp_filter = str(flt.get("component") or flt.get("service") or "").strip().lower()
        source_types = flt.get("source_type")
        if isinstance(source_types, str):
            source_type_set = {source_types.lower()}
        elif isinstance(source_types, (list, set, tuple)):
            source_type_set = {str(s).lower() for s in source_types}
        else:
            source_type_set = set()
        sev_filter = str(flt.get("severity") or "").strip().upper()
        run_id_filter = str(flt.get("run_id") or "").strip()

        tr = flt.get("time_range") or {}
        dt_from = _parse_iso(str(tr.get("from") or "")) if isinstance(tr, dict) else None
        dt_to = _parse_iso(str(tr.get("to") or "")) if isinstance(tr, dict) else None
        anchor_dt = _parse_iso(str(flt.get("anchor_time") or ""))

        rel_info = (
            self.related_components(incident_id, comp_filter, max_hops=2)
            if comp_filter
            else {"distances": {}}
        )
        rel_distances: dict[str, int] = {
            str(k).lower(): int(v) for k, v in (rel_info.get("distances") or {}).items()
        }

        # 1. Metadata Filtering
        candidates: list[EvidenceItem] = []
        for ev in items:
            if source_type_set and ev.source_type.lower() not in source_type_set:
                continue
            if sev_filter and sev_filter not in ev.title.upper() and sev_filter not in ev.content.upper():
                continue
            if run_id_filter and run_id_filter not in ev.content and run_id_filter not in ev.source_ref:
                continue
            if dt_from or dt_to:
                ev_dt = _parse_iso(ev.timestamp)
                if ev_dt:
                    if dt_from and ev_dt < dt_from:
                        continue
                    if dt_to and ev_dt > dt_to:
                        continue
            if comp_filter:
                ev_comp = ev.component.lower()
                is_related = ev_comp in rel_distances
                if (
                    comp_filter not in ev_comp
                    and comp_filter not in ev.content.lower()
                    and not is_related
                ):
                    continue
            candidates.append(ev)

        if not candidates:
            return []

        # 2. Keyword + BM25 lexical scoring
        q_tokens = _tokenize(query)
        bm25_scores: list[float] = [0.0] * len(candidates)
        if q_tokens:
            docs = [_tokenize(f"{c.title} {c.component} {c.source_type} {c.content}") for c in candidates]
            try:
                from rank_bm25 import BM25Okapi  # type: ignore

                if len(docs) >= 2 and any(docs):
                    bm = BM25Okapi(docs)
                    raw_scores = bm.get_scores(q_tokens)
                    max_s = max([float(s) for s in raw_scores] + [1e-9])
                    bm25_scores = [max(0.0, float(s) / max_s) for s in raw_scores]
                else:
                    raise ValueError("Single doc fallback")
            except Exception:
                q_set = set(q_tokens)
                for idx, doc_toks in enumerate(docs):
                    overlap = len(q_set & set(doc_toks))
                    bm25_scores[idx] = overlap / max(1, len(q_set))

        # Determine anchor timestamp if not supplied
        if anchor_dt is None:
            parsed_times = [_parse_iso(c.timestamp) for c in candidates]
            valid_times = [dt for dt in parsed_times if dt is not None]
            if valid_times:
                anchor_dt = max(valid_times)

        # 3. Multi-signal ranking
        ranked: list[dict[str, Any]] = []
        q_low = query.lower().strip()
        for idx, ev in enumerate(candidates):
            reasons: list[str] = []
            lexical = bm25_scores[idx]
            if q_low and (q_low in ev.content.lower() or q_low in ev.title.lower()):
                lexical = min(1.0, lexical + 0.35)
                reasons.append("exact_phrase_match")
            elif lexical > 0.25:
                reasons.append("keyword_bm25_match")

            # Component & dependency proximity
            ev_comp_l = ev.component.lower()
            if not comp_filter:
                comp_score = 0.5
            elif comp_filter in ev_comp_l:
                comp_score = 1.0
                reasons.append("direct_component_match")
            elif ev_comp_l in rel_distances:
                dist = rel_distances[ev_comp_l]
                comp_score = max(0.3, 1.0 - 0.3 * dist)
                reasons.append(f"dependency_hop_{dist}")
            else:
                comp_score = 0.2

            # Time proximity (exponential decay over 120 minutes)
            time_score = 0.5
            ev_dt = _parse_iso(ev.timestamp)
            if anchor_dt and ev_dt:
                diff_min = abs((anchor_dt - ev_dt).total_seconds()) / 60.0
                time_score = math.exp(-diff_min / 90.0)
                if diff_min <= 20.0:
                    reasons.append("close_to_incident_window")

            reliability = _SOURCE_RELIABILITY.get(ev.source_type, 0.7)
            if ev.prompt_injection_detected:
                reliability *= 0.25
                reasons.append("quarantined_untrusted_text")

            if not q_tokens:
                score = 0.35 * ev.relevance_score + 0.30 * comp_score + 0.20 * time_score + 0.15 * reliability
            else:
                score = (
                    0.44 * lexical
                    + 0.20 * comp_score
                    + 0.14 * time_score
                    + 0.12 * reliability
                    + 0.10 * ev.relevance_score
                )

            ranked.append(
                {
                    "evidence_id": ev.evidence_id,
                    "source_type": ev.source_type,
                    "source_ref": ev.source_ref,
                    "source_locator": ev.source_locator or {"source_ref": ev.source_ref},
                    "component": ev.component,
                    "timestamp": ev.timestamp,
                    "title": ev.title,
                    "content": ev.content,
                    "rank_score": round(score, 4),
                    "ranking_reasons": reasons or ["baseline_relevance"],
                    "prompt_injection_detected": ev.prompt_injection_detected,
                    "evidence": ev,
                }
            )

        ranked.sort(key=lambda r: r["rank_score"], reverse=True)
        return ranked[: max(1, limit)]

    @staticmethod
    def compress_repeated_events(evidence: list[EvidenceItem]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        """
        Deterministically collapse repeated log/telemetry patterns into compact summaries
        with occurrence counts, time ranges, and preserved representative evidence IDs.
        Original raw EvidenceItem records remain intact in the evidence store.
        """
        clusters: dict[tuple[str, str, str], dict[str, Any]] = {}
        order: list[tuple[str, str, str]] = []

        for ev in evidence:
            if ev.source_type in {"logs", "metrics"} and not ev.prompt_injection_detected:
                pat = _normalize_log_pattern(ev.content)
                key = (ev.source_type, ev.component, pat)
            else:
                key = (ev.source_type, ev.component, ev.evidence_id)

            if key not in clusters:
                clusters[key] = {
                    "representative_evidence_id": ev.evidence_id,
                    "evidence_ids": [ev.evidence_id],
                    "source_type": ev.source_type,
                    "component": ev.component,
                    "first_timestamp": ev.timestamp,
                    "last_timestamp": ev.timestamp,
                    "occurrence_count": ev.occurrence_count,
                    "title": ev.title,
                    "content_preview": ev.content[:260],
                }
                order.append(key)
            else:
                c = clusters[key]
                c["evidence_ids"].append(ev.evidence_id)
                c["occurrence_count"] += ev.occurrence_count
                if ev.timestamp and (not c["first_timestamp"] or ev.timestamp < c["first_timestamp"]):
                    c["first_timestamp"] = ev.timestamp
                if ev.timestamp and (not c["last_timestamp"] or ev.timestamp > c["last_timestamp"]):
                    c["last_timestamp"] = ev.timestamp

        summaries = [clusters[k] for k in order]
        raw_chars = sum(len(e.content) for e in evidence)
        compact_chars = sum(len(s["content_preview"]) for s in summaries)
        stats = {
            "raw_items": len(evidence),
            "deduplicated_clusters": len(summaries),
            "collapsed_repeats": max(0, len(evidence) - len(summaries)),
            "raw_chars": raw_chars,
            "compact_chars": compact_chars,
        }
        return summaries, stats

    @staticmethod
    def filter_time_window(
        evidence: list[EvidenceItem],
        anchor_time: str,
        *,
        before_minutes: int = 90,
        after_minutes: int = 30,
    ) -> list[EvidenceItem]:
        anchor = _parse_iso(anchor_time)
        if not anchor:
            return list(evidence)
        low = anchor - timedelta(minutes=before_minutes)
        high = anchor + timedelta(minutes=after_minutes)
        out: list[EvidenceItem] = []
        for ev in evidence:
            if ev.source_type in {"lineage", "prior_incident", "git_diff", "config"}:
                out.append(ev)
                continue
            dt = _parse_iso(ev.timestamp)
            if dt is None or (low <= dt <= high):
                out.append(ev)
        return out

    def build_compact_agent_context(
        self,
        *,
        incident_id: str,
        title: str,
        evidence: list[EvidenceItem],
        anchor_time: str = "",
        max_items: int = 16,
    ) -> dict[str, Any]:
        windowed = self.filter_time_window(evidence, anchor_time) if anchor_time else list(evidence)
        clean = [e for e in windowed if not e.prompt_injection_detected]
        compressed, stats = self.compress_repeated_events(clean)
        # Prioritize causal triggers & high relevance items within bounded limit
        priority_order = {"git_diff": 0, "config": 1, "cloud_status": 2, "metadata": 3, "logs": 4, "metrics": 5}
        compressed.sort(key=lambda s: (priority_order.get(s["source_type"], 6), -s["occurrence_count"]))
        return {
            "incident_id": incident_id,
            "title": title,
            "evidence_summaries": compressed[:max_items],
            "token_control_stats": stats,
        }


def evaluate_retrieval(
    retrieved_ids: list[str],
    relevant_ids: list[str],
    *,
    k: int = 10,
) -> dict[str, float]:
    top_k = retrieved_ids[:k]
    rel_set = set(relevant_ids)
    hits = [eid for eid in top_k if eid in rel_set]
    precision = len(hits) / max(1, len(top_k))
    recall = len(hits) / max(1, len(rel_set))
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    mrr = 0.0
    for rank, eid in enumerate(top_k, start=1):
        if eid in rel_set:
            mrr = 1.0 / rank
            break
    return {
        "precision_at_k": round(precision, 4),
        "recall_at_k": round(recall, 4),
        "f1_at_k": round(f1, 4),
        "mrr": round(mrr, 4),
    }
