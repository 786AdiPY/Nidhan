from __future__ import annotations

import uuid
from typing import Any, Optional

from backend.models import (
    HookExecutionLog,
    HookRule,
    IncidentRecord,
    PlatformConfig,
    utc_now_iso,
)
from backend.persistence import ArtifactPersistence


DEFAULT_HOOK_RULES: list[HookRule] = [
    HookRule(
        rule_id="hook-ro-least-privilege",
        name="Read-Only Tool Least Privilege",
        hook_type="tool_permission",
        enabled=True,
        priority=10,
        description="Enforce strict read-only tool allowlist and block mutation parameters before tool execution.",
        conditions={"require_read_only": True},
        effect="ALLOW_READ_ONLY",
        params={"allowed_mode": "READ_ONLY"},
    ),
    HookRule(
        rule_id="hook-k8s-cloud-enrichment",
        name="Kubernetes & Multi-Cloud Auto-Enrichment",
        hook_type="investigation_policy",
        enabled=True,
        priority=20,
        description="Automatically schedule K8s telemetry, config inspection, and multi-cloud status tools when cluster or cloud telemetry is detected.",
        conditions={
            "stage": "PRE_INVESTIGATION",
            "when_bundle_has_any": ["kubernetes", "k8s", "cloud_events", "cloud_resources", "aws", "azure", "gcp"],
        },
        effect="FORCE_TOOLS",
        params={"tools": ["inspect_k8s_telemetry", "analyze_k8s_config", "check_cloud_status"]},
    ),
    HookRule(
        rule_id="hook-post-rca-memory-report",
        name="Post-RCA Postmortem Report Artifact",
        hook_type="investigation_policy",
        enabled=True,
        priority=30,
        description="Persist an automated postmortem Incident Report draft after each RCA finishes.",
        conditions={"stage": "POST_RCA"},
        effect="AUTO_RUN_ACTION",
        params={"actions": ["generate_incident_report"]},
    ),
    HookRule(
        rule_id="hook-sev1-confidence-gate",
        name="High-Severity Confidence Gate (Opt-In)",
        hook_type="approval_gate",
        enabled=False,
        priority=40,
        description="When enabled, blocks human APPROVE on SEV1 incidents if RCA confidence is below 70%.",
        conditions={"severities": ["SEV1"], "decisions": ["APPROVE"]},
        effect="REQUIRE_CONFIDENCE",
        params={"min_confidence": 0.70},
    ),
]


class HookEngine:
    """
    Aurora-inspired extensibility hooks engine for Nidhan.

    Evaluates deterministic, auditable policies across three hook scopes:
    1. `tool_permission`: Pre-execution checks for tool allowlists / blocks.
    2. `investigation_policy`: Lifecycle hooks at PRE_INVESTIGATION, POST_VERIFICATION, POST_RCA.
    3. `approval_gate`: Guarded policy gates evaluated before committing human APPROVE decisions.
    """

    def __init__(self, persistence: ArtifactPersistence) -> None:
        self.persistence = persistence
        self._ensure_default_rules()

    def _ensure_default_rules(self) -> None:
        existing = self.persistence.list_hook_rules()
        if not existing:
            for rule in DEFAULT_HOOK_RULES:
                self.persistence.save_hook_rule(rule)

    def list_rules(self) -> list[HookRule]:
        return self.persistence.list_hook_rules()

    def upsert_rule(self, rule: HookRule) -> HookRule:
        self.persistence.save_hook_rule(rule)
        return rule

    def delete_rule(self, rule_id: str) -> bool:
        return self.persistence.delete_hook_rule(rule_id)

    def list_executions(self, incident_id: Optional[str] = None, limit: int = 200) -> list[HookExecutionLog]:
        return self.persistence.list_hook_executions(incident_id=incident_id, limit=limit)

    def _record_execution(
        self,
        *,
        rule: HookRule,
        stage: str,
        incident_id: str,
        outcome: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        entry = HookExecutionLog(
            execution_id=f"HOOK-{uuid.uuid4().hex[:10].upper()}",
            timestamp=utc_now_iso(),
            rule_id=rule.rule_id,
            rule_name=rule.name,
            hook_type=rule.hook_type,
            stage=stage,
            incident_id=incident_id,
            outcome=outcome,  # type: ignore[arg-type]
            details=details or {},
        )
        self.persistence.append_hook_execution(entry)

    # ------------------------------------------------------------------
    # 1. Tool Permissions Hook
    # ------------------------------------------------------------------

    def evaluate_tool_permission(
        self,
        *,
        tool_name: str,
        agent: str,
        incident_id: str,
        arguments: dict[str, Any] | None = None,
    ) -> tuple[bool, str, list[str]]:
        args = arguments or {}
        matched_rules: list[str] = []
        rules = [r for r in self.list_rules() if r.enabled and r.hook_type == "tool_permission"]

        for rule in rules:
            cond = rule.conditions or {}
            tools_filter = [str(t) for t in cond.get("tools", [])]
            if tools_filter and tool_name not in tools_filter:
                continue
            prefixes = [str(p) for p in cond.get("tool_prefixes", [])]
            if prefixes and not any(tool_name.startswith(p) for p in prefixes):
                continue
            agents_filter = [str(a) for a in cond.get("agents", [])]
            if agents_filter and agent not in agents_filter:
                continue
            deny_arg_keys = [str(k) for k in cond.get("deny_arg_keys", [])]
            if deny_arg_keys and not any(k in args for k in deny_arg_keys):
                continue

            matched_rules.append(rule.rule_id)

            if rule.effect == "DENY_TOOL":
                reason = str(
                    rule.params.get("reason")
                    or f"Tool '{tool_name}' denied for agent '{agent}' by hook policy '{rule.name}' ({rule.rule_id})."
                )
                self._record_execution(
                    rule=rule,
                    stage="PRE_TOOL",
                    incident_id=incident_id,
                    outcome="DENIED",
                    details={"tool_name": tool_name, "agent": agent, "reason": reason},
                )
                return False, reason, matched_rules

            if rule.effect == "AUDIT_LOG":
                self._record_execution(
                    rule=rule,
                    stage="PRE_TOOL",
                    incident_id=incident_id,
                    outcome="TRIGGERED",
                    details={"tool_name": tool_name, "agent": agent},
                )
            elif rule.effect == "ALLOW_READ_ONLY":
                self._record_execution(
                    rule=rule,
                    stage="PRE_TOOL",
                    incident_id=incident_id,
                    outcome="ALLOWED",
                    details={"tool_name": tool_name, "agent": agent},
                )

        return True, "Tool execution permitted by policy.", matched_rules

    # ------------------------------------------------------------------
    # 2. Investigation Policy Hook
    # ------------------------------------------------------------------

    @staticmethod
    def _bundle_tokens(bundle: dict[str, Any]) -> str:
        parts: list[str] = []
        for k in bundle.keys():
            parts.append(str(k).lower())
        meta = bundle.get("metadata") or {}
        if isinstance(meta, dict):
            for k, v in meta.items():
                parts.append(str(k).lower())
                parts.append(str(v).lower())
        for alert in bundle.get("alerts") or []:
            if isinstance(alert, dict):
                parts.append(str(alert.get("source", "")).lower())
                parts.append(str(alert.get("component", "")).lower())
        return " ".join(parts)

    def evaluate_investigation_policy(
        self,
        *,
        stage: str,
        incident: IncidentRecord,
        bundle: dict[str, Any],
        planned_tools: list[str] | None = None,
        config: PlatformConfig | None = None,
    ) -> dict[str, Any]:
        forced_tools: list[str] = []
        min_loops: Optional[int] = None
        confidence_threshold: Optional[float] = None
        auto_actions: list[str] = []
        matched_rules: list[str] = []

        bundle_sig = self._bundle_tokens(bundle)
        rules = [r for r in self.list_rules() if r.enabled and r.hook_type == "investigation_policy"]

        for rule in rules:
            cond = rule.conditions or {}
            req_stage = cond.get("stage")
            if req_stage and str(req_stage) != stage:
                continue

            sevs = [str(s).upper() for s in cond.get("severities", [])]
            if sevs and incident.severity.value.upper() not in sevs:
                continue

            fcs = [str(f) for f in cond.get("failure_classes", [])]
            if fcs and incident.failure_class_id not in fcs:
                continue

            any_tokens = [str(t).lower() for t in cond.get("when_bundle_has_any", [])]
            if any_tokens and not any(tok in bundle_sig for tok in any_tokens):
                continue

            matched_rules.append(rule.rule_id)
            details: dict[str, Any] = {"stage": stage, "effect": rule.effect}

            if rule.effect == "FORCE_TOOLS":
                for t in rule.params.get("tools", []):
                    ts = str(t)
                    if ts not in forced_tools:
                        forced_tools.append(ts)
                details["forced_tools"] = list(forced_tools)
            elif rule.effect == "MIN_LOOPS":
                val = int(rule.params.get("min_loops", 2))
                min_loops = max(min_loops or 0, val)
                details["min_loops"] = min_loops
            elif rule.effect == "CONFIDENCE_THRESHOLD":
                thresh = float(rule.params.get("threshold", config.confidence_escalation_threshold if config else 0.72))
                confidence_threshold = max(confidence_threshold or 0.0, thresh)
                details["confidence_threshold"] = confidence_threshold
            elif rule.effect == "AUTO_RUN_ACTION":
                for act in rule.params.get("actions", []):
                    acts = str(act)
                    if acts not in auto_actions:
                        auto_actions.append(acts)
                details["auto_actions"] = list(auto_actions)

            self._record_execution(
                rule=rule,
                stage=stage,
                incident_id=incident.incident_id,
                outcome="ENFORCED" if rule.effect != "AUDIT_LOG" else "TRIGGERED",
                details=details,
            )

        return {
            "forced_tools": forced_tools,
            "min_loops": min_loops,
            "confidence_threshold": confidence_threshold,
            "auto_actions": auto_actions,
            "matched_rules": matched_rules,
        }

    # ------------------------------------------------------------------
    # 3. Approval Gate Hook
    # ------------------------------------------------------------------

    def evaluate_approval_gate(
        self,
        *,
        incident: IncidentRecord,
        decision: str,
        reviewer: str,
        notes: str = "",
    ) -> tuple[bool, str, list[str]]:
        matched_rules: list[str] = []
        rules = [r for r in self.list_rules() if r.enabled and r.hook_type == "approval_gate"]
        root_comp = incident.rca.root_cause_component if incident.rca else incident.first_affected_component

        for rule in rules:
            cond = rule.conditions or {}
            target_decisions = [str(d).upper() for d in cond.get("decisions", ["APPROVE"])]
            if decision.upper() not in target_decisions:
                continue

            sevs = [str(s).upper() for s in cond.get("severities", [])]
            if sevs and incident.severity.value.upper() not in sevs:
                continue

            fcs = [str(f) for f in cond.get("failure_classes", [])]
            if fcs and incident.failure_class_id not in fcs:
                continue

            comps = [str(c) for c in cond.get("components", [])]
            if comps and incident.first_affected_component not in comps and root_comp not in comps:
                continue

            matched_rules.append(rule.rule_id)

            if rule.effect == "BLOCK_APPROVE":
                reason = str(
                    rule.params.get("reason")
                    or f"Human gate '{decision}' blocked by policy '{rule.name}' ({rule.rule_id})."
                )
                self._record_execution(
                    rule=rule,
                    stage="APPROVAL_GATE",
                    incident_id=incident.incident_id,
                    outcome="DENIED",
                    details={"decision": decision, "reviewer": reviewer, "reason": reason},
                )
                return False, reason, matched_rules

            if rule.effect == "REQUIRE_CONFIDENCE":
                min_conf = float(rule.params.get("min_confidence", 0.75))
                actual_conf = float(incident.rca.confidence) if incident.rca else 0.0
                if actual_conf < min_conf:
                    reason = (
                        f"Approval gate '{rule.name}' requires RCA confidence >= {min_conf:.0%}, "
                        f"but current diagnosis confidence is {actual_conf:.0%}."
                    )
                    self._record_execution(
                        rule=rule,
                        stage="APPROVAL_GATE",
                        incident_id=incident.incident_id,
                        outcome="DENIED",
                        details={"decision": decision, "reviewer": reviewer, "actual_confidence": actual_conf, "min_confidence": min_conf},
                    )
                    return False, reason, matched_rules
                self._record_execution(
                    rule=rule,
                    stage="APPROVAL_GATE",
                    incident_id=incident.incident_id,
                    outcome="ALLOWED",
                    details={"decision": decision, "reviewer": reviewer, "actual_confidence": actual_conf, "min_confidence": min_conf},
                )

            elif rule.effect == "REQUIRE_NOTE":
                min_len = int(rule.params.get("min_length", 12))
                must_contain = str(rule.params.get("must_contain", "")).strip()
                trimmed = (notes or "").strip()
                if len(trimmed) < min_len or (must_contain and must_contain.lower() not in trimmed.lower()):
                    reason = (
                        f"Approval gate '{rule.name}' requires justification notes (min {min_len} chars"
                        + (f", containing '{must_contain}'" if must_contain else "")
                        + ")."
                    )
                    self._record_execution(
                        rule=rule,
                        stage="APPROVAL_GATE",
                        incident_id=incident.incident_id,
                        outcome="DENIED",
                        details={"decision": decision, "reviewer": reviewer, "notes_length": len(trimmed)},
                    )
                    return False, reason, matched_rules
                self._record_execution(
                    rule=rule,
                    stage="APPROVAL_GATE",
                    incident_id=incident.incident_id,
                    outcome="ALLOWED",
                    details={"decision": decision, "reviewer": reviewer, "notes_length": len(trimmed)},
                )

            elif rule.effect == "AUDIT_LOG":
                self._record_execution(
                    rule=rule,
                    stage="APPROVAL_GATE",
                    incident_id=incident.incident_id,
                    outcome="TRIGGERED",
                    details={"decision": decision, "reviewer": reviewer},
                )

        return True, "All active approval gate policies satisfied.", matched_rules
