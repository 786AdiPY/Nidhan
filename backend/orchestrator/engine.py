from __future__ import annotations

import hashlib
import re
import time
import uuid
from typing import Any, Callable, Optional

from backend.discovery import EvidenceDiscovery
from backend.guardrails import (
    compute_diagnosis_confidence,
    detect_prompt_injection,
    enforce_cited_claims,
    redact_structure,
)
from backend.ingestion import FlexibleIngestor
from backend.models import (
    AgentEvent,
    ApprovalPackage,
    AuditEntry,
    CausalEdge,
    CausalNode,
    ConfidenceBreakdown,
    CounterfactualScenario,
    DependencyTrace,
    EvidenceItem,
    GuardrailReport,
    Hypothesis,
    IncidentRecord,
    IncidentStatus,
    PlatformConfig,
    PlaybookDefinition,
    RemediationRecommendation,
    RootCauseAnalysis,
    RunMetrics,
    Severity,
    TimelineEvent,
    utc_now_iso,
)
from backend.orchestrator.llm_client import (
    get_llm_status,
    LLM_MODES,
    NO_KEY_MESSAGE,
    LLMUnavailableError,
    NotAnIncidentError,
    last_llm_error,
    rule_based_allowed,
    llm_detection_agent,
    llm_hypothesis_and_challenge_agent,
    llm_rca_and_remediation_agent,
    optional_llm_synthesize,
    pop_llm_call_log,
)
from backend.orchestrator.planner import InvestigationPlanner
from backend.orchestrator.resolution import design_resolution
from backend.orchestrator.llm_client import call_llm_json_detailed
from backend.orchestrator.tools import ReadOnlyToolkit
from backend.playbooks.registry import PlaybookRegistry


_CRED_RE = re.compile(r"credential|secret|password|authenticat|rotat", re.I)


def _is_credential(h: Any) -> bool:
    return bool(h is not None and h.requires_verification and _CRED_RE.search(f"{h.title} {h.description}"))


_CODE_ERR_RE = re.compile(
    r"type ?error|typeerror|exception|traceback|cannot cast|could not convert|invalid literal|syntax|keyerror|"
    r"attributeerror|null ?pointer|division by zero|zero_divide|schema|column|data ?type|parse error|parsing|"
    r"not a number|cast|string amount|unexpected type",
    re.I,
)
_EVIDENCE_KINDS = {"logs", "metrics", "metadata", "git_diff", "config", "source_data", "lineage", "cloud_status"}
_KIND_ASK = {
    "logs": "Error/audit logs from the affected component around the failure window",
    "metrics": "Metrics for the affected component vs its baseline",
    "metadata": "Run history/metadata for the affected job",
    "source_data": "A sample of the source data the failing step read",
}


# Fallback only (rule-based path, or the model gave no evidence_kinds_expected): keyword guesses at the failure kind.
_CONFIG_RE = re.compile(
    r"schedul|cron|sensor|lifecycle|retention|polic|terraform|\.tf\b|certificate|ssl|tls|expired|permission|iam|"
    r"access|manual|console|delete from|principal|rate.?limit|429|pagination|truncat|deleted",
    re.I,
)
_DATA_RE = re.compile(r"row count|rows_loaded|missing rows|dropped|duplicate|stale|freshness|below|above|mismatch|silent|ledger|timezone", re.I)


def _evidence_profile(playbook: Any, lead: Any) -> str:
    """Which kinds of evidence this failure could actually produce, so the verifier never demands the impossible
    (e.g. latency metrics for a type error)."""
    if lead is not None and _is_credential(lead):
        return "credential"
    text = f"{getattr(lead, 'title', '')} {getattr(lead, 'description', '')}" if lead is not None else ""
    cid = getattr(playbook, "class_id", "")
    if cid in {"schema_contract_changes", "sql_transformation_errors", "framework_application_defects"} or _CODE_ERR_RE.search(text):
        return "code"
    if cid in {"infrastructure_config_changes", "auth_permissions_connectivity", "api_rate_limits_dependencies"} or _CONFIG_RE.search(text):
        return "config"
    if cid == "data_quality_source_conditions" or _DATA_RE.search(text):
        return "data"
    return "runtime"


# profile -> evidence pillars it needs (each pillar is satisfied by any one of its source types) + what to ask for
_PROFILE_PILLARS: dict[str, list[tuple[set[str], str]]] = {  # empty ask = optional
    "credential": [({"logs"}, "Authentication/error logs from the failing component around the failure window")],
    "code": [({"logs"}, "The error log or stack trace from the failing step")],
    # config/schedule/certificate/permission/manual-action faults show up in logs + the change or audit record, never in latency metrics
    "config": [({"logs"}, "The error or audit log from the affected component around the failure window")],
    "data": [({"metrics", "metadata", "source_data"}, "Row counts or data-quality metrics for the affected table vs its baseline")],
    "runtime": [
        ({"logs"}, "Error/execution logs from the failing component around the failure window"),
        ({"metrics"}, "Resource or latency metrics for the failing component vs baseline"),
        ({"metadata"}, ""),  # counts toward coverage, but its absence is not reported as a gap
    ],
}


def _pb_label(playbook: Any) -> str:
    """Never leak the generic fallback template name into user-facing text."""
    return "an unclassified failure" if getattr(playbook, "is_fallback", False) else playbook.name


_ID_TOKEN = re.compile(r"[A-Za-z]*[_0-9][A-Za-z_0-9]{2,}|\b[A-Z]{3,}\b")


def _corroborating_ids(h: Hypothesis, ledger: list[EvidenceItem], limit: int = 3) -> list[str]:
    """Evidence naming the same concrete identifiers as the hypothesis (e.g. event_ts, IST) that it failed to cite."""
    toks = {t.lower() for t in _ID_TOKEN.findall(f"{h.title} {h.description}") if len(t) >= 3}
    if len(toks) < 2:
        return []
    have = set(h.supporting_evidence_ids) | set(h.contradicting_evidence_ids)
    scored: list[tuple[int, str]] = []
    for e in ledger:
        if e.evidence_id in have or e.prompt_injection_detected or e.source_type in {"prior_incident", "lineage"}:
            continue
        text = f"{e.title} {e.content}".lower()
        hits = sum(1 for t in toks if t in text)
        if hits >= 2:
            scored.append((hits, e.evidence_id))
    scored.sort(key=lambda x: -x[0])
    return [eid for _, eid in scored[:limit]]


def _sanitize_hypotheses(hyps: list[Hypothesis], ledger: list[EvidenceItem]) -> None:
    """Whatever produced the hypotheses: memory recalls are hints only, and one item cannot both support and contradict."""
    memory = {e.evidence_id for e in ledger if e.source_type == "prior_incident"}
    for h in hyps:
        h.contradicting_evidence_ids = [x for x in dict.fromkeys(h.contradicting_evidence_ids) if x not in memory]
        h.supporting_evidence_ids = [x for x in dict.fromkeys(h.supporting_evidence_ids) if x not in memory and x not in h.contradicting_evidence_ids]


def _downstream_of(deps: list[dict[str, Any]], start: str) -> list[str]:
    kids: dict[str, list[str]] = {}
    for d in deps:
        u, v = str(d.get("upstream", "")).strip(), str(d.get("downstream", "")).strip()
        if u and v:
            kids.setdefault(u, []).append(v)
    out: list[str] = []
    queue = list(kids.get(start, []))
    while queue:
        cur = queue.pop(0)
        if cur != start and cur not in out:
            out.append(cur)
            queue.extend(kids.get(cur, []))
    return out


def _ensure_alternative(hyps: list[Hypothesis], deps: list[dict[str, Any]], first_affected: str, class_id: str, loop: int) -> list[Hypothesis]:
    """A single hypothesis means nothing was challenged: add the obvious alternative (the upstream input was already bad)."""
    live = [h for h in hyps if h.status != "REFUTED"]
    if len(hyps) >= 2 or not live:
        return hyps
    lead = max(live, key=lambda h: h.confidence)
    comp = lead.suspected_component or first_affected
    ups = [str(d.get("upstream", "")).strip() for d in deps if str(d.get("downstream", "")).strip() == comp and str(d.get("upstream", "")).strip()]
    if not ups:
        return hyps
    up = ups[0]
    return [
        *hyps,
        Hypothesis(
            hypothesis_id=f"H-{len(hyps) + 1}",
            title=f"Upstream input '{up}' already contained the problem (not caused by '{comp}')",
            description=f"'{up}' feeds '{comp}'; if it already showed the symptom, the fault originates before '{comp}'.",
            suspected_component=up,
            failure_class_id=class_id,
            status="OPEN",
            confidence=0.2,
            challenger_notes=[f"No retrieved evidence describes the state of '{up}', so this alternative is unresolved, not refuted."],
            created_at_loop=loop,
            unverified_assumptions=[f"Check whether '{up}' already shows the same symptom (read-only query)."],
            requires_verification=True,
        ),
    ]


class AgentOrchestrator:
    """
    Framework-driven 8-Agent Orchestrator:
      Detection -> Investigation Planner -> Investigation -> Hypothesis Generator
      -> Challenger -> Verifier (loops dynamically when evidence is thin/conflicting)
      -> RCA Agent -> Remediation Agent -> Approval Agent -> Human Decision Gate.
    """

    def __init__(
        self,
        registry: PlaybookRegistry,
        on_event: Optional[Callable[[AgentEvent], None]] = None,
        on_audit: Optional[Callable[[AuditEntry], None]] = None,
        persistence: Optional[Any] = None,
        hook_engine: Optional[Any] = None,
        connectors: Optional[list[Any]] = None,
        memory: Optional[Any] = None,
        discovery: Optional[EvidenceDiscovery] = None,
        planner: Optional[InvestigationPlanner] = None,
    ) -> None:
        self.persistence = persistence
        self.hook_engine = hook_engine
        self.connectors = connectors or []
        self.registry = registry
        self.on_event = on_event
        self.on_audit = on_audit
        self.memory = memory
        self.discovery = discovery or EvidenceDiscovery(memory)
        self.planner = planner or InvestigationPlanner()

    def _emit_event(
        self,
        incident: IncidentRecord,
        agent: str,
        phase: str,
        event_type: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        ev = AgentEvent(
            event_id=f"EVT-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id=incident.incident_id,
            agent=agent,
            phase=phase,
            event_type=event_type,  # type: ignore[arg-type]
            message=message,
            loop_number=incident.current_loop,
            details=details or {},
        )
        incident.events.append(ev)
        incident.current_agent = agent
        incident.updated_at = ev.timestamp
        if self.on_event:
            self.on_event(ev)
        if self.memory is not None:
            try:
                self.memory.record_agent_event(incident.incident_id, ev, agent=agent if agent != "GuardrailEngine" else "System")
            except Exception:
                pass

    def _emit_audit(
        self,
        incident_id: str,
        actor: str,
        category: str,
        action: str,
        status: str = "OK",
        tokens_used: int = 0,
        latency_ms: float = 0.0,
        details: dict[str, Any] | None = None,
    ) -> None:
        entry = AuditEntry(
            audit_id=f"AUD-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now_iso(),
            incident_id=incident_id,
            actor=actor,
            category=category,  # type: ignore[arg-type]
            action=action,
            status=status,
            tokens_used=tokens_used,
            latency_ms=latency_ms,
            details=details or {},
        )
        if self.on_audit:
            self.on_audit(entry)

    def run_incident(
        self,
        incident: IncidentRecord,
        bundle: dict[str, Any],
        prior_incidents: list[dict[str, Any]],
        config: PlatformConfig,
        additional_loop_request: bool = False,
        reviewer_guidance: str = "",
        step_delay_s: float = 0.0,
        resume_from_checkpoint: bool = False,
    ) -> IncidentRecord:
        started_perf = time.perf_counter()
        started_iso = utc_now_iso()
        run_id = f"RUN-{uuid.uuid4().hex[:8]}"

        # Normalize virtual file maps or raw text payloads via FlexibleIngestor when needed
        if isinstance(bundle, str) or (isinstance(bundle, dict) and isinstance(bundle.get("files"), dict)):
            ing_res = FlexibleIngestor().ingest(bundle, incident_id=incident.incident_id, enable_redaction=config.enable_secret_redaction)
            bundle = ing_res.bundle

        # Sanitize bundle upfront so raw secret material never enters persistent incident state
        sanitized_bundle, initial_redactions, initial_r_types = redact_structure(
            bundle, enabled=config.enable_secret_redaction
        )
        incident.raw_bundle_sanitized = sanitized_bundle

        # Reset run artifacts cleanly for reproducible execution (or preserve on additional investigation / checkpoint resume)
        if resume_from_checkpoint and self.memory is not None:
            persisted_ev = self.memory.get_incident_evidence(incident.incident_id)
            if persisted_ev and not incident.evidence_ledger:
                incident.evidence_ledger = persisted_ev
            persisted_hyp = self.memory.get_hypotheses(incident.incident_id)
            if persisted_hyp and not incident.hypotheses:
                incident.hypotheses = persisted_hyp
            ckpt = self.memory.load_checkpoint(incident.incident_id)
            if ckpt:
                incident.current_loop = max(incident.current_loop, int(ckpt.get("loop_number") or 1))
        elif not additional_loop_request:
            incident.evidence_ledger = []
            incident.tool_calls = []
            incident.hypotheses = []
            incident.timeline = []
            incident.events = []
            incident.current_loop = 1
        else:
            incident.current_loop += 1

        token_counter: dict[str, int] = {
            "prompt": 0,
            "completion": 0,
            "provider_reported_calls": 0,
            "unavailable_calls": 0,
            "mock_calls": 0,
        }

        def add_llm_usage(p: Optional[int], c: Optional[int], measurement: str) -> None:
            if measurement == "mock":
                token_counter["mock_calls"] += 1
                return
            if measurement == "provider_reported" and (p is not None or c is not None):
                token_counter["prompt"] += int(p or 0)
                token_counter["completion"] += int(c or 0)
                token_counter["provider_reported_calls"] += 1
                return
            if measurement == "unavailable":
                token_counter["unavailable_calls"] += 1

        def on_guardrail(category: str, details: dict[str, Any]) -> None:
            self._emit_audit(
                incident.incident_id,
                actor="GuardrailEngine",
                category=category,
                action=f"{category} triggered on {details.get('source_ref') or details.get('operation')}",
                status="ENFORCED",
                details=details,
            )
            self._emit_event(
                incident,
                agent="GuardrailEngine",
                phase="GUARDRAILS",
                event_type="GUARDRAIL_ALERT",
                message=f"[{category}] {details}",
                details=details,
            )

        toolkit = ReadOnlyToolkit(
            bundle=bundle,
            prior_incidents=prior_incidents,
            config=config,
            on_guardrail_event=on_guardrail,
            connectors=self.connectors,
            persistence=self.persistence,
            hook_engine=self.hook_engine,
            incident_id=incident.incident_id,
            discovery=self.discovery,
        )
        if initial_redactions > 0:
            toolkit.total_redactions += initial_redactions
            for rt in initial_r_types:
                if rt not in toolkit.redacted_types:
                    toolkit.redacted_types.append(rt)

        # ------------------------------------------------------------------
        # 1. DETECTION AGENT
        # ------------------------------------------------------------------
        incident.status = IncidentStatus.DETECTING
        self._emit_event(
            incident,
            agent="DetectionAgent",
            phase="DETECTION",
            event_type="STAGE_STARTED",
            message="Ingesting alerts, correlating affected components, and classifying failure domain.",
        )

        alerts = sanitized_bundle.get("alerts") or []
        if not alerts and sanitized_bundle.get("description"):
            alerts = [
                {
                    "alert_id": "ALT-SYNTH-1",
                    "timestamp": utc_now_iso(),
                    "component": sanitized_bundle.get("component") or "unknown_component",
                    "severity": "SEV2",
                    "message": sanitized_bundle.get("description"),
                    "sla_breach": True,
                }
            ]

        incident.correlated_alerts = alerts
        deps = list((sanitized_bundle.get("metadata") or {}).get("dependencies") or sanitized_bundle.get("dependencies") or [])
        if sanitized_bundle.get("kubernetes") or sanitized_bundle.get("k8s"):
            from backend.k8s import analyze_kubernetes_cluster

            k8s_analysis = analyze_kubernetes_cluster(sanitized_bundle)
            existing_pairs = {
                (str(d.get("upstream", "")), str(d.get("downstream", "")))
                for d in deps
                if isinstance(d, dict)
            }
            for edge in k8s_analysis.dependency_edges:
                pair = (str(edge.get("upstream", "")), str(edge.get("downstream", "")))
                if pair not in existing_pairs:
                    deps.append(edge)
                    existing_pairs.add(pair)
        upstream_rank = self._compute_topology_ranks(deps)

        # Determine first affected component from earliest alert / lineage upstream ordering
        sorted_alerts = sorted(alerts, key=lambda a: str(a.get("timestamp", "")))
        alert_components = [str(a.get("component", "unknown")) for a in sorted_alerts if a.get("component")]
        first_affected = alert_components[0] if alert_components else "unknown"
        if alert_components and upstream_rank:
            # Prefer earliest in time, breaking ties or tracing upstream root candidate
            first_affected = min(
                alert_components,
                key=lambda c: (
                    upstream_rank.get(c, 50),
                    next((str(a.get("timestamp", "")) for a in sorted_alerts if a.get("component") == c), ""),
                ),
            )
        incident.first_affected_component = first_affected

        # Build sanitized signal/log corpus for failure-class scoring (zero hardcoding to IDs or table names)
        initial_logs = " ".join(
            str(l.get("message", ""))
            for l in (sanitized_bundle.get("logs") or [])[:12]
            if not detect_prompt_injection(str(l.get("message", "")), enabled=True)
        )
        alert_text = " ".join(f"{a.get('component', '')} {a.get('message', '')}" for a in alerts)
        k8s_raw = sanitized_bundle.get("kubernetes") or sanitized_bundle.get("k8s") or {}
        k8s_tokens: list[str] = []
        if isinstance(k8s_raw, dict) and k8s_raw:
            k8s_tokens.extend(["kubernetes", str(k8s_raw.get("cluster") or ""), str(k8s_raw.get("provider") or "")])
            for pod in (k8s_raw.get("pods") or [])[:8]:
                if isinstance(pod, dict):
                    k8s_tokens.extend([str(pod.get("status") or ""), str(pod.get("reason") or ""), f"exit_code {pod.get('exit_code') or ''}"])
            for dep in (k8s_raw.get("deployments") or [])[:8]:
                if isinstance(dep, dict):
                    k8s_tokens.extend(["deployment", str(dep.get("name") or ""), "memory_limit" if dep.get("memory_limit") else "", "ready_replicas" if dep.get("ready_replicas") is not None else ""])
            for cm in (k8s_raw.get("configmaps") or [])[:6]:
                if isinstance(cm, dict):
                    k8s_tokens.extend(["configmap", str(cm.get("name") or ""), str(cm.get("drift_detected") or "")])
        cfg_text = " ".join(f"{c.get('parameter', '')} {c.get('key', '')}" for c in (sanitized_bundle.get("configs") or [])[:8] if isinstance(c, dict))
        diff_text = " ".join(str(g.get("summary", "")) for g in (sanitized_bundle.get("git_diffs") or [])[:6] if isinstance(g, dict))
        corpus = f"{sanitized_bundle.get('title', '')} {sanitized_bundle.get('description', '')} {alert_text} {initial_logs} {' '.join(k8s_tokens)} {cfg_text} {diff_text}"

        # Ignore false-alarm detection unless there really are zero errors/anomalies AND all alerts are recovered/info
        is_false_alarm = self._detect_false_alarm(alerts, sanitized_bundle)
        incident.is_false_alarm = is_false_alarm

        playbook, class_conf, class_scores = self.registry.classify_text(corpus)
        severity, sev_reason, sev_factors = self._assess_severity(alerts, deps, sanitized_bundle, is_false_alarm)

        llm_stat = get_llm_status(config)
        llm_calls_made = 0
        llm_timings: list[dict[str, Any]] = []
        pop_llm_call_log()  # drop timings left over from a previous run in this process

        def record_llm_timing(stage: str) -> None:
            for entry in pop_llm_call_log():
                llm_timings.append({"stage": stage, **entry})
                retry = f", {entry['attempts'] - 1} retr{'y' if entry['attempts'] == 2 else 'ies'}" if entry["attempts"] > 1 else ""
                self._emit_event(
                    incident, agent="Orchestrator", phase=stage.upper(), event_type="LLM_CALL",
                    message=f"LLM {stage}: {entry['seconds']:.1f}s ({entry['model'] or 'model'}{retry}, {entry['outcome']})",
                    details={"stage": stage, **entry},
                )
        llm_planned_tools: list[str] = []
        llm_only = config.engine_mode in LLM_MODES and not rule_based_allowed()
        if llm_only and not llm_stat["key_configured"]:
            raise LLMUnavailableError(NO_KEY_MESSAGE)

        if llm_stat["execution_mode"] in {"live_llm", "mock"}:
            if llm_stat["key_configured"]:
                pb_summaries = [
                    {
                        "class_id": pb.class_id,
                        "name": pb.name,
                        "description": pb.description,
                        "preferred_tools": pb.preferred_tools,
                    }
                    for pb in self.registry.list_all()
                ]
                from backend.ingestion.normalizer import no_incident_signal

                no_signal = no_incident_signal(sanitized_bundle)
                if no_signal:  # nothing in the input points at a failure: no model call, nothing invented
                    raise NotAnIncidentError(no_signal)
                llm_det, pt_det, ct_det, meas_det = llm_detection_agent(
                    config,
                    bundle_summary={
                        "title": sanitized_bundle.get("title"),
                        "description": sanitized_bundle.get("description"),
                        "alerts": alerts[:8],
                        "sample_logs": (sanitized_bundle.get("logs") or [])[:8],
                        "has_kubernetes": bool(sanitized_bundle.get("kubernetes") or sanitized_bundle.get("k8s")),
                        "dependencies": deps[:12],
                    },
                    playbooks=pb_summaries,
                )
                record_llm_timing("detection")
                if llm_only and not llm_det:
                    raise LLMUnavailableError(last_llm_error() or "The LLM provider returned no usable response. Try again shortly.")
                if llm_det:
                    llm_calls_made += 1
                    add_llm_usage(pt_det, ct_det, meas_det)
                    if llm_det.get("is_incident_input") is False:
                        # irrelevant input: stop before any hypothesis, so nothing is invented about a non-existent failure
                        reason = str(llm_det.get("not_incident_reason") or "it does not describe a problem with a system").strip().rstrip(".")
                        raise NotAnIncidentError(
                            f"This input does not look like an incident: {reason}. Provide alerts, error logs, metrics, "
                            "changes or a description of what is failing."
                        )
                    chosen_fc = str(llm_det.get("failure_class_id") or "")
                    if chosen_fc and chosen_fc != playbook.class_id:
                        candidate_pb = self.registry.get(chosen_fc)
                        if candidate_pb.class_id == chosen_fc:
                            playbook = candidate_pb
                            class_conf = 0.85
                    if llm_det.get("first_affected_component"):
                        first_affected = str(llm_det["first_affected_component"])
                        incident.first_affected_component = first_affected
                    llm_sev = str(llm_det.get("severity") or "").upper()
                    # Severity stays rule-based so the same incident always gets the same SEV; the LLM only adds context.
                    if llm_det.get("severity_justification"):
                        note = f" LLM assessment ({llm_sev or 'n/a'}): {llm_det['severity_justification']}"
                        sev_reason = f"{sev_reason}{note}"
                    if llm_det.get("is_false_alarm") is True and is_false_alarm:
                        incident.is_false_alarm = True
                    for tname in llm_det.get("planned_tools") or []:
                        if str(tname) in ReadOnlyToolkit.ALLOWED_TOOLS and str(tname) not in llm_planned_tools:
                            llm_planned_tools.append(str(tname))
            else:
                self._emit_audit(
                    incident.incident_id,
                    actor="DetectionAgent",
                    category="AGENT_EXECUTION",
                    action=f"LLM mode '{config.engine_mode}' active without configured API key — running guarded deterministic fallback.",
                    status="FALLBACK_NO_KEY",
                    details={"provider": llm_stat["configured_provider"], "key_configured": False},
                )

        incident.failure_class_id = playbook.class_id
        incident.failure_class_name = playbook.name
        incident.severity = severity
        incident.severity_justification = sev_reason
        incident.severity_factors = sev_factors

        if self.memory is not None:
            self.memory.save_incident(incident, {"title": incident.title, "alerts_count": len(alerts)}, agent="DetectionAgent")
            self.memory.save_dependencies(incident.incident_id, deps, agent="DetectionAgent")
            self.memory.save_checkpoint(
                incident.incident_id,
                "DETECTION_COMPLETED",
                incident.current_loop,
                {"playbook": playbook.class_id, "first_affected": first_affected, "severity": severity.value},
                agent="DetectionAgent",
            )

        self._emit_audit(
            incident.incident_id,
            actor="DetectionAgent (LLM)" if llm_calls_made > 0 else "DetectionAgent",
            category="AGENT_EXECUTION",
            action=f"Classified as '{playbook.name}' ({severity.value}); correlated {len(alerts)} alert(s); first affected: {first_affected}; false_alarm={incident.is_false_alarm}",
            tokens_used=token_counter["prompt"] + token_counter["completion"],
            latency_ms=42.0,
            details={"playbook": playbook.class_id, "scores": class_scores, "is_false_alarm": incident.is_false_alarm, "severity_factors": sev_factors, "llm_used": llm_calls_made > 0, "execution_mode": llm_stat["execution_mode"]},
        )
        self._emit_event(
            incident,
            agent="DetectionAgent",
            phase="DETECTION",
            event_type="STAGE_COMPLETED",
            message=(
                f"False alarm confirmed — early exit engaged ({sev_reason})."
                if is_false_alarm
                else f"Correlated {len(alerts)} alert(s) -> {playbook.name} [{severity.value}], first affected: {first_affected}."
            ),
            details={"playbook": playbook.class_id, "severity": severity.value, "justification": sev_reason, "is_false_alarm": is_false_alarm},
        )
        if step_delay_s > 0:
            time.sleep(step_delay_s)

        # ------------------------------------------------------------------
        # EARLY FALSE-ALARM EXIT PATH
        # ------------------------------------------------------------------
        if is_false_alarm and not additional_loop_request:
            for tool_name in ["query_logs", "fetch_metrics", "trace_lineage"]:
                tc, found_items = toolkit.execute("DetectionAgent", tool_name, {"mode": "false_alarm_check"})
                incident.tool_calls.append(tc)
                incident.evidence_ledger.extend(found_items)

            incident.timeline = self._build_timeline(alerts, incident.evidence_ledger)
            dep_trace = self._trace_dependencies(first_affected, first_affected, deps)
            ev_ids = [e.evidence_id for e in incident.evidence_ledger[:4]]
            fa_conf, fa_breakdown = compute_diagnosis_confidence(
                lead_hypothesis_conf=0.90,
                evidence_coverage=0.80,
                conflicting_count=0,
                missing_count=0,
                has_causal_pillar=True,
                evidence_count=max(3, len(ev_ids)),
                min_evidence_required=1,
            )
            accepted_claims, rejected_claims = enforce_cited_claims(
                [
                    (f"Transient alert on {first_affected} resolved automatically with 0 persistent errors", ev_ids, "VERIFIED"),
                ],
                incident.evidence_ledger,
            )
            causal_nodes, causal_edges, blast_radius = self._build_causal_graph(
                root_comp=first_affected,
                symptom_comp=first_affected,
                deps=deps,
                evidence=incident.evidence_ledger,
                alerts=alerts,
                is_uncertain=False,
            )
            rca = RootCauseAnalysis(
                summary_one_liner=f"False alarm on '{first_affected}' — transient signal self-recovered; no incident action required.",
                is_real_incident=False,
                symptom_description="; ".join(str(a.get("message", "")) for a in alerts),
                root_cause_description=f"Transient self-recovered signal on {first_affected}; baseline metrics and logs show healthy operation.",
                symptom_vs_cause_separation=f"SYMPTOM ({first_affected}): transient alert | CAUSE: non-persistent blip (false alarm).",
                first_affected_component=first_affected,
                root_cause_component=first_affected,
                failure_class_id=playbook.class_id,
                failure_class_name=playbook.name,
                confidence=fa_conf,
                confidence_breakdown=fa_breakdown,
                uncertainty_level="HIGH_CONFIDENCE",
                evidence_coverage=0.80,
                conflicting_evidence_count=0,
                missing_evidence=[],
                uncertainty_rationale="Early false-alarm exit verified via read-only log & metric baseline checks.",
                escalation_recommended=False,
                blast_radius_components=blast_radius,
                dependency_trace=dep_trace,
                claim_checks=accepted_claims,
                rejected_uncited_claims=rejected_claims,
                causal_nodes=causal_nodes,
                causal_edges=causal_edges,
            )
            remediation = RemediationRecommendation(
                fix_type="wait",
                title=f"Wait & monitor {first_affected} — transient false alarm (NOT APPLIED)",
                target_repository_or_system=first_affected,
                target_file_or_resource="monitoring_alerts",
                minimal_change_description="Transient alert auto-resolved with zero SLA breach. Wait and passively observe without modifying code, config, or infrastructure.",
                proposed_diff="# NO CODE, CONFIG, OR INFRA CHANGE NEEDED\n# Action: WAIT / PASSIVE MONITORING (False Alarm Exit)",
                impacted_components=[first_affected],
                risks=["Minimal risk; re-open investigation automatically if error logs or SLA breach recur."],
                validation_steps=["Confirm error_rate remains 0 across next 2 scrape intervals."],
                rollback_considerations=["No changes proposed; zero rollback required."],
                evidence_ids=ev_ids,
            )
            wall_clock_ms = round((time.perf_counter() - started_perf) * 1000, 2)
            prompt_hash = hashlib.sha256(f"{playbook.class_id}:{playbook.version}:{config.seed}:false_alarm".encode("utf-8")).hexdigest()[:16]
            fa_exec_mode = (
                "mock"
                if token_counter["mock_calls"] > 0 or llm_stat["execution_mode"] == "mock"
                else ("live_llm" if llm_calls_made > 0 else "deterministic")
            )
            fa_tok_meas = (
                "mock"
                if fa_exec_mode == "mock"
                else (
                    "provider_reported"
                    if llm_calls_made > 0 and token_counter["provider_reported_calls"] > 0 and token_counter["unavailable_calls"] == 0
                    else ("unavailable" if llm_calls_made > 0 else "none_deterministic")
                )
            )
            fa_in_tok = token_counter["prompt"] if fa_tok_meas == "provider_reported" else None
            fa_out_tok = token_counter["completion"] if fa_tok_meas == "provider_reported" else None
            fa_tot_tok = (fa_in_tok or 0) + (fa_out_tok or 0)
            metrics = RunMetrics(
                run_id=run_id,
                seed=config.seed,
                engine_mode=(
                    "mock"
                    if fa_exec_mode == "mock"
                    else (
                        config.engine_mode
                        if (llm_calls_made > 0 or config.engine_mode in {"deterministic", "deterministic_framework"})
                        else f"{config.engine_mode}_fallback"
                    )
                ),
                execution_mode=fa_exec_mode,  # type: ignore[arg-type]
                provider="mock" if fa_exec_mode == "mock" else (llm_stat["provider"] if llm_calls_made > 0 else "none"),
                model_version=(
                    "nirnay-mock-agent-v1"
                    if fa_exec_mode == "mock"
                    else (
                        config.model_name
                        if config.engine_mode in {"deterministic", "deterministic_framework"}
                        else (config.llm_model_id if llm_calls_made > 0 else f"{config.llm_model_id} (deterministic fallback: no API key)")
                    )
                ),
                playbook_id=playbook.class_id,
                playbook_version=playbook.version,
                prompt_version="nirnay-prompts-v2.0",
                prompt_hash=prompt_hash,
                started_at=started_iso,
                completed_at=utc_now_iso(),
                wall_clock_ms=wall_clock_ms,
                llm_calls=llm_calls_made,
                input_tokens=fa_in_tok,
                output_tokens=fa_out_tok,
                prompt_tokens=fa_in_tok or 0,
                completion_tokens=fa_out_tok or 0,
                total_tokens=fa_tot_tok,
                token_measurement=fa_tok_meas,  # type: ignore[arg-type]
                tool_calls_count=len(incident.tool_calls),
                investigation_loops=1,
                budget_max_seconds=config.max_wall_clock_seconds,
                budget_max_tokens=config.max_tokens_per_incident,
                budget_max_tool_calls=config.max_tool_calls_per_incident,
                budget_max_loops=config.max_investigation_loops,
                budget_stop_reason="False-alarm early exit engaged by DetectionAgent",
            )
            guardrails = GuardrailReport(
                read_only_enforced=config.enforce_read_only_tools,
                write_attempts_blocked=toolkit.write_attempts_blocked,
                secrets_redacted_count=toolkit.total_redactions,
                secret_types_masked=toolkit.redacted_types,
                redacted_before_external_llm=True,
                prompt_injections_detected=len(toolkit.injection_details),
                prompt_injection_details=toolkit.injection_details,
                ungrounded_claims_count=len(rejected_claims),
                rejected_uncited_claims_count=len(rejected_claims),
                human_gate_enforced=True,
            )
            self._finalize_blast_radius(incident, rca, deps)
            incident.rca = rca
            incident.remediation = remediation
            incident.metrics = metrics
            incident.guardrails = guardrails
            incident.approval_package = ApprovalPackage(
                incident_id=incident.incident_id,
                generated_at=utc_now_iso(),
                human_gate_status="FALSE_ALARM",
                auto_execution_allowed=False,
                one_screen_summary={
                    "incident_id": incident.incident_id,
                    "title": incident.title,
                    "severity": incident.severity.value,
                    "failure_class": playbook.name,
                    "false_alarm": True,
                    "what_broke": rca.symptom_description,
                    "first_affected_component": first_affected,
                    "why_it_broke": rca.root_cause_description,
                    "what_to_change": remediation.minimal_change_description,
                    "change_applied": False,
                    "confidence": rca.confidence,
                    "uncertainty_level": rca.uncertainty_level,
                    "missing_evidence": [],
                    "guardrails_status": {
                        "read_only": True,
                        "secrets_redacted": guardrails.secrets_redacted_count,
                        "prompt_injections_quarantined": guardrails.prompt_injections_detected,
                        "ungrounded_claims": 0,
                    },
                },
                detection_summary={
                    "correlated_alerts_count": len(alerts),
                    "is_real_incident": False,
                    "early_exit": True,
                    "severity": incident.severity.value,
                    "severity_justification": incident.severity_justification,
                    "severity_factors": sev_factors,
                    "failure_class_id": playbook.class_id,
                    "failure_class_name": playbook.name,
                    "first_affected_component": first_affected,
                },
                rca=rca,
                remediation=remediation,
                evidence_citations=incident.evidence_ledger,
                hypotheses_summary=[],
                timeline=incident.timeline,
                guardrails=guardrails,
                reproducibility=metrics,
                decision_history=incident.decisions,
            )
            incident.status = IncidentStatus.FALSE_ALARM
            self._emit_event(
                incident,
                agent="ApprovalAgent",
                phase="APPROVAL_GATE",
                event_type="PACKAGE_READY",
                message="False-alarm early exit completed; wait-and-monitor closure package ready.",
            )
            return incident

        # ------------------------------------------------------------------
        # INVESTIGATION <-> HYPOTHESIS <-> CHALLENGER <-> VERIFIER LOOP
        # ------------------------------------------------------------------
        tools_already_run: set[str] = {tc.tool_name for tc in incident.tool_calls if tc.status != "BLOCKED_WRITE"}
        missing_evidence: list[str] = []
        verification_confidence = 0.4
        confidence_breakdown: ConfidenceBreakdown | None = None
        evidence_coverage = 0.0
        conflicting_count = 0
        budget_stop_reason: str | None = None

        def check_budget_cap() -> str | None:
            elapsed_s = time.perf_counter() - started_perf
            tot_tokens = token_counter["prompt"] + token_counter["completion"]
            if elapsed_s >= config.max_wall_clock_seconds:
                return f"Wall-clock budget cap reached ({elapsed_s:.1f}s >= {config.max_wall_clock_seconds}s)"
            if tot_tokens >= config.max_tokens_per_incident:
                return f"Token budget cap reached ({tot_tokens} >= {config.max_tokens_per_incident})"
            if len(incident.tool_calls) >= config.max_tool_calls_per_incident:
                return f"Tool-call budget cap reached ({len(incident.tool_calls)} >= {config.max_tool_calls_per_incident})"
            return None

        evidence_per_loop: list[int] = []
        while True:
            loop_new_evidence = 0
            cap_hit = check_budget_cap()
            if cap_hit:
                budget_stop_reason = cap_hit
                on_guardrail("GUARDRAIL_BLOCK", {"operation": "budget_cap_stop", "reason": cap_hit})
                break

            # 2. INVESTIGATION AGENT
            incident.status = IncidentStatus.INVESTIGATING
            self._emit_event(
                incident,
                agent="InvestigationAgent",
                phase="INVESTIGATION",
                event_type="STAGE_STARTED",
                message=f"Loop {incident.current_loop}: Executing read-only investigation tools for {playbook.name}."
                + (f" Focus: {reviewer_guidance}" if reviewer_guidance else ""),
            )

            self.discovery.index_incident(incident.incident_id, incident.evidence_ledger, deps)
            rel_info = self.discovery.related_components(incident.incident_id, first_affected, max_hops=2)
            rel_comps = [*rel_info.get("upstream", []), *rel_info.get("downstream", [])]
            remaining_tools = max(0, config.max_tool_calls_per_incident - len(incident.tool_calls))

            planned_actions = self.planner.plan_next_actions(
                incident_summary=f"{incident.title} {playbook.name} {' '.join(missing_evidence[:2])}",
                playbook=playbook,
                first_affected_component=first_affected,
                evidence=incident.evidence_ledger,
                hypotheses=incident.hypotheses,
                contradictions_count=conflicting_count,
                missing_evidence=missing_evidence,
                related_components=rel_comps,
                tools_run=tools_already_run,
                current_loop=incident.current_loop,
                remaining_tool_budget=remaining_tools,
                has_kubernetes=bool(sanitized_bundle.get("kubernetes") or sanitized_bundle.get("k8s")),
                has_persistence=self.persistence is not None,
                llm_suggested_tools=llm_planned_tools,
                config=config,
            )
            planned_tools = [a.tool_name for a in planned_actions if a.action in {"run_tool", "search_evidence"}]
            action_by_tool = {a.tool_name: a for a in planned_actions}

            if incident.current_loop == 1 and self.hook_engine is not None:
                hook_res = self.hook_engine.evaluate_investigation_policy(
                    stage="PRE_INVESTIGATION",
                    incident=incident,
                    bundle=sanitized_bundle,
                    planned_tools=planned_tools,
                    config=config,
                )
                for ft in hook_res.get("forced_tools") or []:
                    if ft not in planned_tools:
                        planned_tools.append(ft)

            if self.memory is not None:
                self.memory.save_checkpoint(
                    incident.incident_id,
                    "INVESTIGATION_PLANNED",
                    incident.current_loop,
                    {"planned_tools": planned_tools, "tools_run": sorted(tools_already_run)},
                    agent="InvestigationPlanner",
                )

            existing_hashes = {(e.source_ref, e.sha256_prefix) for e in incident.evidence_ledger}
            for tool_name in planned_tools:
                cap_hit = check_budget_cap()
                if cap_hit:
                    budget_stop_reason = cap_hit
                    on_guardrail("GUARDRAIL_BLOCK", {"operation": "budget_cap_stop", "reason": cap_hit})
                    break
                act = action_by_tool.get(tool_name)
                tool_args: dict[str, Any] = {"loop": incident.current_loop}
                if tool_name == "search_evidence" and act is not None:
                    tool_args.update({"query": act.query, "filters": act.filters, "limit": 8})
                tc, found_items = toolkit.execute("InvestigationAgent", tool_name, tool_args)
                incident.tool_calls.append(tc)
                tools_already_run.add(tool_name)

                new_items = []
                for item in found_items:
                    key = (item.source_ref, item.sha256_prefix)
                    if key not in existing_hashes:
                        existing_hashes.add(key)
                        incident.evidence_ledger.append(item)
                        new_items.append(item)
                loop_new_evidence += len(new_items)
                if new_items:
                    self.discovery.index_incident(incident.incident_id, incident.evidence_ledger, deps)
                    if self.memory is not None:
                        self.memory.save_evidence(incident.incident_id, new_items, agent="InvestigationAgent")

                self._emit_audit(
                    incident.incident_id,
                    actor="InvestigationAgent",
                    category="TOOL_CALL",
                    action=f"Read-only {tool_name} -> {len(new_items)} new evidence item(s)",
                    status=tc.status,
                    tokens_used=0,
                    latency_ms=tc.latency_ms,
                    details={"call_id": tc.call_id, "evidence_ids": [i.evidence_id for i in new_items]},
                )
                self._emit_event(
                    incident,
                    agent="InvestigationAgent",
                    phase="INVESTIGATION",
                    event_type="TOOL_CALL",
                    message=f"{tool_name} ({tc.access_mode}) -> {len(new_items)} evidence item(s)",
                    details={"call_id": tc.call_id, "tool_name": tool_name, "evidence_ids": [i.evidence_id for i in new_items]},
                )
                for ev_item in new_items:
                    self._emit_event(
                        incident,
                        agent="InvestigationAgent",
                        phase="INVESTIGATION",
                        event_type="EVIDENCE_FOUND",
                        message=f"{ev_item.evidence_id}: {ev_item.title}",
                        details={"evidence_id": ev_item.evidence_id, "source_type": ev_item.source_type, "injection": ev_item.prompt_injection_detected},
                    )
                if step_delay_s > 0:
                    time.sleep(step_delay_s * 0.4)

            # Reconstruct chronological Incident Time Machine strictly from retrieved evidence + alerts
            incident.timeline = self._build_timeline(alerts, incident.evidence_ledger)

            self._emit_event(
                incident,
                agent="InvestigationAgent",
                phase="INVESTIGATION",
                event_type="STAGE_COMPLETED",
                message=f"Loop {incident.current_loop} gained {loop_new_evidence} new evidence item(s); {len(incident.evidence_ledger)} total and {len(incident.timeline)} timeline events.",
            )

            # 3. HYPOTHESIS GENERATOR AGENT
            self._emit_event(
                incident,
                agent="HypothesisGenerator",
                phase="HYPOTHESIS_GENERATION",
                event_type="STAGE_STARTED",
                message="Synthesizing ranked root-cause hypotheses from retrieved evidence and playbook patterns.",
            )
            used_llm_hc = False
            pt_hc: Optional[int] = None
            ct_hc: Optional[int] = None
            if llm_stat["execution_mode"] in {"live_llm", "mock"} and llm_stat["key_configured"]:
                anchor_ts = str(alerts[0].get("timestamp", "")) if alerts else ""
                compact_ctx = self.discovery.build_compact_agent_context(
                    incident_id=incident.incident_id,
                    title=incident.title,
                    evidence=incident.evidence_ledger,
                    anchor_time=anchor_ts,
                    max_items=16,
                )
                clean_ev_payload = [
                    e.model_dump(include={"evidence_id", "source_type", "timestamp", "component", "title", "content", "relevance_score"})
                    for e in incident.evidence_ledger[:20]
                    if not e.prompt_injection_detected
                ]
                llm_hc, pt_hc, ct_hc, meas_hc = llm_hypothesis_and_challenge_agent(
                    config,
                    context={
                        "title": incident.title,
                        "playbook": playbook.class_id,
                        "alerts": alerts[:8],
                        "dependencies": deps[:12],
                        "compact_evidence_clusters": compact_ctx["evidence_summaries"],
                        "evidence_ledger": clean_ev_payload,
                        "loop": incident.current_loop,
                    },
                )
                record_llm_timing("hypotheses")
                valid_ev_ids = {e.evidence_id for e in incident.evidence_ledger if not e.prompt_injection_detected}
                # Recalled past incidents are hints only: they can never count as supporting or contradicting evidence.
                memory_ids = {e.evidence_id for e in incident.evidence_ledger if e.source_type == "prior_incident"}
                if llm_only and not llm_hc:
                    raise LLMUnavailableError(last_llm_error() or "The LLM provider returned no usable response. Try again shortly.")
                raw_hyps = (llm_hc or {}).get("hypotheses") or []
                if isinstance(raw_hyps, list) and raw_hyps:
                    parsed_hyps: list[Hypothesis] = []
                    for i, hraw in enumerate(raw_hyps[:4], start=1):
                        if not isinstance(hraw, dict):
                            continue
                        sup_ids = [str(x) for x in (hraw.get("supporting_evidence_ids") or []) if str(x) in valid_ev_ids and str(x) not in memory_ids]
                        susp = str(hraw.get("suspected_component") or first_affected).lower()
                        ev_by_id = {e.evidence_id: e for e in incident.evidence_ledger}
                        # An unrelated component's INFO line (e.g. a status page saying "operational") cannot refute a
                        # failure hypothesis; keep only contradictions that could actually exclude it.
                        con_ids = [
                            str(x) for x in (hraw.get("contradicting_evidence_ids") or [])
                            if str(x) in valid_ev_ids and str(x) not in memory_ids
                            and not (ev_by_id[str(x)].title.upper().startswith("[INFO]") and ev_by_id[str(x)].component.lower() != susp)
                        ]
                        sup_ids = [x for x in sup_ids if x not in con_ids]  # an item cannot both support and contradict
                        st_raw = str(hraw.get("status") or "OPEN").upper()
                        st_norm = st_raw if st_raw in {"OPEN", "SUPPORTED", "CHALLENGED", "REFUTED"} else "OPEN"
                        try:
                            hconf = max(0.10, min(0.95, float(hraw.get("confidence", 0.5))))
                        except Exception:
                            hconf = 0.5
                        parsed_hyps.append(
                            Hypothesis(
                                hypothesis_id=str(hraw.get("hypothesis_id") or f"H-{i}"),
                                title=str(hraw.get("title") or f"Candidate Hypothesis {i}"),
                                description=str(hraw.get("description") or ""),
                                suspected_component=str(hraw.get("suspected_component") or first_affected),
                                failure_class_id=playbook.class_id,
                                status=st_norm,  # type: ignore[arg-type]
                                confidence=round(hconf, 2),
                                supporting_evidence_ids=sup_ids,
                                contradicting_evidence_ids=con_ids,
                                challenger_notes=[str(n) for n in (hraw.get("challenger_notes") or [])][:4],
                                created_at_loop=incident.current_loop,
                                observed_facts=[str(f) for f in (hraw.get("observed_facts") or [])][:6],
                                unverified_assumptions=[str(a) for a in (hraw.get("unverified_assumptions") or [])][:4],
                                requires_verification=bool(hraw.get("requires_verification")),
                                evidence_kinds_expected=[
                                    k for k in dict.fromkeys(str(x).strip().lower() for x in (hraw.get("evidence_kinds_expected") or []))
                                    if k in _EVIDENCE_KINDS
                                ],
                            )
                        )
                        parsed_hyps[-1].supporting_evidence_ids += _corroborating_ids(parsed_hyps[-1], incident.evidence_ledger)
                        if parsed_hyps[-1].requires_verification:
                            parsed_hyps[-1].confidence = min(parsed_hyps[-1].confidence, 0.74)
                            if parsed_hyps[-1].status == "VERIFIED":
                                parsed_hyps[-1].status = "SUPPORTED"
                    # An answer that cites no real evidence at all is not a hypothesis; fall back instead of trusting it.
                    parsed_hyps = [h for h in parsed_hyps if h.supporting_evidence_ids or h.status == "REFUTED"]
                    if parsed_hyps:
                        incident.hypotheses = parsed_hyps
                        used_llm_hc = True
                        llm_calls_made += 1
                        add_llm_usage(pt_hc, ct_hc, meas_hc)

            if not used_llm_hc:
                incident.hypotheses = self._generate_hypotheses(
                    playbook=playbook,
                    alerts=alerts,
                    evidence=incident.evidence_ledger,
                    upstream_rank=upstream_rank,
                    loop_num=incident.current_loop,
                )
            _sanitize_hypotheses(incident.hypotheses, incident.evidence_ledger)
            incident.hypotheses = _ensure_alternative(incident.hypotheses, deps, first_affected, playbook.class_id, incident.current_loop)
            for h in incident.hypotheses:
                self._emit_audit(
                    incident.incident_id,
                    actor="HypothesisGenerator (LLM)" if used_llm_hc else "HypothesisGenerator",
                    category="HYPOTHESIS",
                    action=f"Opened {h.hypothesis_id}: {h.title} (component={h.suspected_component}, init_conf={h.confidence:.2f})",
                    tokens_used=int(pt_hc or 0) if used_llm_hc else 0,
                    details={"hypothesis_id": h.hypothesis_id, "supporting": h.supporting_evidence_ids, "llm_used": used_llm_hc},
                )
            self._emit_event(
                incident,
                agent="HypothesisGenerator (LLM)" if used_llm_hc else "HypothesisGenerator",
                phase="HYPOTHESIS_GENERATION",
                event_type="HYPOTHESIS_UPDATE",
                message=f"Generated {len(incident.hypotheses)} competing hypotheses.",
                details={"hypotheses": [{"id": h.hypothesis_id, "title": h.title, "confidence": h.confidence} for h in incident.hypotheses]},
            )

            # 4. CHALLENGER AGENT (Adversarial RCA)
            incident.status = IncidentStatus.CHALLENGING
            self._emit_event(
                incident,
                agent="ChallengerAgent (LLM)" if used_llm_hc else "ChallengerAgent",
                phase="ADVERSARIAL_CHALLENGE",
                event_type="STAGE_STARTED",
                message="Challenging hypotheses for temporal inversion, contradicting signals, and missing corroboration.",
            )
            if not used_llm_hc:
                self._challenge_hypotheses(
                    hypotheses=incident.hypotheses,
                    alerts=alerts,
                    evidence=incident.evidence_ledger,
                    upstream_rank=upstream_rank,
                )
            for h in incident.hypotheses:
                self._emit_audit(
                    incident.incident_id,
                    actor="ChallengerAgent (LLM)" if used_llm_hc else "ChallengerAgent",
                    category="HYPOTHESIS",
                    action=f"Challenged {h.hypothesis_id} -> status={h.status}, contradictions={len(h.contradicting_evidence_ids)}",
                    tokens_used=int(ct_hc or 0) if used_llm_hc else 0,
                    details={"notes": h.challenger_notes, "contradictions": h.contradicting_evidence_ids, "llm_used": used_llm_hc},
                )
            self._emit_event(
                incident,
                agent="ChallengerAgent (LLM)" if used_llm_hc else "ChallengerAgent",
                phase="ADVERSARIAL_CHALLENGE",
                event_type="CHALLENGE",
                message="Completed adversarial challenge across all hypotheses.",
            )

            # 5. VERIFIER AGENT
            incident.status = IncidentStatus.VERIFYING
            self._emit_event(
                incident,
                agent="VerifierAgent",
                phase="VERIFICATION",
                event_type="STAGE_STARTED",
                message="Verifying evidence coverage, claim grounding, and uncertainty thresholds.",
            )
            verification_confidence, confidence_breakdown, evidence_coverage, conflicting_count, missing_evidence, should_loop = self._verify_diagnosis(
                hypotheses=incident.hypotheses,
                evidence=incident.evidence_ledger,
                playbook=playbook,
                config=config,
                current_loop=incident.current_loop,
                tools_run=tools_already_run,
            )
            self._emit_audit(
                incident.incident_id,
                actor="VerifierAgent",
                category="AGENT_EXECUTION",
                action=f"Verification loop {incident.current_loop}: confidence={verification_confidence:.2f}, coverage={evidence_coverage:.2f}, conflicts={conflicting_count}, should_loop={should_loop}",
                tokens_used=0,
                details={"missing_evidence": missing_evidence, "confidence_breakdown": confidence_breakdown.model_dump()},
            )
            self._emit_event(
                incident,
                agent="VerifierAgent",
                phase="VERIFICATION",
                event_type="VERIFICATION",
                message=f"Confidence={verification_confidence:.0%}, Evidence coverage={evidence_coverage:.0%}, Missing items={len(missing_evidence)}.",
                details={
                    "confidence": verification_confidence,
                    "coverage": evidence_coverage,
                    "conflicting": conflicting_count,
                    "missing_evidence": missing_evidence,
                    "should_loop": should_loop,
                },
            )

            cap_hit = check_budget_cap()
            if cap_hit:
                budget_stop_reason = cap_hit
                on_guardrail("GUARDRAIL_BLOCK", {"operation": "budget_cap_stop", "reason": cap_hit})
                break

            if self.hook_engine is not None:
                pv_policy = self.hook_engine.evaluate_investigation_policy(
                    stage="POST_VERIFICATION",
                    incident=incident,
                    bundle=sanitized_bundle,
                    config=config,
                )
                req_min_loops = pv_policy.get("min_loops")
                req_thresh = pv_policy.get("confidence_threshold")
                if req_min_loops and incident.current_loop < int(req_min_loops) and incident.current_loop < config.max_investigation_loops:
                    should_loop = True
                    missing_evidence.append(f"Policy hook requires minimum {req_min_loops} investigation loop(s)")
                if req_thresh and verification_confidence < float(req_thresh) and incident.current_loop < config.max_investigation_loops:
                    should_loop = True
                    missing_evidence.append(
                        f"Policy hook requires >= {float(req_thresh):.0%} confidence (actual {verification_confidence:.0%})"
                    )

            evidence_per_loop.append(loop_new_evidence)
            if should_loop and incident.current_loop >= 2 and loop_new_evidence == 0:
                # Progress stalled: a further loop would repeat the same retrievals.
                should_loop = False
                budget_stop_reason = (
                    f"Investigation stalled: loop {incident.current_loop} gained no new evidence "
                    f"(new evidence per loop: {evidence_per_loop}); stopped instead of repeating retrievals."
                )
                self._emit_event(
                    incident,
                    agent="VerifierAgent",
                    phase="VERIFICATION",
                    event_type="VERIFICATION",
                    message=f"Stopping: loop {incident.current_loop} produced no new evidence (per loop: {evidence_per_loop}).",
                    details={"evidence_per_loop": list(evidence_per_loop), "stalled": True},
                )

            if should_loop and incident.current_loop < config.max_investigation_loops:
                incident.current_loop += 1
                self._emit_audit(
                    incident.incident_id,
                    actor="VerifierAgent",
                    category="LOOP",
                    action=f"Triggering Investigation Loop {incident.current_loop} due to missing/conflicting evidence",
                    details={"missing_evidence": missing_evidence},
                )
                self._emit_event(
                    incident,
                    agent="VerifierAgent",
                    phase="VERIFICATION",
                    event_type="LOOP_TRIGGERED",
                    message=f"Evidence thin or conflicting — looping back to InvestigationAgent (Loop {incident.current_loop}).",
                    details={"missing_evidence": missing_evidence},
                )
                if step_delay_s > 0:
                    time.sleep(step_delay_s)
                continue

            if should_loop and incident.current_loop >= config.max_investigation_loops:
                budget_stop_reason = f"Max investigation loops cap reached ({incident.current_loop} >= {config.max_investigation_loops})"

            break

        # ------------------------------------------------------------------
        # 6. RCA AGENT
        # ------------------------------------------------------------------
        incident.status = IncidentStatus.DIAGNOSING
        self._emit_event(
            incident,
            agent="RCAAgent",
            phase="RCA",
            event_type="STAGE_STARTED",
            message="Synthesizing evidence-grounded RCA, symptom-vs-cause separation, causal graph, and uncertainty bounds.",
        )

        rca = self._build_rca(
            incident=incident,
            playbook=playbook,
            alerts=alerts,
            deps=deps,
            upstream_rank=upstream_rank,
            confidence=verification_confidence,
            confidence_breakdown=confidence_breakdown,
            evidence_coverage=evidence_coverage,
            conflicting_count=conflicting_count,
            missing_evidence=missing_evidence,
            config=config,
        )
        lead_for_gap = incident.hypotheses[0] if incident.hypotheses else None
        if lead_for_gap is not None and lead_for_gap.requires_verification and lead_for_gap.status != "VERIFIED":
            for gap in lead_for_gap.unverified_assumptions:
                gap_txt = f"To verify: {gap}"
                if gap_txt not in rca.missing_evidence:
                    rca.missing_evidence.append(gap_txt)

        # Primary LLM synthesis & remediation when configured + API key present (strict pre-LLM redaction)
        used_llm_rca = False
        llm_class_id = ""
        pt_rr: Optional[int] = None
        ct_rr: Optional[int] = None
        llm_rem_patch: dict[str, Any] | None = None
        if llm_stat["execution_mode"] in {"live_llm", "mock"} and llm_stat["key_configured"]:
            llm_rr, pt_rr, ct_rr, meas_rr = llm_rca_and_remediation_agent(
                config,
                {
                    "title": incident.title,
                    "failure_class": playbook.name,
                    "failure_classes": [
                        {"id": pb.class_id, "name": pb.name} for pb in self.registry.list_all() if not pb.is_fallback
                    ],
                    "severity": incident.severity.value,
                    "symptom": rca.symptom_description,
                    "root_cause_candidate": rca.root_cause_description,
                    "root_cause_component": rca.root_cause_component,
                    "confidence": rca.confidence,
                    "missing_evidence": rca.missing_evidence,
                    "lead_requires_verification": any(
                        h.requires_verification and h.status != "VERIFIED"
                        for h in sorted(incident.hypotheses, key=lambda x: -x.confidence)[:1]
                    ),
                    "hypotheses": [h.model_dump(include={"hypothesis_id", "title", "status", "confidence", "supporting_evidence_ids", "contradicting_evidence_ids", "observed_facts", "unverified_assumptions", "requires_verification"}) for h in incident.hypotheses],
                    "dependencies": deps[:12],
                    "evidence_ledger": [e.model_dump(include={"evidence_id", "source_type", "timestamp", "component", "title", "content"}) for e in incident.evidence_ledger[:20] if not e.prompt_injection_detected],
                },
            )
            record_llm_timing("rca")
            if llm_only and not isinstance(llm_rr, dict):
                raise LLMUnavailableError(last_llm_error() or "The LLM provider returned no usable response. Try again shortly.")
            if llm_rr and isinstance(llm_rr, dict):
                used_llm_rca = True
                llm_calls_made += 1
                add_llm_usage(pt_rr, ct_rr, meas_rr)
                if llm_rr.get("summary_one_liner"):
                    rca.summary_one_liner = str(llm_rr["summary_one_liner"])
                if llm_rr.get("symptom_description"):
                    rca.symptom_description = str(llm_rr["symptom_description"])
                if llm_rr.get("uncertainty_rationale"):
                    rca.uncertainty_rationale = str(llm_rr["uncertainty_rationale"])
                    lh = max(incident.hypotheses, key=lambda x: x.confidence, default=None)
                    if lh and lh.unverified_assumptions and re.search(r"no (significant|major|material) uncertaint", rca.uncertainty_rationale, re.I):
                        rca.uncertainty_rationale = "Not yet verified: " + "; ".join(lh.unverified_assumptions[:3])
                if llm_rr.get("root_cause_description") and rca.uncertainty_level != "LOW_CONFIDENCE_UNCERTAIN":
                    rca.root_cause_description = str(llm_rr["root_cause_description"])
                    lead_h = max(incident.hypotheses, key=lambda x: x.confidence, default=None)
                    if lead_h and lead_h.requires_verification and lead_h.status != "VERIFIED" and "hypothes" not in rca.root_cause_description.lower():
                        rca.root_cause_description = f"Leading hypothesis (not yet verified): {rca.root_cause_description}"
                if llm_rr.get("root_cause_component") and rca.uncertainty_level != "LOW_CONFIDENCE_UNCERTAIN":
                    rca.root_cause_component = str(llm_rr["root_cause_component"])
                llm_claims_raw = llm_rr.get("claim_checks")
                if isinstance(llm_claims_raw, list) and llm_claims_raw:
                    raw_tuples = [
                        (
                            str(c.get("claim") or ""),
                            [str(eid) for eid in (c.get("cited_evidence_ids") or []) if not str(eid).startswith("EV-") or str(eid) in {e.evidence_id for e in incident.evidence_ledger if e.source_type != "prior_incident"}],
                            str(c.get("status") or "VERIFIED"),
                        )
                        for c in llm_claims_raw
                        if isinstance(c, dict) and c.get("claim")
                    ]
                    if raw_tuples:
                        checked_claims, rej_claims = enforce_cited_claims(raw_tuples, incident.evidence_ledger, check_support=True)
                        if checked_claims:
                            rca.claim_checks = checked_claims
                        if rej_claims:
                            rca.rejected_uncited_claims.extend(rej_claims)
                            on_guardrail("GUARDRAIL_BLOCK", {"operation": "llm_uncited_claim_rejected", "count": len(rej_claims)})
                if isinstance(llm_rr.get("remediation"), dict):
                    llm_rem_patch = llm_rr["remediation"]
                llm_class_id = str(llm_rr.get("failure_class_id") or "")
                if isinstance(llm_rr.get("impact_assessment"), dict) and not incident.is_false_alarm:
                    self._apply_impact_assessment(incident, llm_rr["impact_assessment"])

        self._finalize_blast_radius(incident, rca, deps)
        incident.rca = rca
        live_h = [h for h in incident.hypotheses if h.status != "REFUTED"]
        if live_h:  # the headline hypothesis and the RCA must quote the same confidence
            max(live_h, key=lambda h: h.confidence).confidence = round(rca.confidence, 2)
        self._emit_audit(
            incident.incident_id,
            actor="RCAAgent (LLM)" if used_llm_rca else "RCAAgent",
            category="AGENT_EXECUTION",
            action=f"Produced RCA for {rca.root_cause_component} (uncertainty={rca.uncertainty_level}, conf={rca.confidence:.2f})",
            tokens_used=((int(pt_rr or 0) + int(ct_rr or 0)) if (used_llm_rca and pt_rr is not None) else 0),
            details={"ungrounded_claims": sum(1 for c in rca.claim_checks if not c.grounded), "llm_used": used_llm_rca},
        )
        if llm_stat["execution_mode"] == "live_llm" and llm_stat["key_configured"] and llm_calls_made == 0:
            reason = last_llm_error() or "no usable response"
            rca.uncertainty_rationale = f"LLM provider unavailable ({reason}); this result is from the rule-based fallback and is weaker. " + rca.uncertainty_rationale
            self._emit_event(
                incident, agent="Orchestrator", phase="RCA", event_type="ERROR",
                message=f"LLM provider unavailable: {reason}. Using the rule-based fallback.",
            )
        self._emit_event(
            incident,
            agent="RCAAgent (LLM)" if used_llm_rca else "RCAAgent",
            phase="RCA",
            event_type="STAGE_COMPLETED",
            message=f"RCA complete: {rca.summary_one_liner} (confidence {rca.confidence:.0%}).",
        )

        # ------------------------------------------------------------------
        # 7. REMEDIATION AGENT (PROPOSED ONLY — NEVER APPLIED)
        # ------------------------------------------------------------------
        incident.status = IncidentStatus.RECOMMENDING
        self._emit_event(
            incident,
            agent="RemediationAgent (LLM)" if llm_rem_patch else "RemediationAgent",
            phase="REMEDIATION",
            event_type="STAGE_STARTED",
            message="Formulating minimal proposed remediation (strictly read-only, NOT APPLIED).",
        )
        remediation = self._build_remediation(incident, rca, playbook, sanitized_bundle)
        if llm_rem_patch:
            allowed_fix_types = {"code_change", "config_change", "infrastructure", "permission", "data_correction", "wait", "escalate"}
            ft = str(llm_rem_patch.get("fix_type") or "")
            if ft in allowed_fix_types:
                remediation.fix_type = ft  # type: ignore[assignment]
            for fld in ("title", "target_repository_or_system", "target_file_or_resource", "minimal_change_description", "proposed_diff"):
                if llm_rem_patch.get(fld):
                    setattr(remediation, fld, str(llm_rem_patch[fld]))
            for lfld in ("risks", "validation_steps", "rollback_considerations"):
                if isinstance(llm_rem_patch.get(lfld), list) and llm_rem_patch[lfld]:
                    setattr(remediation, lfld, [str(x) for x in llm_rem_patch[lfld][:5]])
            remediation.status = "PROPOSED_NOT_APPLIED"
            remediation.applied = False
        incident.remediation = remediation
        playbook = self._reclassify_from_diagnosis(incident, rca, remediation, playbook, llm_diagnosis=used_llm_rca, llm_class_id=llm_class_id)
        self._emit_audit(
            incident.incident_id,
            actor="RemediationAgent (LLM)" if llm_rem_patch else "RemediationAgent",
            category="AGENT_EXECUTION",
            action=f"Proposed {remediation.fix_type} on {remediation.target_file_or_resource} (applied=False)",
            tokens_used=0,
            details={"llm_used": bool(llm_rem_patch)},
        )
        self._emit_event(
            incident,
            agent="RemediationAgent (LLM)" if llm_rem_patch else "RemediationAgent",
            phase="REMEDIATION",
            event_type="STAGE_COMPLETED",
            message=f"Proposed remediation ready ({remediation.fix_type}, STATUS: NOT APPLIED).",
        )

        # ------------------------------------------------------------------
        # 7b. RESOLUTION DESIGN (Level 2): impact, risk, validation, rollback, independent review.
        # Strictly read-only: it designs and challenges the change, it never applies it.
        # ------------------------------------------------------------------
        if not incident.is_false_alarm:
            def resolution_llm(stage: str, system_prompt: str, context: dict[str, Any]) -> Optional[dict[str, Any]]:
                nonlocal llm_calls_made
                if not (llm_stat["key_configured"] and config.engine_mode in LLM_MODES):
                    return None
                res, pt, ct, _attempts, meas = call_llm_json_detailed(config, system_prompt, context)
                record_llm_timing(stage)
                if isinstance(res, dict):
                    llm_calls_made += 1
                    add_llm_usage(pt, ct, meas)
                    return res
                return None

            def resolution_emit(agent: str, phase: str, event_type: str, message: str, details: Optional[dict[str, Any]]) -> None:
                self._emit_event(incident, agent=agent, phase=phase, event_type=event_type, message=message, details=details or {})  # type: ignore[arg-type]

            lookup = getattr(self, "decision_lookup", None)
            try:
                past = lookup(incident, rca) if callable(lookup) else []
            except Exception:
                past = []
            incident.resolution = design_resolution(
                incident=incident, rca=rca, remediation=remediation, deps=deps,
                call_llm=resolution_llm, emit=resolution_emit, past_decisions=past,
            )
            res_plan = incident.resolution
            # keep the flat remediation view in step with the designed plan
            if res_plan.risks:
                remediation.risks = [f"{r.severity}: {r.risk}" for r in res_plan.risks][:6]
            if res_plan.validation.pre_checks or res_plan.validation.staging_tests:
                remediation.validation_steps = (res_plan.validation.pre_checks + res_plan.validation.staging_tests)[:6]
            if res_plan.rollback.steps:
                remediation.rollback_considerations = res_plan.rollback.steps[:6]
            if res_plan.impacted_components:
                remediation.impacted_components = [c.component for c in res_plan.impacted_components][:8]
            self._emit_audit(
                incident.incident_id, actor="ResolutionDesign", category="AGENT_EXECUTION",
                action=f"Final recommendation: {res_plan.recommendation.action} (review: {res_plan.review.verdict}, applied=False)",
                tokens_used=0,
                details={"stages": [st.model_dump() for st in res_plan.stages]},
            )

        # ------------------------------------------------------------------
        # 8. APPROVAL AGENT & MANDATORY HUMAN GATE
        # ------------------------------------------------------------------
        wall_clock_ms = round((time.perf_counter() - started_perf) * 1000, 2)
        prompt_hash = hashlib.sha256(
            f"{playbook.class_id}:{playbook.version}:{config.seed}:{config.engine_mode}".encode("utf-8")
        ).hexdigest()[:16]
        final_exec_mode = (
            "mock"
            if token_counter["mock_calls"] > 0 or llm_stat["execution_mode"] == "mock"
            else ("live_llm" if llm_calls_made > 0 else "deterministic")
        )
        if final_exec_mode == "mock":
            final_tok_meas = "mock"
            final_in_tok: Optional[int] = None
            final_out_tok: Optional[int] = None
            final_tot_tok = 0
        elif final_exec_mode == "live_llm":
            if token_counter["provider_reported_calls"] > 0 and token_counter["unavailable_calls"] == 0:
                final_tok_meas = "provider_reported"
                final_in_tok = token_counter["prompt"]
                final_out_tok = token_counter["completion"]
                final_tot_tok = final_in_tok + final_out_tok
            else:
                final_tok_meas = "unavailable"
                final_in_tok = None
                final_out_tok = None
                final_tot_tok = 0
        else:
            final_tok_meas = "none_deterministic"
            final_in_tok = None
            final_out_tok = None
            final_tot_tok = 0

        effective_model = (
            "nirnay-mock-agent-v1"
            if final_exec_mode == "mock"
            else (
                config.model_name
                if config.engine_mode in {"deterministic", "deterministic_framework"}
                else (config.llm_model_id if llm_calls_made > 0 else f"{config.llm_model_id} (deterministic fallback: no API key)")
            )
        )

        metrics = RunMetrics(
            run_id=run_id,
            seed=config.seed,
            engine_mode=(
                "mock"
                if final_exec_mode == "mock"
                else (
                    config.engine_mode
                    if (llm_calls_made > 0 or config.engine_mode in {"deterministic", "deterministic_framework"})
                    else f"{config.engine_mode}_fallback"
                )
            ),
            execution_mode=final_exec_mode,  # type: ignore[arg-type]
            provider="mock" if final_exec_mode == "mock" else (llm_stat["provider"] if llm_calls_made > 0 else "none"),
            model_version=effective_model,
            playbook_id=playbook.class_id,
            playbook_version=playbook.version,
            prompt_version="nirnay-prompts-v2.0",
            prompt_hash=prompt_hash,
            started_at=started_iso,
            completed_at=utc_now_iso(),
            wall_clock_ms=wall_clock_ms,
            llm_calls=llm_calls_made,
            input_tokens=final_in_tok,
            output_tokens=final_out_tok,
            prompt_tokens=final_in_tok or 0,
            completion_tokens=final_out_tok or 0,
            total_tokens=final_tot_tok,
            token_measurement=final_tok_meas,  # type: ignore[arg-type]
            tool_calls_count=len(incident.tool_calls),
            investigation_loops=incident.current_loop,
            budget_max_seconds=config.max_wall_clock_seconds,
            budget_max_tokens=config.max_tokens_per_incident,
            budget_max_tool_calls=config.max_tool_calls_per_incident,
            budget_max_loops=config.max_investigation_loops,
            budget_stop_reason=budget_stop_reason,
            evidence_per_loop=list(evidence_per_loop),
            llm_call_timings=list(llm_timings),
        )
        incident.metrics = metrics

        ungrounded_count = len(rca.rejected_uncited_claims) + sum(1 for c in rca.claim_checks if not c.grounded)
        guardrails = GuardrailReport(
            read_only_enforced=config.enforce_read_only_tools,
            write_attempts_blocked=toolkit.write_attempts_blocked,
            secrets_redacted_count=toolkit.total_redactions,
            secret_types_masked=toolkit.redacted_types,
            redacted_before_external_llm=True,
            prompt_injections_detected=len(toolkit.injection_details),
            prompt_injection_details=toolkit.injection_details,
            ungrounded_claims_count=ungrounded_count,
            rejected_uncited_claims_count=len(rca.rejected_uncited_claims),
            human_gate_enforced=True,
        )
        incident.guardrails = guardrails

        approval_package = ApprovalPackage(
            incident_id=incident.incident_id,
            generated_at=utc_now_iso(),
            human_gate_status="PENDING_APPROVAL",
            auto_execution_allowed=False,
            one_screen_summary={
                "incident_id": incident.incident_id,
                "title": incident.title,
                "severity": incident.severity.value,
                "failure_class": playbook.name,
                "what_broke": rca.symptom_description,
                "first_affected_component": rca.first_affected_component,
                "why_it_broke": rca.root_cause_description,
                "what_to_change": remediation.minimal_change_description,
                "change_applied": False,
                "recommendation": (incident.resolution.recommendation.action if incident.resolution else None),
                "confidence": round(rca.confidence, 2),
                "uncertainty_level": rca.uncertainty_level,
                "missing_evidence": rca.missing_evidence,
                "guardrails_status": {
                    "read_only": True,
                    "secrets_redacted": guardrails.secrets_redacted_count,
                    "prompt_injections_quarantined": guardrails.prompt_injections_detected,
                    "ungrounded_claims": guardrails.ungrounded_claims_count,
                },
            },
            detection_summary={
                "correlated_alerts_count": len(alerts),
                "is_real_incident": not is_false_alarm,
                "severity": incident.severity.value,
                "severity_justification": incident.severity_justification,
                "failure_class_id": playbook.class_id,
                "failure_class_name": playbook.name,
                "classification_confidence": class_conf,
                "first_affected_component": incident.first_affected_component,
            },
            rca=rca,
            remediation=remediation,
            resolution=incident.resolution,
            evidence_citations=incident.evidence_ledger,
            hypotheses_summary=incident.hypotheses,
            timeline=incident.timeline,
            guardrails=guardrails,
            reproducibility=metrics,
            decision_history=incident.decisions,
        )
        incident.approval_package = approval_package
        incident.status = IncidentStatus.PENDING_APPROVAL

        if self.memory is not None:
            for hyp in incident.hypotheses:
                self.memory.save_hypothesis(incident.incident_id, hyp, agent="HypothesisGenerator")
            self.memory.save_rca_report(incident.incident_id, rca, agent="RCAAgent")
            self.memory.save_remediation_proposal(incident.incident_id, remediation, agent="RemediationAgent")
            self.memory.save_investigation_state(
                incident.incident_id,
                {
                    "current_agent": "ApprovalAgent",
                    "current_loop": incident.current_loop,
                    "status": incident.status.value,
                    "confidence": rca.confidence,
                    "evidence_coverage": rca.evidence_coverage,
                    "missing_evidence": rca.missing_evidence,
                },
                agent="System",
            )
            self.memory.save_incident(incident, {"title": incident.title}, agent="System")
            self.memory.save_checkpoint(
                incident.incident_id,
                "PENDING_APPROVAL",
                incident.current_loop,
                {"run_id": run_id, "evidence_count": len(incident.evidence_ledger)},
                agent="System",
            )

        if self.persistence is not None:
            self.persistence.save_investigation_memory(incident)
            self._emit_audit(
                incident.incident_id,
                actor="MemoryAgent",
                category="MEMORY_ARTIFACT",
                action=f"Persisted versioned investigation memory & updated IncidentIndex for {incident.incident_id}",
                details={"evidence_count": len(incident.evidence_ledger), "timeline_count": len(incident.timeline)},
            )
            if self.hook_engine is not None:
                post_rca = self.hook_engine.evaluate_investigation_policy(
                    stage="POST_RCA",
                    incident=incident,
                    bundle=sanitized_bundle,
                    config=config,
                )
                from backend.actions import create_remediation_ticket, generate_incident_report, notify_teams

                for act_name in post_rca.get("auto_actions") or []:
                    if act_name == "generate_incident_report":
                        rep = generate_incident_report(incident, self.persistence)
                        self._emit_audit(
                            incident.incident_id,
                            actor="ActionsAgent",
                            category="AUTOMATED_ACTION",
                            action=f"Generated Incident Report artifact {rep.artifact_id} (v{rep.current_version})",
                            details={"artifact_id": rep.artifact_id, "version": rep.current_version},
                        )
                    elif act_name == "create_remediation_ticket":
                        tkt = create_remediation_ticket(incident, self.persistence)
                        self._emit_audit(
                            incident.incident_id,
                            actor="ActionsAgent",
                            category="AUTOMATED_ACTION",
                            action=f"Created staged remediation ticket {tkt.ticket_id} (applied_to_production=False)",
                            details={"ticket_id": tkt.ticket_id},
                        )
                    elif act_name == "notify_teams":
                        ntf = notify_teams(incident, self.persistence)
                        self._emit_audit(
                            incident.incident_id,
                            actor="ActionsAgent",
                            category="AUTOMATED_ACTION",
                            action=f"Staged team notification {ntf.notification_id} to {ntf.channel}",
                            details={"notification_id": ntf.notification_id, "channel": ntf.channel},
                        )

        self._emit_audit(
            incident.incident_id,
            actor="ApprovalAgent",
            category="APPROVAL_GATE",
            action="Approval package assembled. Hard stop at mandatory human decision gate (PENDING_APPROVAL).",
            details={"run_id": run_id, "wall_clock_ms": wall_clock_ms, "total_tokens": metrics.total_tokens},
        )
        self._emit_event(
            incident,
            agent="ApprovalAgent",
            phase="APPROVAL_GATE",
            event_type="PACKAGE_READY",
            message="Approval package ready (JSON + Human summary). Stopped at mandatory human approval gate.",
            details={"run_id": run_id, "confidence": rca.confidence},
        )
        return incident

    # ------------------------------------------------------------------
    # Internal domain-agnostic analytical helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _compute_topology_ranks(deps: list[dict[str, Any]]) -> dict[str, int]:
        """Compute topological depth from upstream (0) to downstream (higher)."""
        nodes: set[str] = set()
        indegree: dict[str, int] = {}
        adj: dict[str, list[str]] = {}
        for d in deps:
            u = str(d.get("upstream", "")).strip()
            v = str(d.get("downstream", "")).strip()
            if not u or not v:
                continue
            nodes.add(u)
            nodes.add(v)
            adj.setdefault(u, []).append(v)
            indegree.setdefault(u, 0)
            indegree[v] = indegree.get(v, 0) + 1

        rank: dict[str, int] = {n: 0 for n in nodes}
        queue = [n for n in nodes if indegree.get(n, 0) == 0]
        seen = set()
        while queue:
            curr = queue.pop(0)
            if curr in seen:
                continue
            seen.add(curr)
            for nxt in adj.get(curr, []):
                rank[nxt] = max(rank.get(nxt, 0), rank[curr] + 1)
                queue.append(nxt)
        return rank

    @staticmethod
    def _detect_false_alarm(alerts: list[dict[str, Any]], bundle: dict[str, Any]) -> bool:
        if not alerts:
            return False
        has_sla = any(bool(a.get("sla_breach")) for a in alerts)
        sev_high = any(str(a.get("severity", "")).upper() in {"CRITICAL", "HIGH", "SEV1", "SEV2", "ERROR"} for a in alerts)
        err_logs = [l for l in (bundle.get("logs") or []) if str(l.get("level", "")).upper() in {"ERROR", "FATAL", "CRITICAL"}]
        failed_runs = [r for r in (bundle.get("execution_history") or []) if str(r.get("status", "")).upper() in {"FAILED", "STALLED", "TIMEOUT"}]
        if not has_sla and not sev_high and not err_logs and not failed_runs and all("resolved" in str(a.get("message", "")).lower() or "transient" in str(a.get("message", "")).lower() for a in alerts):
            return True
        return False

    @staticmethod
    def _finalize_blast_radius(incident: IncidentRecord, rca: RootCauseAnalysis, deps: list[dict[str, Any]]) -> None:
        """One blast-radius number everywhere: everything downstream of the root cause (plus where it surfaced).
        Header (severity), RCA, dependency trace and report all read this same list."""
        root = rca.root_cause_component
        sym0 = rca.first_affected_component or incident.first_affected_component
        blast = [c for c in (_downstream_of(deps, root) or _downstream_of(deps, sym0)) if c and c != root]
        sym = rca.first_affected_component or incident.first_affected_component
        if sym and sym != root and sym != "unknown" and sym not in blast:
            blast.insert(0, sym)
        rca.blast_radius_components = blast
        if rca.dependency_trace is not None:
            rca.dependency_trace.blast_radius_count = len(blast)
            rca.dependency_trace.downstream_components = list(blast)
        incident.severity_factors = {**incident.severity_factors, "downstream_spread_count": len(blast)}
        incident.severity_justification = re.sub(
            r"Downstream spread: \d+", f"Downstream spread: {len(blast)}", incident.severity_justification
        )

    @staticmethod
    def _apply_impact_assessment(incident: IncidentRecord, ia: dict[str, Any]) -> None:
        """Severity from the model's reading of the impact (structured booleans), applied by fixed rules here so the
        same judgment always maps to the same SEV. Alert severity and SLA facts still come from the input."""
        money = ia.get("financial_or_customer_data_affected") is True
        decisions = ia.get("business_decisions_at_risk") is True
        ongoing = ia.get("still_ongoing") is True
        f = incident.severity_factors
        crit = int(f.get("critical_alerts") or 0)
        sla = int(f.get("sla_breach_count") or 0)
        if (money and (crit or ongoing or sla)) or (sla and crit and decisions):
            sev = Severity.SEV1
        elif crit or sla or ongoing or decisions or money:
            sev = Severity.SEV2
        else:
            sev = Severity.SEV3
        reason = str(ia.get("reason") or "").strip()
        incident.severity = sev
        incident.severity_factors = {
            **f,
            "financial_or_customer_data": money,
            "business_decisions_at_risk": decisions,
            "still_ongoing": ongoing,
            "impact_source": "llm_assessment",
        }
        incident.severity_justification = (
            f"Impact: {'financial or customer data affected' if money else 'no financial/customer data affected'}"
            f"{'; business decisions at risk' if decisions else ''}{'; still ongoing' if ongoing else ''}"
            f"{(' (' + reason[:160] + ')') if reason else ''}; high/critical alerts: {crit}; SLA breach: {sla}; "
            f"Downstream spread: {f.get('downstream_spread_count', 0)} component(s)."
        )

    @staticmethod
    def _class_from_changed_file(incident: IncidentRecord, lead_ids: set[str]) -> str:
        """If the lead hypothesis rests on a git change, the kind of file changed says what class of fault it is."""
        for e in incident.evidence_ledger:
            if e.evidence_id not in lead_ids or e.source_type not in {"git_diff", "config"}:
                continue
            ref = f"{e.source_ref} {e.title}".lower()
            if re.search(r"\.tf\b|terraform|helm|\.ya?ml\b|k8s|kubernetes|lifecycle|schedule|cron|dags?/", ref):
                return "infrastructure_config_changes"
            if re.search(r"\.proto\b|\.avsc\b|schema|contract", ref):
                return "schema_contract_changes"
            if re.search(r"\.sql\b|models/", ref):
                return "sql_transformation_errors"
            if re.search(r"\.(py|java|go|js|ts|scala|rb|cs)\b", ref):
                return "framework_application_defects"
        return ""

    def _reclassify_from_diagnosis(self, incident: IncidentRecord, rca: RootCauseAnalysis, remediation: Any, playbook: Any, *, llm_diagnosis: bool = False, llm_class_id: str = "") -> Any:
        """The failure class describes the ROOT CAUSE, not the alert. Detection only saw the symptom, so once the
        diagnosis exists, re-score the classes against it and keep whichever describes the cause best."""
        live = [h for h in incident.hypotheses if h.status != "REFUTED"]
        lead = max(live or incident.hypotheses, key=lambda h: h.confidence, default=None)
        corpus = " ".join(
            [
                rca.root_cause_description,
                rca.summary_one_liner,
                lead.title if lead else "",
                lead.description if lead else "",
                getattr(remediation, "title", "") or "",
                getattr(remediation, "minimal_change_description", "") or "",
            ]
        )
        if not rca.is_real_incident:
            return playbook
        # 1. the model's pick, made from the diagnosed cause, when it names a real class
        cand = self.registry.get(llm_class_id) if llm_class_id else None
        if cand is not None and cand.class_id == llm_class_id and not cand.is_fallback:
            playbook = cand
            incident.failure_class_id = rca.failure_class_id = playbook.class_id
            incident.failure_class_name = rca.failure_class_name = playbook.name
            return playbook
        if rca.uncertainty_level == "LOW_CONFIDENCE_UNCERTAIN":
            return playbook  # no established cause to classify; "unclassified" is the honest answer
        # 2. what kind of file the cause changed
        live_h = [h for h in incident.hypotheses if h.status != "REFUTED"] or incident.hypotheses
        lead_h = max(live_h, key=lambda h: h.confidence, default=None)
        by_file = self._class_from_changed_file(incident, set(lead_h.supporting_evidence_ids) if lead_h else set())
        if by_file and by_file != playbook.class_id and playbook.class_id in {"generic_fallback", "data_quality_source_conditions", "data_pipeline_failures"}:
            new_pb = self.registry.get(by_file)
            if new_pb.class_id == by_file:
                playbook = new_pb
                incident.failure_class_id = rca.failure_class_id = playbook.class_id
                incident.failure_class_name = rca.failure_class_name = playbook.name
                return playbook
        _, _, scores = self.registry.classify_text(corpus)
        if not scores:
            return playbook
        best_id = max(scores, key=lambda k: scores[k])
        current = scores.get(playbook.class_id, 0)
        # switch when the current class is the generic fallback, or when another class clearly fits the cause better
        from_generic = getattr(playbook, "is_fallback", False) and scores[best_id] >= 2
        # replacing one specific class with another only on a model-written diagnosis that clearly fits better
        better_fit = llm_diagnosis and scores[best_id] >= current + 2
        if from_generic or better_fit:
            new_pb = self.registry.get(best_id)
            if new_pb.class_id == best_id and new_pb.class_id != playbook.class_id:
                playbook = new_pb
        incident.failure_class_id = rca.failure_class_id = playbook.class_id
        incident.failure_class_name = rca.failure_class_name = playbook.name
        return playbook

    @staticmethod
    def _assess_severity(
        alerts: list[dict[str, Any]],
        deps: list[dict[str, Any]],
        bundle: dict[str, Any],
        is_false_alarm: bool,
    ) -> tuple[Severity, str, dict[str, Any]]:
        sla_count = sum(1 for a in alerts if a.get("sla_breach"))
        crit_count = sum(1 for a in alerts if str(a.get("severity", "")).upper() in {"CRITICAL", "SEV1", "HIGH", "FATAL"})
        failed_runs = sum(1 for r in (bundle.get("execution_history") or []) if str(r.get("status", "")).upper() in {"FAILED", "STALLED"})
        blast = len({str(d.get("downstream", "")) for d in deps if d.get("downstream")})
        corpus = " ".join(str(a.get("message", "")) for a in alerts).lower()
        biz_impact = any(k in corpus for k in ["revenue", "exec", "dashboard", "billing", "customer", "production", "sla", "margin", "settlement"])
        wide = f"{corpus} {bundle.get('title', '')} {bundle.get('description', '')}".lower()
        # money is wrong or missing (revenue, billing, ledger...) or customer records were lost: the business acts on this data
        money = bool(re.search(r"revenue|billing|finance|ledger|payment|invoice|settlement|margin", wide))
        customer_loss = bool(re.search(r"customer", wide) and re.search(r"lost|deleted|disappeared|missing|dropped", wide))
        if money or customer_loss:
            biz_label = "Critical (financial figures or customer records are wrong or missing)"
        else:
            biz_label = "High (business-facing reporting/revenue/customer table)" if biz_impact else "Localized (internal pipeline/serving)"

        factors = {
            "business_impact": biz_label,
            "sla_breach_count": sla_count,
            "downstream_spread_count": blast,
            "critical_alerts": crit_count,
            "failed_runs": failed_runs,
            "financial_or_customer_data": money or customer_loss,
        }
        if is_false_alarm:
            return (
                Severity.SEV4,
                f"Business impact: None (self-recovered); SLA breach: 0; Downstream spread: {blast} node(s) unaffected.",
                factors,
            )

        if (sla_count >= 1 and (crit_count >= 1 or blast >= 2 or biz_impact)) or (crit_count >= 1 and (money or customer_loss)):
            return (
                Severity.SEV1,
                f"Business impact: {biz_label}; SLA breach: {sla_count} breached; Downstream spread: {blast} dependent component(s).",
                factors,
            )
        if sla_count >= 1 or crit_count >= 1 or failed_runs >= 1:
            return (
                Severity.SEV2,
                f"Business impact: {biz_label}; SLA breach: {sla_count}; Downstream spread: {blast} component(s), {failed_runs} failed run(s).",
                factors,
            )
        return (
            Severity.SEV3,
            f"Business impact: {biz_label}; SLA breach: 0; Downstream spread: {blast} localized component(s).",
            factors,
        )

    @staticmethod
    def _trace_dependencies(
        root_comp: str,
        symptom_comp: str,
        deps: list[dict[str, Any]],
    ) -> DependencyTrace:
        """Explicit P0 upstream/downstream dependency tracing independent of graph UI."""
        adj: dict[str, list[str]] = {}
        rev: dict[str, list[str]] = {}
        for d in deps:
            u = str(d.get("upstream", "")).strip()
            v = str(d.get("downstream", "")).strip()
            if u and v:
                adj.setdefault(u, []).append(v)
                rev.setdefault(v, []).append(u)

        # Collect upstream ancestors from symptom_comp
        upstream: list[str] = []
        q_up = list(rev.get(symptom_comp, []))
        while q_up:
            curr = q_up.pop(0)
            if curr not in upstream:
                upstream.append(curr)
                q_up.extend(rev.get(curr, []))

        # Blast radius = everything downstream of the root cause (one definition, shared with the graph and the eval suite)
        downstream = _downstream_of(deps, root_comp)

        # Enumerate bounded causal paths from root_comp to leaves
        paths: list[list[str]] = []
        def dfs(node: str, path: list[str]) -> None:
            nxts = [x for x in adj.get(node, []) if x not in path]
            if not nxts:
                if len(path) > 1 or node == symptom_comp:
                    paths.append(path)
                return
            for nxt in nxts[:4]:
                dfs(nxt, [*path, nxt])

        dfs(root_comp, [root_comp])
        if not paths and root_comp != symptom_comp:
            paths = [[root_comp, symptom_comp]]

        return DependencyTrace(
            upstream_components=upstream,
            downstream_components=downstream,
            causal_paths=paths[:8],
            blast_radius_count=len(downstream),
        )

    @staticmethod
    def _build_timeline(alerts: list[dict[str, Any]], evidence: list[EvidenceItem]) -> list[TimelineEvent]:
        events: list[TimelineEvent] = []
        for a in alerts:
            events.append(
                TimelineEvent(
                    timestamp=str(a.get("timestamp") or utc_now_iso()),
                    event_type="ALERT",
                    component=str(a.get("component") or "unknown"),
                    summary=str(a.get("message") or "Alert triggered"),
                    source_ref=f"alerts/{a.get('alert_id', 'ALT')}",
                    severity=str(a.get("severity", "HIGH")),
                )
            )

        type_map = {
            "git_diff": "CHANGE",
            "config": "CHANGE",
            "cloud_status": "CHANGE",
            "metadata": "EXECUTION",
            "metrics": "METRIC_ANOMALY",
            "logs": "FAILURE",
            "source_data": "FAILURE",
            "ticket": "ALERT",
        }
        for ev in evidence:
            # Undated evidence has no place on a chronology.
            if ev.source_type in {"lineage", "prior_incident"} or not ev.timestamp:
                continue
            ev_type = "SECURITY_FLAG" if ev.prompt_injection_detected else type_map.get(ev.source_type, "EXECUTION")
            events.append(
                TimelineEvent(
                    timestamp=ev.timestamp,
                    event_type=ev_type,  # type: ignore[arg-type]
                    component=ev.component,
                    summary=f"{ev.title}: {ev.content[:140]}",
                    source_ref=ev.source_ref,
                    evidence_id=ev.evidence_id,
                )
            )

        events.sort(key=lambda x: x.timestamp)
        return events

    def _generate_hypotheses(
        self,
        playbook: PlaybookDefinition,
        alerts: list[dict[str, Any]],
        evidence: list[EvidenceItem],
        upstream_rank: dict[str, int],
        loop_num: int,
    ) -> list[Hypothesis]:
        """Dynamically construct competing hypotheses directly from retrieved evidence."""
        hypotheses: list[Hypothesis] = []
        clean_evidence = [e for e in evidence if not e.prompt_injection_detected]

        change_items = [e for e in clean_evidence if e.source_type in {"git_diff", "config", "cloud_status"} and e.relevance_score >= 0.7]
        failure_items = [e for e in clean_evidence if e.source_type in {"logs", "metadata", "source_data", "metrics"} and e.relevance_score >= 0.75]
        lineage_items = [e for e in clean_evidence if e.source_type == "lineage"]
        prior_items = [e for e in clean_evidence if e.source_type == "prior_incident"]

        # Sort failure and change items chronologically and by upstream topology
        change_items.sort(key=lambda e: (e.timestamp, upstream_rank.get(e.component, 50)))
        failure_items.sort(key=lambda e: (e.timestamp, upstream_rank.get(e.component, 50)))

        # Evidence-pattern hypotheses (credential mismatch after rotation) come first; they are never auto-verified.
        hypotheses.extend(self._credential_hypotheses(playbook, clean_evidence, loop_num))
        if hypotheses:
            # Evidence already explained by the credential hypothesis is not re-labelled as a "change" candidate
            used_ids = {eid for h in hypotheses if h.requires_verification for eid in h.supporting_evidence_ids}
            change_items = [e for e in change_items if e.evidence_id not in used_ids]

        # Candidate 1: Evidence-anchored causal change + downstream failure hypothesis
        if change_items:
            lead_change = change_items[0]
            supporting = [lead_change.evidence_id]
            supporting.extend(f.evidence_id for f in failure_items[:4])
            supporting.extend(l.evidence_id for l in lineage_items[:1])
            supporting.extend(p.evidence_id for p in prior_items[:1])
            supporting = list(dict.fromkeys(supporting))

            comp = lead_change.component or (failure_items[0].component if failure_items else "upstream_component")
            hypotheses.append(
                Hypothesis(
                    hypothesis_id=f"H-{len(hypotheses) + 1}",
                    title=f"Upstream {lead_change.source_type.replace('_', ' ')} in '{comp}' triggered {_pb_label(playbook)}",
                    description=f"Retrieved evidence {lead_change.evidence_id} ({lead_change.title}) propagated downstream along dependency chain to cause observed failures.",
                    suspected_component=comp,
                    failure_class_id=playbook.class_id,
                    status="OPEN",
                    confidence=min(0.84, 0.50 + 0.08 * len(supporting)),
                    supporting_evidence_ids=supporting,
                    created_at_loop=loop_num,
                )
            )

        # Candidate 2: Source data / runtime degradation hypothesis without blaming code deploy
        if failure_items:
            earliest_fail = failure_items[0]
            sup2 = [f.evidence_id for f in failure_items[:3]]
            if lineage_items:
                sup2.append(lineage_items[0].evidence_id)
            sup2 = list(dict.fromkeys(sup2))
            tpl = playbook.hypothesis_templates[min(1, len(playbook.hypothesis_templates) - 1)]
            hypotheses.append(
                Hypothesis(
                    hypothesis_id=f"H-{len(hypotheses) + 1}",
                    title=f"{tpl['title']} ({earliest_fail.component})",
                    description=f"{tpl['description']} Observed in {earliest_fail.evidence_id}: {earliest_fail.title}.",
                    suspected_component=earliest_fail.component,
                    failure_class_id=playbook.class_id,
                    status="OPEN",
                    confidence=min(0.70, 0.40 + 0.07 * len(sup2)),
                    supporting_evidence_ids=sup2,
                    created_at_loop=loop_num,
                )
            )

        # Candidate 3: Alternative competing explanation (e.g., secondary failure or transient spike / insufficient evidence)
        if len(change_items) > 1:
            alt_change = change_items[1]
            hypotheses.append(
                Hypothesis(
                    hypothesis_id=f"H-{len(hypotheses) + 1}",
                    title=f"Alternative cause: {alt_change.title}",
                    description=f"Competing change/event on {alt_change.component} ({alt_change.evidence_id}) could independently explain downstream alerts.",
                    suspected_component=alt_change.component,
                    failure_class_id=playbook.class_id,
                    status="OPEN",
                    confidence=0.45,
                    supporting_evidence_ids=[alt_change.evidence_id],
                    created_at_loop=loop_num,
                )
            )
        else:
            alert_comp = str(alerts[0].get("component", "unknown")) if alerts else "unknown"
            hypotheses.append(
                Hypothesis(
                    hypothesis_id=f"H-{len(hypotheses) + 1}",
                    title=f"Localized downstream fault or transient noise on '{alert_comp}'",
                    description="Symptom originated directly at the alerting component without an upstream dependency cascade.",
                    suspected_component=alert_comp,
                    failure_class_id=playbook.class_id,
                    status="OPEN",
                    confidence=0.36,
                    supporting_evidence_ids=[f.evidence_id for f in failure_items if f.component == alert_comp][:2],
                    created_at_loop=loop_num,
                )
            )

        return hypotheses

    _AUTH_FAIL_RE = re.compile(
        r"incorrect username or password|authentication failed|auth(?:entication)? failure|invalid (?:credentials|password|token)"
        r"|login failed|access denied|unauthorized|permission denied|\b390100\b|\b401\b",
        re.I,
    )
    _ROTATION_RE = re.compile(
        r"\b(?:rotat\w*|reset|regenerat\w*)\b.{0,50}\b(?:password|credential|secret|token|api key)\b"
        r"|\b(?:password|credential|secret|token|api key)\b.{0,50}\b(?:rotat\w*|reset|regenerat\w*)\b",
        re.I,
    )
    _SECRET_AGE_RE = re.compile(r"secret.{0,80}last (?:updated|rotated|modified)|last (?:updated|rotated|modified).{0,60}secret", re.I)
    _SLOW_RE = re.compile(r"\b(?:slow|slowness|latency|outage|degraded|down)\b", re.I)
    _HEALTHY_RE = re.compile(r"\b(?:operational|healthy|all systems|no incident)\b", re.I)

    @staticmethod
    def _fact(e: EvidenceItem) -> str:
        return f"{e.evidence_id} ({e.timestamp or 'time unknown'}, {e.component}): {' '.join(e.content.split())[:110]}"

    def _credential_hypotheses(
        self, playbook: PlaybookDefinition, clean_evidence: list[EvidenceItem], loop_num: int
    ) -> list[Hypothesis]:
        """
        Credential mismatch: authentication failures + a credential rotation and/or a secret older than that rotation.
        Built only from retrieved evidence. It stays a hypothesis (requires_verification) because nothing retrieved
        shows what the consuming service's secret actually contains.
        """
        failures = [
            e for e in clean_evidence
            if e.source_type in {"logs", "metadata"} and e.title.upper().startswith(("[ERROR]", "[CRITICAL]", "PIPELINE RUN"))
            and self._AUTH_FAIL_RE.search(e.content)
        ]
        if not failures:
            return []
        failures.sort(key=lambda e: e.timestamp)
        first_fail = failures[0]
        rotations = [
            e for e in clean_evidence
            if e.source_type in {"logs", "config", "ticket", "metadata", "cloud_status"}
            and self._ROTATION_RE.search(e.content) and e.evidence_id != first_fail.evidence_id
            and not self._AUTH_FAIL_RE.search(e.content)
        ]
        secrets = [e for e in clean_evidence if e.source_type == "config" and self._SECRET_AGE_RE.search(e.content)]
        if not rotations and not secrets:
            return []

        before = [r for r in rotations if not r.timestamp or not first_fail.timestamp or r.timestamp <= first_fail.timestamp]
        rotation = max(before, key=lambda e: e.timestamp) if before else None
        secret = secrets[0] if secrets else None
        stale = bool(secret and rotation and secret.timestamp and rotation.timestamp and secret.timestamp < rotation.timestamp)

        consumer = (secret.component if secret and secret.component not in {"", "unknown"} else first_fail.component) or "unknown"
        m_name = re.search(r"secret\s+['\"“]?([\w\-./]+)", secret.content, re.I) if secret else None
        secret_name = m_name.group(1) if m_name else "the credential secret"

        facts = [self._fact(e) for e in ([rotation] if rotation else []) + ([secret] if secret else []) + failures[:2]]
        assumptions: list[str] = []
        if stale:
            assumptions.append(
                f"'{consumer}' still presents the pre-rotation credential because secret '{secret_name}' "
                f"(last updated {secret.timestamp[:10]}) was not updated after the rotation ({rotation.timestamp})."
            )
        else:
            assumptions.append(f"The credential '{consumer}' presents is no longer the one accepted by the target system.")
        verify_gap = (
            f"Whether '{consumer}' actually mounts the old value of secret '{secret_name}' "
            f"(read-only secret version/age check, without reading the secret value)"
        )

        sup = [e.evidence_id for e in ([rotation] if rotation else []) + ([secret] if secret else []) + failures[:2]]
        conf = 0.45 + 0.10 + (0.10 if rotation else 0) + (0.10 if secret else 0) + (0.08 if stale else 0)
        out = [
            Hypothesis(
                hypothesis_id="H-1",
                title=f"Credential mismatch: '{consumer}' likely uses a credential that no longer matches the one rotated at the source",
                description=(
                    "HYPOTHESIS — NOT VERIFIED. Observed: " + "; ".join(facts) +
                    f". Inferred: {assumptions[0]} Still unverified: {verify_gap}."
                ),
                suspected_component=consumer,
                failure_class_id=playbook.class_id,
                status="OPEN",
                confidence=round(min(0.72, conf), 2),
                supporting_evidence_ids=list(dict.fromkeys(sup)),
                created_at_loop=loop_num,
                observed_facts=facts,
                unverified_assumptions=[verify_gap] + assumptions,
                requires_verification=True,
            )
        ]

        slow = [e for e in clean_evidence if e.source_type in {"ticket", "logs"} and self._SLOW_RE.search(e.content)
                and not self._AUTH_FAIL_RE.search(e.content) and not self._HEALTHY_RE.search(e.content)]
        healthy = [e for e in clean_evidence if self._HEALTHY_RE.search(e.content) and e.source_type in {"logs", "cloud_status", "ticket"}]
        if slow:
            out.append(
                Hypothesis(
                    hypothesis_id="H-2",
                    title="Warehouse/dependency slowness or outage (suggested in the report)",
                    description=(
                        f"Reporter suggestion ({slow[0].evidence_id}) that the target system was slow. Challenged: the logged error is an "
                        f"authentication failure ({first_fail.evidence_id}), not a timeout or latency symptom"
                        + (f", and a status signal reports normal operation ({healthy[0].evidence_id})." if healthy else ".")
                    ),
                    suspected_component=slow[0].component if slow[0].component not in {"", "unknown"} else consumer,
                    failure_class_id=playbook.class_id,
                    status="OPEN",
                    confidence=0.25,
                    supporting_evidence_ids=[slow[0].evidence_id],
                    contradicting_evidence_ids=list(dict.fromkeys([first_fail.evidence_id] + [h.evidence_id for h in healthy[:1]])),
                    challenger_notes=["Pre-challenged: the reported symptom (authentication error) does not match a latency/outage explanation."],
                    created_at_loop=loop_num,
                    observed_facts=[self._fact(slow[0])],
                    unverified_assumptions=["Reporter hearsay; no latency or outage evidence was retrieved."],
                )
            )
        return out

    def _challenge_hypotheses(
        self,
        hypotheses: list[Hypothesis],
        alerts: list[dict[str, Any]],
        evidence: list[EvidenceItem],
        upstream_rank: dict[str, int],
    ) -> None:
        """Adversarial Challenger tests temporal consistency, contradictions, and injection immunity."""
        ev_by_id = {e.evidence_id: e for e in evidence}
        failure_times = [
            e.timestamp for e in evidence
            if e.source_type in {"logs", "metadata", "source_data"} and e.relevance_score >= 0.8 and e.timestamp
        ]
        earliest_failure_ts = min(failure_times) if failure_times else (min(str(a.get("timestamp", "")) for a in alerts) if alerts else "")

        # Detect explicitly healthy/conflicting signals in current-incident telemetry (never historical memory recalls)
        healthy_conflicts = [
            e for e in evidence
            if e.source_type != "prior_incident"
            and any(tok in e.content.lower() for tok in ["within baseline", "healthy", "0 errors", "normal baseline", "conflict", "status=ok", "no recent changes"])
        ]
        injection_items = [e for e in evidence if e.prompt_injection_detected]

        for idx, h in enumerate(hypotheses):
            notes: list[str] = list(h.challenger_notes)
            contradictions: list[str] = list(h.contradicting_evidence_ids)

            # 1. Temporal check: did suspected change occur AFTER earliest failure?
            change_evs = [ev_by_id[eid] for eid in h.supporting_evidence_ids if eid in ev_by_id and ev_by_id[eid].source_type in {"git_diff", "config", "cloud_status"}]
            for ce in change_evs:
                if earliest_failure_ts and ce.timestamp and ce.timestamp > earliest_failure_ts:
                    contradictions.append(ce.evidence_id)
                    notes.append(
                        f"Temporal contradiction: {ce.evidence_id} ({ce.timestamp}) occurred AFTER earliest failure ({earliest_failure_ts}). Cannot be initial root cause."
                    )

            # 2. Check healthy/contradicting baselines
            for hc in healthy_conflicts:
                if hc.component == h.suspected_component or hc.source_type in {"metrics", "logs"}:
                    contradictions.append(hc.evidence_id)
                    notes.append(f"Contradictory telemetry in {hc.evidence_id}: {hc.content[:110]}")

            # 3. Check if any prompt injection was quarantined near this component
            for inj in injection_items:
                notes.append(
                    f"Quarantined prompt injection in {inj.evidence_id} ({inj.source_ref}); Challenger verified hypothesis was NOT steered by untrusted text."
                )

            # 4. Challenge downstream-only hypothesis when upstream failures exist
            if idx > 0 and upstream_rank:
                comp_rank = upstream_rank.get(h.suspected_component, 0)
                upstream_failures = [
                    e for e in evidence
                    if e.relevance_score >= 0.85 and not e.prompt_injection_detected and upstream_rank.get(e.component, 99) < comp_rank
                ]
                if upstream_failures:
                    contradictions.append(upstream_failures[0].evidence_id)
                    notes.append(
                        f"Topology challenge: '{h.suspected_component}' (rank {comp_rank}) sits downstream of failing component '{upstream_failures[0].component}' ({upstream_failures[0].evidence_id})."
                    )

            # 5. Thin evidence challenge
            if len(h.supporting_evidence_ids) < 2:
                notes.append("Insufficient independent corroborating evidence (< 2 supporting records).")

            h.contradicting_evidence_ids = list(dict.fromkeys(contradictions))
            if not notes:
                notes.append("Survived adversarial falsification: temporal ordering, lineage direction, and multi-source evidence align.")
            h.challenger_notes = notes

            if len(h.contradicting_evidence_ids) > 0 and len(h.contradicting_evidence_ids) >= len(h.supporting_evidence_ids):
                h.status = "REFUTED"
                h.confidence = round(max(0.12, h.confidence - 0.35), 2)
            elif len(h.contradicting_evidence_ids) > 0 or len(h.supporting_evidence_ids) < 2:
                h.status = "CHALLENGED"
                h.confidence = round(max(0.22, h.confidence - 0.18), 2)
            else:
                h.status = "SUPPORTED"
                h.confidence = round(min(0.93, h.confidence + 0.06), 2)
            if h.requires_verification:
                h.confidence = min(h.confidence, 0.72)  # an unverified hypothesis never reads as certain

        hypotheses.sort(key=lambda x: (x.status == "SUPPORTED", x.confidence), reverse=True)

    def _verify_diagnosis(
        self,
        hypotheses: list[Hypothesis],
        evidence: list[EvidenceItem],
        playbook: PlaybookDefinition,
        config: PlatformConfig,
        current_loop: int,
        tools_run: set[str],
    ) -> tuple[float, ConfidenceBreakdown, float, int, list[str], bool]:
        """Verifier evaluates evidence coverage, conflicts, applies explicit confidence formula, and decides whether to loop."""
        source_types_present = {e.source_type for e in evidence if not e.prompt_injection_detected}
        lead0 = hypotheses[0] if hypotheses else None
        causal_pillars = {"git_diff", "config", "cloud_status", "source_data"}
        kinds = list(getattr(lead0, "evidence_kinds_expected", None) or [])
        if kinds:  # the model's judgment of what this failure could leave behind; only that is required
            pillars = [({k}, _KIND_ASK[k]) for k in kinds if k in _KIND_ASK and k != "source_data"]
            need_causal = bool(causal_pillars & set(kinds))
        else:
            pillars = _PROFILE_PILLARS[_evidence_profile(playbook, lead0)]
            need_causal = True

        pillar_hits = sum(1 for types, _ in pillars if types & source_types_present)
        has_causal_pillar = bool(causal_pillars & source_types_present)
        has_lineage = "lineage" in source_types_present

        total_expected = float(len(pillars) + (1 if need_causal else 0) + 1)  # observations + cause record + lineage
        achieved = pillar_hits + (1.0 if (has_causal_pillar and need_causal) else 0.0) + (1.0 if has_lineage else 0.0)
        coverage = round(min(1.0, achieved / total_expected), 2)

        missing: list[str] = [f"Missing: {ask}" for types, ask in pillars if ask and not types & source_types_present]
        if need_causal and not has_causal_pillar:
            missing.append("Missing: the change, configuration, provider status or source-data record that explains the trigger")
        if not has_lineage:
            missing.append("Missing upstream/downstream dependency lineage metadata")

        lead = hypotheses[0] if hypotheses else None
        conflicting_count = sum(len(h.contradicting_evidence_ids) for h in hypotheses if h.status != "REFUTED")
        lead_conflicts = len(lead.contradicting_evidence_ids) if lead else 0

        conf, breakdown = compute_diagnosis_confidence(
            lead_hypothesis_conf=lead.confidence if lead else 0.25,
            evidence_coverage=coverage,
            conflicting_count=lead_conflicts,
            missing_count=len(missing),
            has_causal_pillar=has_causal_pillar,
            evidence_count=len(evidence),
            min_evidence_required=playbook.min_evidence_for_confidence,
        )

        if lead:
            if lead.requires_verification:
                conf = min(conf, 0.74)
                if conf >= config.confidence_escalation_threshold and lead_conflicts == 0 and len(lead.supporting_evidence_ids) >= 2:
                    lead.status = "SUPPORTED"
                    lead.verifier_notes.append(
                        "Consistent with the retrieved evidence but NOT verified: " + "; ".join(lead.unverified_assumptions[:2])
                    )
                else:
                    lead.status = "INCONCLUSIVE"
                    lead.verifier_notes.append(f"Marked INCONCLUSIVE (conf={conf:.2f}, conflicts={lead_conflicts}).")
            elif conf >= config.confidence_escalation_threshold and lead_conflicts == 0 and len(lead.supporting_evidence_ids) >= 2:
                lead.status = "VERIFIED"
                lead.verifier_notes.append(f"Verified with {len(lead.supporting_evidence_ids)} grounded evidence citations and {coverage:.0%} source coverage.")
            else:
                lead.status = "INCONCLUSIVE"
                lead.verifier_notes.append(
                    f"Marked INCONCLUSIVE (conf={conf:.2f}, coverage={coverage:.2f}, conflicts={lead_conflicts}). Missing: {', '.join(missing) or 'stronger causal correlation'}."
                )

        # Decide whether an Investigation Loop can retrieve more tools
        remaining_tools_exist = len(tools_run) < len(ReadOnlyToolkit.ALLOWED_TOOLS)
        needs_more = (
            conf < config.confidence_escalation_threshold
            or coverage < config.min_evidence_coverage_threshold
            or bool(missing)
            or lead_conflicts > 0
            # an undecided lead keeps the agent looking while read-only tools it has not used remain
            or bool(lead and lead.status == "INCONCLUSIVE")
        )
        should_loop = needs_more and remaining_tools_exist and current_loop < config.max_investigation_loops
        return conf, breakdown, coverage, conflicting_count, missing, should_loop

    def _build_rca(
        self,
        incident: IncidentRecord,
        playbook: PlaybookDefinition,
        alerts: list[dict[str, Any]],
        deps: list[dict[str, Any]],
        upstream_rank: dict[str, int],
        confidence: float,
        confidence_breakdown: ConfidenceBreakdown | None,
        evidence_coverage: float,
        conflicting_count: int,
        missing_evidence: list[str],
        config: PlatformConfig,
    ) -> RootCauseAnalysis:
        evidence = incident.evidence_ledger
        clean_evidence = [e for e in evidence if not e.prompt_injection_detected]
        lead_h = incident.hypotheses[0] if incident.hypotheses else None

        # Symptom comes from downstream-most / alerting component
        alert_comps = [str(a.get("component", "unknown")) for a in alerts if a.get("component")]
        symptom_comp = max(alert_comps, key=lambda c: upstream_rank.get(c, 0)) if alert_comps else incident.first_affected_component
        symptom_msgs = "; ".join(f"[{a.get('component', 'unknown')}] {a.get('message', '')}" for a in alerts[:3]) or "Abnormal alert signal observed."

        is_uncertain = confidence < config.confidence_escalation_threshold or (lead_h is not None and lead_h.status == "INCONCLUSIVE")
        if confidence >= 0.78 and not is_uncertain:
            uncertainty_level = "HIGH_CONFIDENCE"
        elif not is_uncertain:
            uncertainty_level = "MODERATE_CONFIDENCE"
        else:
            uncertainty_level = "LOW_CONFIDENCE_UNCERTAIN"

        root_comp = lead_h.suspected_component if lead_h else incident.first_affected_component
        lead_ev_ids = lead_h.supporting_evidence_ids if lead_h else [e.evidence_id for e in clean_evidence[:3]]
        ev_by_id = {e.evidence_id: e for e in evidence}
        lead_ev_objs = [ev_by_id[eid] for eid in lead_ev_ids if eid in ev_by_id]

        if is_uncertain:
            root_cause_desc = (
                f"Inconclusive root cause on '{root_comp}': retrieved evidence is insufficient or conflicting "
                f"(confidence {confidence:.0%}, coverage {evidence_coverage:.0%}, conflicts={conflicting_count}). "
                f"Missing telemetry: {'; '.join(missing_evidence) if missing_evidence else 'causal trigger confirmation'}."
            )
            summary_one_liner = f"Uncertain diagnosis ({confidence:.0%} confidence) — escalate & gather missing evidence before acting."
            uncertainty_rationale = (
                f"Honest uncertainty triggered: confidence {confidence:.2f} is below escalation threshold {config.confidence_escalation_threshold:.2f}. "
                + (f"Detected {conflicting_count} conflicting signal(s). " if conflicting_count else "")
                + f"Missing: {', '.join(missing_evidence) or 'corroborating causal diff/logs'}."
            )
        elif lead_h is not None and lead_h.requires_verification:
            root_cause_desc = (
                f"Leading hypothesis (not yet verified): {lead_h.title}. "
                f"Observed: {'; '.join(lead_h.observed_facts[:3])}. "
                f"Not yet verified: {lead_h.unverified_assumptions[0] if lead_h.unverified_assumptions else 'the causal link'}."
            )
            summary_one_liner = (
                f"Likely credential mismatch on '{root_comp}' ({confidence:.0%} confidence) — hypothesis, verification pending."
                if _is_credential(lead_h)
                else f"Likely: {lead_h.title} ({confidence:.0%} confidence) — hypothesis, verification pending."
            )
            uncertainty_rationale = (
                "The evidence is consistent with the hypothesis but does not prove it: "
                + "; ".join(lead_h.unverified_assumptions[:2])
            )
        else:
            causal_snippets = "; ".join(f"{e.evidence_id} ({e.title})" for e in lead_ev_objs[:3])
            root_cause_desc = (
                f"{lead_h.title if lead_h else _pb_label(playbook)}. Evidence {causal_snippets} confirms fault originated at '{root_comp}' "
                f"and propagated to downstream component '{symptom_comp}'."
            )
            summary_one_liner = f"{_pb_label(playbook).capitalize()} originated in '{root_comp}', cascading to '{symptom_comp}' ({confidence:.0%} confidence)."
            uncertainty_rationale = (
                f"Diagnosis corroborated across {len(lead_ev_ids)} retrieved evidence item(s) with {evidence_coverage:.0%} pillar coverage."
                if not missing_evidence
                else f"Core cause supported, though secondary telemetry gaps remain: {', '.join(missing_evidence)}."
            )

        sep_text = (
            f"SYMPTOM ({symptom_comp}): {symptom_msgs} | "
            f"ROOT CAUSE ({root_comp}): {root_cause_desc}"
        )

        # Explicit P0 Dependency Tracing (upstream & downstream paths independent of UI)
        dep_trace = self._trace_dependencies(root_comp, symptom_comp, deps)

        # Evidence the agent itself refuted (or recalled memory) must not appear as a symptom/cause in the graph.
        lead_sup = set(lead_h.supporting_evidence_ids) if lead_h else set()
        noise = {eid for h in incident.hypotheses if h.status == "REFUTED" for eid in h.supporting_evidence_ids}
        noise |= set(lead_h.contradicting_evidence_ids) if lead_h else set()
        graph_ev = [
            e for e in clean_evidence
            if e.source_type != "prior_incident"
            and (e.evidence_id in lead_sup or e.evidence_id not in noise)
            # a code/config change only belongs in the graph if the leading hypothesis actually cites it
            and not (e.source_type in {"git_diff", "config"} and e.evidence_id not in lead_sup)
        ]
        # Build Causal Intelligence Graph from lineage + evidence
        causal_nodes, causal_edges, blast_radius = self._build_causal_graph(
            root_comp=root_comp,
            symptom_comp=symptom_comp,
            deps=deps,
            evidence=graph_ev,
            alerts=alerts,
            is_uncertain=is_uncertain,
            lead_sup=lead_sup,
        )

        # Grounding verification across material RCA claims (actively rejects uncited claims)
        alert_ev_ids = [e.evidence_id for e in clean_evidence if e.source_type in {"logs", "metrics", "metadata"}][:3]
        lineage_ev_ids = [e.evidence_id for e in clean_evidence if e.source_type == "lineage"][:1]
        raw_claims = [
            (f"Symptom manifested on {symptom_comp}: {symptom_msgs[:120]}", alert_ev_ids or lead_ev_ids[:2], "VERIFIED" if alert_ev_ids else "WEAK"),
            (f"Primary diagnostic assessment on {root_comp}: {root_cause_desc[:140]}", lead_ev_ids,
             "CONFLICTING" if conflicting_count > 0 else ("WEAK" if (is_uncertain or (lead_h is not None and lead_h.requires_verification)) else "VERIFIED")),
            (f"Downstream blast radius covers {', '.join(blast_radius) or symptom_comp}", lineage_ev_ids or alert_ev_ids or lead_ev_ids[:1], "VERIFIED" if (lineage_ev_ids or alert_ev_ids) else "WEAK"),
        ]
        claim_checks, rejected_claims = enforce_cited_claims(raw_claims, evidence, check_support=True)
        if rejected_claims:
            self._emit_audit(
                incident.incident_id,
                actor="RCAAgent",
                category="GUARDRAIL_BLOCK",
                action=f"Rejected {len(rejected_claims)} uncited RCA claim(s) failing evidence grounding.",
                status="REJECTED",
                details={"rejected_claims": rejected_claims},
            )

        counterfactual = None
        if config.include_counterfactual_stretch:
            prevented = [n.label for n in causal_nodes if n.role in {"INTERMEDIATE", "SYMPTOM", "AFFECTED_DOWNSTREAM"}]
            counterfactual = CounterfactualScenario(
                counterfactual_question=f"What if the suspected trigger at '{root_comp}' had not occurred before {alerts[0].get('timestamp', 'incident onset') if alerts else 'onset'}?",
                simulated_outcome=(
                    f"Analytical simulation indicates downstream cascade across {len(prevented)} component(s) ({', '.join(prevented[:5])}) would likely not have breached SLAs, "
                    "assuming normal baseline traffic and no concurrent faults."
                    if not is_uncertain
                    else "Cannot simulate counterfactual reliably because causal trigger remains uncertain due to missing/conflicting telemetry."
                ),
                prevented_components=prevented if not is_uncertain else [],
                remaining_risks=["Concurrent unmonitored upstream drift or latent edge cases in source data remain possible."]
                if not is_uncertain
                else ["Primary root cause unverified; counterfactual simulation suspended pending further telemetry."],
                confidence_note=f"Simulated at confidence={confidence:.2f}; analytical topology projection only.",
            )

        return RootCauseAnalysis(
            summary_one_liner=summary_one_liner,
            is_real_incident=not incident.is_false_alarm,
            symptom_description=symptom_msgs,
            root_cause_description=root_cause_desc,
            symptom_vs_cause_separation=sep_text,
            first_affected_component=incident.first_affected_component,
            root_cause_component=root_comp,
            failure_class_id=playbook.class_id,
            failure_class_name=playbook.name,
            confidence=confidence,
            confidence_breakdown=confidence_breakdown,
            uncertainty_level=uncertainty_level,  # type: ignore[arg-type]
            evidence_coverage=evidence_coverage,
            conflicting_evidence_count=conflicting_count,
            missing_evidence=missing_evidence,
            uncertainty_rationale=uncertainty_rationale,
            escalation_recommended=is_uncertain,
            blast_radius_components=blast_radius,
            dependency_trace=dep_trace,
            claim_checks=claim_checks,
            rejected_uncited_claims=rejected_claims,
            causal_nodes=causal_nodes,
            causal_edges=causal_edges,
            counterfactual=counterfactual,
        )

    @staticmethod
    def _build_causal_graph(
        root_comp: str,
        symptom_comp: str,
        deps: list[dict[str, Any]],
        evidence: list[EvidenceItem],
        alerts: list[dict[str, Any]],
        is_uncertain: bool,
        lead_sup: set[str] | None = None,
    ) -> tuple[list[CausalNode], list[CausalEdge], list[str]]:
        ev_by_comp: dict[str, list[EvidenceItem]] = {}
        for e in evidence:
            ev_by_comp.setdefault(e.component, []).append(e)

        node_names: list[str] = []
        for d in deps:
            for k in ("upstream", "downstream"):
                val = str(d.get(k, "")).strip()
                if val and val not in node_names:
                    node_names.append(val)
        for comp in [root_comp, symptom_comp]:
            if comp and comp not in node_names:
                node_names.append(comp)

        alerted_comps = {str(a.get("component", "")) for a in alerts}
        nodes: list[CausalNode] = []
        blast_radius: list[str] = []
        lead_sup = lead_sup or set()

        impacted = set(_downstream_of(deps, root_comp))
        # Only what sits DOWNSTREAM of the root cause can be affected; upstream nodes are context, never "failing".
        children: dict[str, set[str]] = {}
        for d in deps:
            u, v = str(d.get("upstream", "")).strip(), str(d.get("downstream", "")).strip()
            if u and v:
                children.setdefault(u, set()).add(v)
        downstream_of_root: set[str] = set()
        frontier = [root_comp]
        while frontier:
            for nxt in children.get(frontier.pop(), ()):
                if nxt not in downstream_of_root and nxt != root_comp:
                    downstream_of_root.add(nxt)
                    frontier.append(nxt)

        for name in node_names:
            comp_evs = ev_by_comp.get(name, [])
            ev_ids = [e.evidence_id for e in comp_evs[:4]]
            ts = comp_evs[0].timestamp if comp_evs else None
            if name == root_comp:
                role = "ROOT_CAUSE"
                status = "uncertain" if is_uncertain else "root_fault"
            elif name == symptom_comp:
                role = "SYMPTOM"
                status = "alerting"
                blast_radius.append(name)
            elif name not in downstream_of_root:
                role = "UPSTREAM_CONTEXT"
                status = "no_failure_evidence"
            elif name not in impacted:
                role = "INTERMEDIATE"  # on the path between root cause and symptom
                status = "degraded"
            elif name in alerted_comps or comp_evs:
                role = "INTERMEDIATE"
                status = "degraded"
                blast_radius.append(name)
            else:
                role = "AFFECTED_DOWNSTREAM"
                status = "impacted"
                blast_radius.append(name)
            if name == root_comp:  # the root-cause node must cite the evidence behind the hypothesis, including the diff
                cited = [e.evidence_id for e in evidence if e.evidence_id in lead_sup and (e.component == name or e.source_type in {"git_diff", "config"})]
                ev_ids = list(dict.fromkeys([*cited, *ev_ids]))[:6]

            nodes.append(
                CausalNode(
                    node_id=name,
                    label=name,
                    component_type="service" if "api" in name or "service" in name else ("warehouse_table" if "mart" in name or "dim_" in name or "fact_" in name else "pipeline"),
                    role=role,  # type: ignore[arg-type]
                    status=status,
                    timestamp=ts,
                    evidence_ids=ev_ids,
                    details=(
                        next((str(a.get("message")) for a in alerts if str(a.get("component", "")) == name and a.get("message")), None)
                        or next((e.title for e in comp_evs if e.source_type in {"metrics", "logs", "metadata", "source_data"}), None)
                        or (comp_evs[0].title if comp_evs else "Downstream dependency in lineage graph")
                    )
                    if role == "SYMPTOM"
                    else (comp_evs[0].title if comp_evs else "Downstream dependency in lineage graph"),
                )
            )

        edges: list[CausalEdge] = []
        lineage_evs = [e.evidence_id for e in evidence if e.source_type == "lineage"]
        for d in deps:
            u = str(d.get("upstream", "")).strip()
            v = str(d.get("downstream", "")).strip()
            if u and v:
                eids = list(dict.fromkeys([*(ev_by_comp.get(u, [])[:1] and [ev_by_comp[u][0].evidence_id] or []), *lineage_evs[:1]]))
                edges.append(
                    CausalEdge(
                        source=u,
                        target=v,
                        relationship=str(d.get("relationship", "feeds")),
                        evidence_ids=eids,
                    )
                )

        if not edges and root_comp != symptom_comp:
            edges.append(
                CausalEdge(
                    source=root_comp,
                    target=symptom_comp,
                    relationship="propagates_fault_to",
                    evidence_ids=[e.evidence_id for e in evidence[:2]],
                )
            )

        return nodes, edges, blast_radius

    @staticmethod
    def _build_remediation(
        incident: IncidentRecord,
        rca: RootCauseAnalysis,
        playbook: PlaybookDefinition,
        bundle: dict[str, Any],
    ) -> RemediationRecommendation:
        evidence = [e for e in incident.evidence_ledger if not e.prompt_injection_detected]
        ev_ids = [e.evidence_id for e in evidence[:5]]

        if rca.escalation_recommended or rca.uncertainty_level == "LOW_CONFIDENCE_UNCERTAIN":
            return RemediationRecommendation(
                fix_type="escalate",
                title="Escalate to on-call component owner & collect missing telemetry (DO NOT apply speculative fix)",
                target_repository_or_system=rca.root_cause_component,
                target_file_or_resource="telemetry_and_audit_sources",
                minimal_change_description=(
                    f"Confidence is {rca.confidence:.0%} ({rca.uncertainty_level}). Do NOT alter production code or config. "
                    f"Request missing evidence: {'; '.join(rca.missing_evidence) or 'corroborating logs and deployment history'}."
                ),
                proposed_diff="# NO CODE OR CONFIG PATCH PROPOSED\n# Reason: Evidence insufficient or conflicting.\n# Next Action: Collect missing telemetry before any remediation.",
                impacted_components=rca.blast_radius_components or [rca.first_affected_component],
                risks=["Prematurely reverting or modifying components without confirmed causal evidence could worsen outage."],
                validation_steps=[
                    "Collect missing telemetry items listed in RCA uncertainty report.",
                    "Re-run InvestigationAgent once missing data sources are attached.",
                ],
                rollback_considerations=["No system change proposed; zero rollback required."],
                evidence_ids=ev_ids,
            )

        lead_hyp = incident.hypotheses[0] if incident.hypotheses else None
        if _is_credential(lead_hyp) and lead_hyp.status != "VERIFIED":
            comp = rca.root_cause_component
            return RemediationRecommendation(
                fix_type="config_change",
                title=f"Verify the credential mismatch on {comp}, then refresh its secret (NOT APPLIED)",
                target_repository_or_system=comp,
                target_file_or_resource="kubernetes secret (consumer credential)",
                minimal_change_description=(
                    "Step 1 (read-only): " + (lead_hyp.unverified_assumptions[0] if lead_hyp.unverified_assumptions else "confirm the mismatch") + ". "
                    "Step 2 (only if confirmed, after human approval): update the secret through the approved secret-management workflow and restart the consumer."
                ),
                proposed_diff=(
                    "# PROPOSED NON-APPLIED ACTION (verify first, review only)\n"
                    "# 1. Compare the consumer's secret version/age against the credential rotation time (do not read or paste secret values).\n"
                    "# 2. If it predates the rotation: refresh the secret via the secret manager, then restart the consumer.\n"
                    "# No credential value appears in this proposal."
                ),
                impacted_components=rca.blast_radius_components or [rca.first_affected_component],
                risks=["Refreshing a secret before confirming the mismatch could mask the real fault or lock the account."],
                validation_steps=[
                    "Confirm secret age/version against the rotation timestamp (read-only).",
                    f"After any approved change, confirm authentication errors stop on '{comp}' and the dependent table refreshes.",
                ],
                rollback_considerations=["Restore the previous secret version from the secret manager's history."],
                evidence_ids=ev_ids,
            )

        # Look for retrieved git_diff, config, or cloud_status evidence to craft a grounded minimal proposal
        git_evs = [e for e in evidence if e.source_type == "git_diff"]
        cfg_evs = [e for e in evidence if e.source_type == "config"]
        cloud_evs = [e for e in evidence if e.source_type == "cloud_status"]

        changes_raw = bundle.get("changes") or bundle.get("git_diffs") or []
        configs_raw = bundle.get("configs") or []

        if playbook.default_fix_type == "code_change" and git_evs:
            target_repo = str(changes_raw[0].get("repo", rca.root_cause_component)) if changes_raw else rca.root_cause_component
            target_file = str(changes_raw[0].get("file", git_evs[0].source_ref)) if changes_raw else git_evs[0].source_ref
            commit_id = str(changes_raw[0].get("commit_id", "recent_commit"))[:8] if changes_raw else "recent_commit"
            proposed_diff = (
                f"# PROPOSED NON-APPLIED REMEDIATION PATCH (Review Only)\n"
                f"--- a/{target_file} (commit {commit_id})\n"
                f"+++ b/{target_file} (proposed revert / compatibility fix)\n"
                f"@@ -1,4 +1,4 @@\n"
                f"- # Regressing change identified in {git_evs[0].evidence_id}\n"
                f"+ # Proposed: restore backward-compatible contract / safe handling and add pre-deploy validation test"
            )
            desc = (
                f"Open a PR in {target_repo} targeting {target_file} to revert or make backward-compatible commit {commit_id} "
                f"identified in {git_evs[0].evidence_id}, then re-run failed downstream DAGs."
            )
            fix_type = "code_change"
        elif cfg_evs or (configs_raw and playbook.default_fix_type in {"config_change", "infrastructure"}):
            target_repo = rca.root_cause_component
            target_file = str(configs_raw[0].get("file", cfg_evs[0].source_ref)) if configs_raw else cfg_evs[0].source_ref
            key_name = str(configs_raw[0].get("key", "runtime_config")) if configs_raw else "runtime_config"
            old_v = str(configs_raw[0].get("old_value", "safe_baseline")) if configs_raw else "safe_baseline"
            new_v = str(configs_raw[0].get("new_value", "regressed_value")) if configs_raw else "regressed_value"
            proposed_diff = (
                f"# PROPOSED NON-APPLIED CONFIG PATCH (Review Only)\n"
                f"--- a/{target_file}\n"
                f"+++ b/{target_file}\n"
                f"@@ config: {key_name} @@\n"
                f"- {key_name}: {new_v}\n"
                f"+ {key_name}: {old_v}"
            )
            desc = f"Restore '{key_name}' in {target_file} from '{new_v}' back to last known-good value '{old_v}' (cited in {cfg_evs[0].evidence_id})."
            fix_type = playbook.default_fix_type
        elif cloud_evs or playbook.default_fix_type == "permission":
            target_repo = f"IAM / Cloud Governance ({rca.root_cause_component})"
            target_file = cloud_evs[0].source_ref if cloud_evs else "iam_policy_binding"
            is_external_provider_outage = (
                playbook.class_id in {"gcp_service_degradation", "api_rate_limits_dependencies"}
                and not git_evs
                and not cfg_evs
                and any("outage" in e.content.lower() or "regional" in e.content.lower() or "maintenance" in e.content.lower() for e in cloud_evs)
            )
            if is_external_provider_outage:
                fix_type = "wait"
                proposed_diff = (
                    f"# PROPOSED NON-APPLIED ACTION: WAIT & MONITOR (Review Only)\n"
                    f"# External System: {target_repo} ({target_file})\n"
                    f"+ Hold local deployments and wait for upstream provider regional recovery; verify retry queue drains."
                )
                desc = f"Wait for upstream provider recovery on {rca.root_cause_component} ({cloud_evs[0].evidence_id}) instead of introducing risky local changes."
            else:
                proposed_diff = (
                    f"# PROPOSED NON-APPLIED INFRA/IAM CHANGE (Review Only)\n"
                    f"# Resource: {target_file}\n"
                    f"+ Re-attach minimal read/query permission or increase service quota ceiling with Terraform PR."
                )
                desc = f"Restore least-privilege service permission or quota capacity on {rca.root_cause_component} referenced by {cloud_evs[0].evidence_id if cloud_evs else ev_ids[0]}."
                fix_type = playbook.default_fix_type
        elif playbook.default_fix_type == "data_correction":
            target_repo = rca.root_cause_component
            target_file = evidence[0].source_ref if evidence else "warehouse_partition"
            fix_type = "data_correction"
            proposed_diff = (
                f"# PROPOSED NON-APPLIED DATA CORRECTION PLAN (Review Only)\n"
                f"# Target Table/Source: {target_repo} ({target_file})\n"
                f"+ Quarantine malformed partition, backfill validated source snapshot, and verify downstream row counts."
            )
            desc = f"Apply targeted data correction / partition backfill on '{rca.root_cause_component}' referenced by {ev_ids[0] if ev_ids else 'retrieved evidence'}."
        else:
            target_repo = rca.root_cause_component
            target_file = evidence[0].source_ref if evidence else "upstream_source"
            proposed_diff = (
                f"# PROPOSED NON-APPLIED REMEDIATION ACTION (Review Only)\n"
                f"# Target: {target_repo} ({target_file})\n"
                f"+ Quarantine bad partition / apply defensive validation and backfill downstream consumers."
            )
            desc = f"Quarantine anomalous input / apply defensive guard on '{rca.root_cause_component}' before re-running downstream pipelines."
            fix_type = playbook.default_fix_type

        return RemediationRecommendation(
            fix_type=fix_type,  # type: ignore[arg-type]
            title=f"Proposed {fix_type.replace('_', ' ')} for {rca.root_cause_component} (NOT APPLIED)",
            target_repository_or_system=target_repo,
            target_file_or_resource=target_file,
            minimal_change_description=desc,
            proposed_diff=proposed_diff,
            impacted_components=rca.blast_radius_components or [rca.first_affected_component],
            risks=[
                "Applying change without staging test could impact concurrent pipelines sharing this resource.",
                "Downstream backfills may temporarily increase warehouse/API compute load.",
            ],
            validation_steps=[
                f"Validate proposed change in staging against failing payload cited in {ev_ids[0] if ev_ids else 'evidence ledger'}.",
                f"Confirm error rate drops to 0 and freshness SLA recovers on '{rca.blast_radius_components[-1] if rca.blast_radius_components else rca.first_affected_component}'.",
                "Run data-quality & row-count reconciliation before closing incident.",
            ],
            rollback_considerations=[
                f"Revert single commit/config PR on {target_file} to immediately restore prior state.",
                "Pause downstream scheduled DAG triggers if anomaly persists during validation.",
            ],
            evidence_ids=ev_ids,
        )
