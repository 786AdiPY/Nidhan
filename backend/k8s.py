from __future__ import annotations

from typing import Any

from backend.models import K8sFinding, K8sTelemetryAnalysis, utc_now_iso


def analyze_kubernetes_cluster(bundle: dict[str, Any]) -> K8sTelemetryAnalysis:
    """
    Read-only analyzer for Kubernetes cluster telemetry & configuration manifests,
    modeled after Aurora's kubectl_discovery and kubernetes_enrichment pipeline.

    Inspects pods, deployments, HPA autoscalers, nodes, configmaps, ingresses,
    and warning events inside the incident bundle and synthesizes cluster-level
    causal findings and dependency edges (with zero mutating cluster calls).
    """
    k8s = bundle.get("kubernetes") or bundle.get("k8s") or {}
    if not isinstance(k8s, dict):
        k8s = {}

    cluster_name = str(k8s.get("cluster") or k8s.get("cluster_name") or "prod-k8s-cluster")
    cloud_provider = str(k8s.get("provider") or "kubernetes")

    pods = k8s.get("pods") or []
    deployments = k8s.get("deployments") or []
    hpas = k8s.get("hpa") or k8s.get("hpas") or []
    nodes = k8s.get("nodes") or []
    configmaps = k8s.get("configmaps") or []
    ingresses = k8s.get("ingresses") or []
    events = k8s.get("events") or []

    findings: list[K8sFinding] = []
    edges: list[dict[str, str]] = []
    namespaces: set[str] = set()
    f_counter = 0

    def next_fid() -> str:
        nonlocal f_counter
        f_counter += 1
        return f"K8S-{f_counter:03d}"

    def add_edge(u: str, v: str, rel: str) -> None:
        if u and v and u != v:
            edge = {"upstream": u, "downstream": v, "relationship": rel}
            if edge not in edges:
                edges.append(edge)

    # A finding with no source time keeps timestamp="" (unknown). Never substitute "now":
    # the Challenger would read a config change as happening after the failure it caused.

    # 1. ConfigMaps & manifest settings
    for cm in configmaps:
        if not isinstance(cm, dict):
            continue
        ns = str(cm.get("namespace") or "default")
        namespaces.add(ns)
        name = str(cm.get("name") or "configmap")
        drift = cm.get("drift_detected") or cm.get("changed_keys") or cm.get("error")
        deployment = str(cm.get("deployment") or cm.get("mounted_by") or "")
        if deployment:
            add_edge(name, deployment, "configures")
        if drift:
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="ConfigMap",
                    namespace=ns,
                    resource_name=name,
                    severity="HIGH",
                    issue_type="ConfigDrift",
                    summary=f"ConfigMap '{ns}/{name}' drift/misconfiguration detected: {drift}",
                    config_snippet=str(cm.get("data_diff") or cm.get("changed_keys") or ""),
                    timestamp=str(cm.get("updated_at") or ""),
                )
            )

    # 2. Deployments & probes / rollout / resource limits
    for dep in deployments:
        if not isinstance(dep, dict):
            continue
        ns = str(dep.get("namespace") or "default")
        namespaces.add(ns)
        name = str(dep.get("name") or "deployment")
        desired = int(dep.get("desired_replicas") or dep.get("replicas") or 1)
        ready = int(dep.get("ready_replicas") if dep.get("ready_replicas") is not None else desired)
        mem_limit = dep.get("memory_limit") or ""
        old_mem = dep.get("previous_memory_limit") or ""
        probe_err = dep.get("probe_failure") or dep.get("readiness_error")
        svc = str(dep.get("service") or "")
        if svc:
            add_edge(name, svc, "backs_service")

        if ready < desired:
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="Deployment",
                    namespace=ns,
                    resource_name=name,
                    severity="CRITICAL" if ready == 0 else "HIGH",
                    issue_type="UnavailableReplicas",
                    summary=f"Deployment '{ns}/{name}' degraded: ready_replicas={ready}/{desired}"
                    + (f" (memory_limit={mem_limit})" if mem_limit else ""),
                    config_snippet=f"image={dep.get('image', 'n/a')} old_mem={old_mem} new_mem={mem_limit}",
                    timestamp=str(dep.get("updated_at") or ""),
                )
            )
        elif old_mem and mem_limit and str(old_mem) != str(mem_limit):
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="Deployment",
                    namespace=ns,
                    resource_name=name,
                    severity="HIGH",
                    issue_type="ConfigDrift",
                    summary=f"Deployment '{ns}/{name}' memory_limit changed from {old_mem} to {mem_limit}",
                    config_snippet=f"memory_limit: {old_mem} -> {mem_limit}",
                    timestamp=str(dep.get("updated_at") or ""),
                )
            )
        if probe_err:
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="Deployment",
                    namespace=ns,
                    resource_name=name,
                    severity="HIGH",
                    issue_type="ProbeFailure",
                    summary=f"Probe failure on '{ns}/{name}': {probe_err}",
                    timestamp=str(dep.get("updated_at") or ""),
                )
            )

    # 3. Pods & container statuses (OOMKilled, CrashLoopBackOff, ImagePullBackOff)
    for pod in pods:
        if not isinstance(pod, dict):
            continue
        ns = str(pod.get("namespace") or "default")
        namespaces.add(ns)
        name = str(pod.get("name") or "pod")
        owner = str(pod.get("deployment") or pod.get("owner") or "")
        node_name = str(pod.get("node") or "")
        if owner:
            add_edge(owner, name, "manages_pod")
        if node_name:
            add_edge(node_name, name, "hosts_pod")

        status = str(pod.get("status") or pod.get("reason") or "Running")
        reason_raw = str(pod.get("reason") or "")
        term_raw = str(pod.get("last_termination_reason") or "")
        combined_state = f"{status} {reason_raw} {term_raw}".lower()
        restarts = int(pod.get("restarts") or pod.get("restart_count") or 0)
        usage_mb = pod.get("memory_usage_mb")
        limit_mb = pod.get("memory_limit_mb")

        bad_states = {"oomkilled", "crashloopbackoff", "imagepullbackoff", "errimagepull", "createcontainerconfigerror", "evicted", "pending"}
        if status.lower() in bad_states or reason_raw.lower() in bad_states or restarts >= 3:
            issue = (
                "OOMKilled"
                if "oom" in combined_state
                else (
                    "CrashLoopBackOff"
                    if "crashloop" in combined_state
                    else ("ImagePullBackOff" if "image" in combined_state else status)
                )
            )
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="Pod",
                    namespace=ns,
                    resource_name=name,
                    severity="CRITICAL" if "oom" in combined_state or "crash" in combined_state else "HIGH",
                    issue_type=issue,
                    summary=(
                        f"Pod '{ns}/{name}' status={status}"
                        + (f" ({reason_raw})" if reason_raw and reason_raw != status else "")
                        + f", restarts={restarts}"
                        + (f" (mem {usage_mb}Mi/{limit_mb}Mi)" if usage_mb and limit_mb else "")
                    ),
                    config_snippet=term_raw or reason_raw or status,
                    timestamp=str(pod.get("timestamp") or ""),
                )
            )

    # 4. HPA autoscaler saturation
    for hpa in hpas:
        if not isinstance(hpa, dict):
            continue
        ns = str(hpa.get("namespace") or "default")
        namespaces.add(ns)
        name = str(hpa.get("name") or "hpa")
        target = str(hpa.get("target_deployment") or hpa.get("scale_target") or "")
        if target:
            add_edge(name, target, "autoscales")
        cur_rep = int(hpa.get("current_replicas") or 0)
        max_rep = int(hpa.get("max_replicas") or 0)
        cpu_pct = float(hpa.get("current_cpu_utilization") or hpa.get("cpu_utilization") or 0)
        if max_rep > 0 and cur_rep >= max_rep and (cpu_pct == 0 or cpu_pct >= 80):
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="HPA",
                    namespace=ns,
                    resource_name=name,
                    severity="HIGH",
                    issue_type="HpaSaturated",
                    summary=(
                        f"HPA '{ns}/{name}' pinned at max_replicas={cur_rep}/{max_rep}"
                        + (f" (CPU={cpu_pct:.0f}%)" if cpu_pct > 0 else " (at scaling ceiling)")
                    ),
                    timestamp=str(hpa.get("timestamp") or ""),
                )
            )

    # 5. Nodes condition checks (supports K8s list format, dict condition map, or flat flags)
    for node in nodes:
        if not isinstance(node, dict):
            continue
        name = str(node.get("name") or "node")
        raw_conds = node.get("conditions") or []
        norm_conds: list[dict[str, str]] = []
        if isinstance(raw_conds, list):
            for c in raw_conds:
                if isinstance(c, dict):
                    norm_conds.append(
                        {
                            "type": str(c.get("type") or ""),
                            "status": str(c.get("status") or ""),
                            "message": str(c.get("message") or ""),
                        }
                    )
        elif isinstance(raw_conds, dict):
            if "type" in raw_conds:
                norm_conds.append(
                    {
                        "type": str(raw_conds.get("type") or ""),
                        "status": str(raw_conds.get("status") or ""),
                        "message": str(raw_conds.get("message") or ""),
                    }
                )
            else:
                for ck, cv in raw_conds.items():
                    norm_conds.append({"type": str(ck), "status": str(cv), "message": ""})
        if node.get("memory_pressure") and not any(c["type"] == "MemoryPressure" for c in norm_conds):
            norm_conds.append({"type": "MemoryPressure", "status": "True", "message": ""})
        if node.get("disk_pressure") and not any(c["type"] == "DiskPressure" for c in norm_conds):
            norm_conds.append({"type": "DiskPressure", "status": "True", "message": ""})

        for cond in norm_conds:
            ctype = cond["type"]
            cstatus = cond["status"]
            if ctype in {"MemoryPressure", "DiskPressure", "PIDPressure"} and cstatus.lower() == "true":
                findings.append(
                    K8sFinding(
                        finding_id=next_fid(),
                        kind="Node",
                        namespace="cluster",
                        resource_name=name,
                        severity="CRITICAL",
                        issue_type="NodePressure",
                        summary=f"Kubernetes node '{name}' reporting {ctype}=True: {cond['message']}".strip(),
                    )
                )
            elif ctype == "Ready" and cstatus.lower() == "false":
                findings.append(
                    K8sFinding(
                        finding_id=next_fid(),
                        kind="Node",
                        namespace="cluster",
                        resource_name=name,
                        severity="CRITICAL",
                        issue_type="NodeNotReady",
                        summary=f"Kubernetes node '{name}' is NotReady: {cond['message']}".strip(),
                    )
                )

    # 6. Ingress routing / selector mismatches
    for ing in ingresses:
        if not isinstance(ing, dict):
            continue
        ns = str(ing.get("namespace") or "default")
        namespaces.add(ns)
        name = str(ing.get("name") or "ingress")
        backend = str(ing.get("backend_service") or "")
        if backend:
            add_edge(name, backend, "routes_to")
        if ing.get("misconfigured") or ing.get("error") or ing.get("selector_mismatch"):
            findings.append(
                K8sFinding(
                    finding_id=next_fid(),
                    kind="Ingress",
                    namespace=ns,
                    resource_name=name,
                    severity="HIGH",
                    issue_type="IngressMisconfiguration",
                    summary=f"Ingress '{ns}/{name}' routing issue -> {backend}: {ing.get('error') or ing.get('selector_mismatch')}",
                )
            )

    # 7. Warning Cluster Events
    for ev in events:
        if not isinstance(ev, dict):
            continue
        etype = str(ev.get("type") or "Warning")
        if etype.lower() not in {"warning", "error"}:
            continue
        ns = str(ev.get("namespace") or "default")
        namespaces.add(ns)
        res = str(ev.get("involved_object") or ev.get("resource") or "cluster")
        reason = str(ev.get("reason") or "ClusterWarning")
        msg = str(ev.get("message") or "")
        findings.append(
            K8sFinding(
                finding_id=next_fid(),
                kind="Event",
                namespace=ns,
                resource_name=res,
                severity="HIGH" if reason in {"OOMKilling", "FailedScheduling", "BackOff"} else "MEDIUM",
                issue_type=reason,
                summary=f"K8s Warning ({reason}) on {ns}/{res}: {msg}",
                timestamp=str(ev.get("timestamp") or ""),
            )
        )

    return K8sTelemetryAnalysis(
        cluster_name=cluster_name,
        cloud_provider=cloud_provider,
        namespaces=sorted(namespaces) or ["default"],
        findings=findings,
        dependency_edges=edges,
        resource_summary={
            "pods": len(pods),
            "deployments": len(deployments),
            "hpas": len(hpas),
            "nodes": len(nodes),
            "configmaps": len(configmaps),
            "ingresses": len(ingresses),
            "events": len(events),
            "findings_count": len(findings),
        },
        analyzed_at=utc_now_iso(),
    )
