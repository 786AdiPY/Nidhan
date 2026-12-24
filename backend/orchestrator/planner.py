from __future__ import annotations

from typing import Any

from backend.guardrails import ReadOnlyViolationError, verify_read_only_operation
from backend.models import EvidenceItem, Hypothesis, PlannerAction, PlatformConfig, PlaybookDefinition

ALLOWED_PLANNER_TOOLS = {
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


class InvestigationPlanner:
    """
    Dynamic planner producing schema-validated, read-only next-action requests
    conditioned on current evidence, unresolved hypotheses, contradictions,
    missing telemetry pillars, dependency context, and remaining budgets.
    """

    @staticmethod
    def validate_action(action: PlannerAction, config: PlatformConfig) -> PlannerAction:
        """Strictly validate action tool name & read-only boundary before execution."""
        if action.action in {"stop_sufficient", "stop_insufficient_evidence"}:
            return action
        if config.enforce_read_only_tools:
            verify_read_only_operation(action.tool_name, "READ_ONLY")
        if action.tool_name not in ALLOWED_PLANNER_TOOLS:
            raise ReadOnlyViolationError(
                f"Planner requested non-allowlisted tool '{action.tool_name}'."
            )
        return action

    def plan_next_actions(
        self,
        *,
        incident_summary: str,
        playbook: PlaybookDefinition,
        first_affected_component: str,
        evidence: list[EvidenceItem],
        hypotheses: list[Hypothesis],
        contradictions_count: int,
        missing_evidence: list[str],
        related_components: list[str],
        tools_run: set[str],
        current_loop: int,
        remaining_tool_budget: int,
        has_kubernetes: bool = False,
        has_persistence: bool = False,
        llm_suggested_tools: list[str] | None = None,
        config: PlatformConfig | None = None,
    ) -> list[PlannerAction]:
        cfg = config or PlatformConfig()
        if remaining_tool_budget <= 0:
            return [
                PlannerAction(
                    action="stop_insufficient_evidence",
                    tool_name="query_logs",
                    reason="Tool budget exhausted before additional evidence could be gathered.",
                )
            ]

        actions: list[PlannerAction] = []
        target_comps = [c for c in [first_affected_component, *related_components] if c and c != "unknown"]
        primary_comp = target_comps[0] if target_comps else ""

        if current_loop == 1:
            ordered_tools: list[str] = []
            for t in (llm_suggested_tools or []):
                if t in ALLOWED_PLANNER_TOOLS and t not in ordered_tools:
                    ordered_tools.append(t)
            for t in playbook.preferred_tools:
                if t in ALLOWED_PLANNER_TOOLS and t not in ordered_tools:
                    ordered_tools.append(t)
            if has_kubernetes:
                for kt in ("inspect_k8s_telemetry", "analyze_k8s_config"):
                    if kt not in ordered_tools:
                        ordered_tools.append(kt)
            for extra in ("search_prior_incidents", "search_evidence"):
                if extra not in ordered_tools:
                    ordered_tools.append(extra)
            if has_persistence and "search_investigation_memory" not in ordered_tools:
                ordered_tools.append("search_investigation_memory")

            for tool in ordered_tools[:remaining_tool_budget]:
                act = PlannerAction(
                    action="search_evidence" if tool == "search_evidence" else "run_tool",
                    tool_name=tool,
                    query=incident_summary[:180],
                    filters={"component": primary_comp} if primary_comp else {},
                    reason=f"Loop 1 playbook & signal-driven retrieval for {playbook.name}.",
                    expected_evidence=[tool],
                )
                actions.append(self.validate_action(act, cfg))
            return actions

        # Loop 2+: Adapt strategy specifically to unresolved hypotheses, contradictions, and missing pillars
        missing_text = " ".join(missing_evidence).lower()
        unresolved_comps = [
            h.suspected_component
            for h in hypotheses
            if h.status in {"OPEN", "CHALLENGED", "INCONCLUSIVE"} and h.suspected_component
        ]
        focus_comp = unresolved_comps[0] if unresolved_comps else primary_comp

        candidate_steps: list[tuple[str, str, list[str]]] = []
        if "git" in missing_text or "config" in missing_text or "causal" in missing_text or contradictions_count > 0:
            candidate_steps.extend(
                [
                    ("read_git_diff", "Inspect code commits/PRs to resolve causal trigger gap or contradiction.", ["code_change"]),
                    ("fetch_config_history", "Inspect configuration/connection history around failure onset.", ["configuration_change"]),
                    ("check_cloud_status", "Inspect cloud service health, quota, and IAM audit events.", ["cloud_status"]),
                    ("inspect_source_data", "Inspect source data samples for data-quality or schema drift.", ["source_data"]),
                ]
            )
        if "logs" in missing_text or contradictions_count > 0:
            candidate_steps.append(("query_logs", "Re-query logs for error traces across upstream dependencies.", ["logs"]))
        if "metrics" in missing_text:
            candidate_steps.append(("fetch_metrics", "Retrieve metric anomalies and baselines around incident window.", ["metrics"]))
        if "lineage" in missing_text:
            candidate_steps.append(("trace_lineage", "Trace upstream/downstream dependency lineage.", ["lineage"]))

        # Add remaining unrun allowlisted tools so new signals in unfamiliar layouts are discovered
        for fallback_tool in [
            "inspect_pipeline_metadata",
            "inspect_tickets",
            "read_git_diff",
            "fetch_config_history",
            "check_cloud_status",
            "inspect_source_data",
            "query_logs",
            "fetch_metrics",
            "trace_lineage",
            "search_prior_incidents",
        ]:
            if fallback_tool not in tools_run and all(c[0] != fallback_tool for c in candidate_steps):
                candidate_steps.append((fallback_tool, f"Secondary sweep for missing telemetry via {fallback_tool}.", [fallback_tool]))

        if has_kubernetes:
            for kt in ("inspect_k8s_telemetry", "analyze_k8s_config"):
                if kt not in tools_run:
                    candidate_steps.insert(0, (kt, f"Inspect Kubernetes manifests/events via {kt}.", ["kubernetes"]))

        if has_persistence and "search_investigation_memory" not in tools_run:
            candidate_steps.append(("search_investigation_memory", "Search prior verified incident memory.", ["prior_incident"]))

        # Always include a targeted EvidenceDiscovery search for unresolved component + missing terms
        discovery_query = " ".join(
            [focus_comp, *(missing_evidence[:2]), "error failed changed rotation limit schema"]
        ).strip()
        candidate_steps.insert(
            0,
            ("search_evidence", f"Targeted discovery query for unresolved focus '{focus_comp or 'incident'}'.", ["ranked_evidence"]),
        )

        seen: set[str] = set()
        for tool, reason, expected in candidate_steps:
            if tool in seen:
                continue
            if tool != "search_evidence" and tool in tools_run:
                continue
            seen.add(tool)
            act = PlannerAction(
                action="search_evidence" if tool == "search_evidence" else "run_tool",
                tool_name=tool,
                query=discovery_query[:220],
                filters={"component": focus_comp} if focus_comp else {},
                reason=reason,
                expected_evidence=expected,
            )
            actions.append(self.validate_action(act, cfg))
            if len(actions) >= remaining_tool_budget:
                break

        if not actions:
            actions.append(
                PlannerAction(
                    action="stop_insufficient_evidence",
                    tool_name="query_logs",
                    reason="No remaining unexecuted read-only investigation tools available.",
                )
            )
        return actions
