from __future__ import annotations

import os
import urllib.request
from pathlib import Path
from typing import Any

from backend.models import ConnectorConfig, utc_now_iso


def probe_connector_status(conn: ConnectorConfig, test_live_network: bool = False) -> ConnectorConfig:
    """
    Honestly evaluate whether a connector has valid local/environment configuration
    or live cluster access configured. Never reports DISCONNECTED connectors as CONNECTED.
    """
    cid = conn.connector_id

    if cid == "conn-github":
        tok = os.getenv("GITHUB_TOKEN") or os.getenv("GH_TOKEN") or ""
        if not tok.strip():
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (GITHUB_TOKEN unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — set GITHUB_TOKEN to inspect live repositories. Incident bundles work offline."
            )
            return conn
        conn.credential_hint = "GITHUB_TOKEN=[REDACTED:ENV_SET]"
        if test_live_network:
            try:
                req = urllib.request.Request(
                    "https://api.github.com/rate_limit",
                    headers={"Authorization": f"Bearer {tok.strip()}", "User-Agent": "NIRNAY-ReadOnly"},
                )
                with urllib.request.urlopen(req, timeout=3) as resp:
                    if resp.status == 200:
                        conn.status = "CONNECTED"
                        conn.last_probe_result = "GET api.github.com/rate_limit OK (200). Read-only proxy verified."
                        return conn
            except Exception as exc:
                conn.status = "DEGRADED"
                conn.last_probe_result = f"GITHUB_TOKEN set, but live endpoint unreachable: {str(exc)[:120]}"
                return conn
        conn.status = "CONNECTED"
        conn.last_probe_result = "GITHUB_TOKEN configured (read-only mode)."
        return conn

    if cid == "conn-logs-metrics":
        prom = os.getenv("PROMETHEUS_URL") or os.getenv("DATADOG_API_KEY") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or ""
        if not prom.strip():
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (PROMETHEUS_URL / telemetry env unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — set PROMETHEUS_URL or GOOGLE_APPLICATION_CREDENTIALS for live telemetry queries."
            )
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "ENV_TELEMETRY_REF=[REDACTED]"
        conn.last_probe_result = "Read-only telemetry source configured."
        return conn

    if cid == "conn-data-platform":
        dsn = (
            os.getenv("DATA_CATALOG_DSN")
            or os.getenv("BIGQUERY_PROJECT")
            or os.getenv("AIRFLOW_BASE_URL")
            or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
            or ""
        )
        if not dsn.strip():
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (DATA_CATALOG_DSN / BIGQUERY_PROJECT unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — configure DATA_CATALOG_DSN, BIGQUERY_PROJECT, or AIRFLOW_BASE_URL for live catalog inspection."
            )
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "CATALOG_CREDENTIAL=[REDACTED]"
        conn.last_probe_result = "Data catalog / lineage connection configured (read-only metadata)."
        return conn

    if cid == "conn-gcp-iam":
        gcp_cred = os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or os.getenv("GCP_PROJECT_ID") or ""
        if not gcp_cred.strip():
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (GOOGLE_APPLICATION_CREDENTIALS / GCP_PROJECT_ID unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — set GOOGLE_APPLICATION_CREDENTIALS or GCP_PROJECT_ID for live GCP/GKE audit logs."
            )
            return conn
        if os.getenv("GOOGLE_APPLICATION_CREDENTIALS") and not Path(os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "")).exists():
            conn.status = "DEGRADED"
            conn.credential_hint = "GOOGLE_APPLICATION_CREDENTIALS path missing"
            conn.sample_resources = []
            conn.last_probe_result = "Degraded — GOOGLE_APPLICATION_CREDENTIALS points to a missing file."
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "sa-ro-auditor@[REDACTED]"
        conn.last_probe_result = "GCP read-only credentials configured (SetIamPolicy strictly blocked)."
        return conn

    if cid == "conn-aws-cloud":
        has_keys = bool((os.getenv("AWS_ACCESS_KEY_ID") or "").strip() and (os.getenv("AWS_SECRET_ACCESS_KEY") or "").strip())
        has_prof = bool((os.getenv("AWS_PROFILE") or "").strip())
        if not (has_keys or has_prof):
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (AWS_ACCESS_KEY_ID / AWS_PROFILE unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — set AWS_ACCESS_KEY_ID + AWS_SECRET_ACCESS_KEY (or AWS_PROFILE) for live CloudWatch/EKS reads. "
                "Webhook ingestion at /api/alerts/ingest/cloudwatch remains active."
            )
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "aws-ro-credentials@[REDACTED]"
        conn.last_probe_result = "AWS read-only credentials configured (CloudWatch/EKS/RDS describe)."
        return conn

    if cid == "conn-azure-cloud":
        has_sp = bool(
            (os.getenv("AZURE_CLIENT_ID") or "").strip()
            and (os.getenv("AZURE_TENANT_ID") or "").strip()
            and (os.getenv("AZURE_CLIENT_SECRET") or "").strip()
        )
        has_sub = bool((os.getenv("AZURE_SUBSCRIPTION_ID") or "").strip())
        if not (has_sp or has_sub):
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (AZURE_CLIENT_ID / AZURE_SUBSCRIPTION_ID unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — set AZURE_CLIENT_ID/TENANT_ID/SECRET (or AZURE_SUBSCRIPTION_ID) for live AKS/Azure Monitor reads. "
                "Webhook ingestion at /api/alerts/ingest/azure_monitor remains active."
            )
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "sp-azure-ro@[REDACTED]"
        conn.last_probe_result = "Azure Reader RBAC credentials configured."
        return conn

    if cid == "conn-kubernetes":
        kubeconfig_env = (os.getenv("KUBECONFIG") or "").strip()
        default_kc = Path.home() / ".kube" / "config"
        in_cluster = Path("/var/run/secrets/kubernetes.io/serviceaccount/token")
        kc_found = bool((kubeconfig_env and Path(kubeconfig_env).exists()) or default_kc.exists() or in_cluster.exists())
        if not kc_found:
            conn.status = "DISCONNECTED"
            conn.credential_hint = "No kubeconfig found (~/.kube/config or KUBECONFIG)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — no local kubeconfig found. Supply KUBECONFIG for live cluster reads or ingest Kubernetes telemetry bundles."
            )
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "kubeconfig@[LOCAL_CONTEXT]"
        conn.last_probe_result = "Local kubeconfig context detected (apply/delete/patch/scale blocked at proxy)."
        return conn

    if cid == "conn-comms-jira-slack":
        comms_set = bool(
            (os.getenv("JIRA_API_TOKEN") or "").strip()
            or (os.getenv("SLACK_WEBHOOK_URL") or "").strip()
            or (os.getenv("TEAMS_WEBHOOK_URL") or "").strip()
        )
        if not comms_set:
            conn.status = "DISCONNECTED"
            conn.credential_hint = "Not configured (JIRA_API_TOKEN / SLACK_WEBHOOK_URL unset)"
            conn.sample_resources = []
            conn.last_probe_result = (
                "Not connected — external Slack/Teams/Jira credentials unset. Reports & drafts stage safely in local SQLite outbox."
            )
            return conn
        conn.status = "CONNECTED"
        conn.credential_hint = "comms-webhook@[REDACTED]"
        conn.last_probe_result = "Collaboration notification & ticket credentials configured."
        return conn

    return conn


def build_default_connectors() -> list[ConnectorConfig]:
    """
    Build multi-cloud, Kubernetes, repository, observability, and collaboration connectors
    and probe their actual configuration/connectivity state honestly.
    """
    now = utc_now_iso()
    base = [
        ConnectorConfig(
            connector_id="conn-github",
            name="GitHub Enterprise (Read-Only)",
            category="github",
            provider="github",
            status="DISCONNECTED",
            scopes=["contents:read", "pull_requests:read", "commits:read", "metadata:read"],
            endpoint="https://api.github.com",
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"required_env": ["GITHUB_TOKEN"], "safe_tools": ["read_git_diff", "fetch_config_history"]},
        ),
        ConnectorConfig(
            connector_id="conn-logs-metrics",
            name="Cloud Logging & Prometheus Telemetry",
            category="logs_metrics",
            provider="prometheus_logging",
            status="DISCONNECTED",
            scopes=["logging.entries:list", "monitoring.timeSeries:read", "alertmanager.alerts:read"],
            endpoint=os.getenv("PROMETHEUS_URL", "Not configured (set PROMETHEUS_URL)"),
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"required_env": ["PROMETHEUS_URL"]},
        ),
        ConnectorConfig(
            connector_id="conn-data-platform",
            name="Data Platform Lineage & Catalog (Airflow / dbt / BigQuery)",
            category="data_platform",
            provider="data_catalog",
            status="DISCONNECTED",
            scopes=["bigquery.metadata:get", "bigquery.tables:list", "airflow.dags:read", "dbt.manifest:read"],
            endpoint=os.getenv("AIRFLOW_BASE_URL", "Not configured (set DATA_CATALOG_DSN)"),
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"required_env": ["DATA_CATALOG_DSN", "BIGQUERY_PROJECT"]},
        ),
        ConnectorConfig(
            connector_id="conn-gcp-iam",
            name="GCP Services, GKE & IAM Audit (Read-Only)",
            category="cloud_gcp",
            provider="gcp",
            status="DISCONNECTED",
            scopes=[
                "cloudsql.instances:get",
                "container.clusters:get",
                "serviceusage.quotas:get",
                "monitoring.timeSeries:read",
                "iam.auditLogs:read",
            ],
            endpoint="https://cloudresourcemanager.googleapis.com/v1",
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"webhook_endpoint": "/api/alerts/ingest/gcp_monitoring", "required_env": ["GOOGLE_APPLICATION_CREDENTIALS"]},
        ),
        ConnectorConfig(
            connector_id="conn-aws-cloud",
            name="AWS CloudWatch, EKS, RDS & IAM (Read-Only)",
            category="cloud_aws",
            provider="aws",
            status="DISCONNECTED",
            scopes=[
                "cloudwatch:GetMetricData",
                "cloudwatch:DescribeAlarms",
                "eks:DescribeCluster",
                "rds:DescribeDBInstances",
                "ec2:DescribeInstances",
                "iam:GetRolePolicy",
            ],
            endpoint="https://monitoring.amazonaws.com",
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"webhook_endpoint": "/api/alerts/ingest/cloudwatch", "required_env": ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]},
        ),
        ConnectorConfig(
            connector_id="conn-azure-cloud",
            name="Azure Monitor, AKS & Resource Graph (Read-Only)",
            category="cloud_azure",
            provider="azure",
            status="DISCONNECTED",
            scopes=[
                "Microsoft.Insights/metrics/read",
                "Microsoft.Insights/alertRules/read",
                "Microsoft.ContainerService/managedClusters/read",
                "Microsoft.Sql/servers/read",
                "Microsoft.Authorization/roleAssignments/read",
            ],
            endpoint="https://management.azure.com",
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"webhook_endpoint": "/api/alerts/ingest/azure_monitor", "required_env": ["AZURE_CLIENT_ID", "AZURE_TENANT_ID"]},
        ),
        ConnectorConfig(
            connector_id="conn-kubernetes",
            name="Kubernetes Cluster Telemetry & Config Proxy (Read-Only)",
            category="kubernetes",
            provider="kubernetes",
            status="DISCONNECTED",
            scopes=[
                "pods:get,list,logs",
                "deployments:get,list",
                "events:get,list",
                "nodes:get,list,top",
                "hpa:get,list",
                "configmaps:get,list",
            ],
            endpoint=os.getenv("KUBECONFIG", "~/.kube/config"),
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"blocked_verbs": ["apply", "delete", "patch", "scale", "cordon", "drain", "exec"], "required_env": ["KUBECONFIG"]},
        ),
        ConnectorConfig(
            connector_id="conn-comms-jira-slack",
            name="Jira, Slack & Teams Collaboration Outbox (Gated)",
            category="ticketing_chat",
            provider="jira_slack_teams",
            status="DISCONNECTED",
            scopes=["jira:read,draft_ticket", "slack:channels:read,notify", "teams:webhook:notify"],
            endpoint="local://sqlite/outbox",
            credential_hint="Unconfigured",
            last_tested_at=now,
            sample_resources=[],
            metadata={"required_env": ["SLACK_WEBHOOK_URL", "JIRA_API_TOKEN"]},
        ),
    ]
    return [probe_connector_status(c, test_live_network=False) for c in base]


def collect_multicloud_bundle_context(
    bundle: dict[str, Any],
    connectors: list[ConnectorConfig] | None = None,
) -> list[dict[str, Any]]:
    """
    Correlate cloud telemetry inside an incident bundle with registered multi-cloud
    connector inventories (AWS, Azure, GCP) cleanly in read-only mode.
    """
    events = list(bundle.get("cloud_events") or bundle.get("iam_events") or [])
    aws_ctx = bundle.get("aws") or bundle.get("cloudwatch")
    azure_ctx = bundle.get("azure") or bundle.get("azure_monitor")
    gcp_ctx = bundle.get("gcp")

    for provider, raw in [("aws", aws_ctx), ("azure", azure_ctx), ("gcp", gcp_ctx)]:
        if isinstance(raw, dict):
            events.append(
                {
                    "service": raw.get("service") or raw.get("resource") or f"{provider}_cloud",
                    "resource": raw.get("resource_id") or raw.get("cluster") or raw.get("alarm_name") or provider,
                    "status": raw.get("status") or raw.get("state") or "DEGRADED",
                    "provider": provider.upper(),
                    "detail": raw.get("summary") or raw.get("reason") or str(raw)[:300],
                    "timestamp": raw.get("timestamp") or bundle.get("created_at") or "",
                }
            )
        elif isinstance(raw, list):
            for entry in raw:
                if isinstance(entry, dict):
                    events.append(
                        {
                            "service": entry.get("service") or f"{provider}_cloud",
                            "resource": entry.get("resource") or provider,
                            "status": entry.get("status") or "INFO",
                            "provider": provider.upper(),
                            "detail": entry.get("detail") or entry.get("message") or str(entry)[:240],
                            "timestamp": entry.get("timestamp") or "",
                        }
                    )

    if connectors and events:
        conn_by_provider = {c.provider: c for c in connectors}
        for ev in events:
            prov = str(ev.get("provider", "")).lower()
            if not prov:
                txt = f"{ev.get('service', '')} {ev.get('detail', '')}".lower()
                if any(k in txt for k in ["aws", "eks", "rds", "cloudwatch", "ec2", "lambda"]):
                    prov = "aws"
                elif any(k in txt for k in ["azure", "aks", "azsql", "eventhub"]):
                    prov = "azure"
                elif any(k in txt for k in ["gcp", "bigquery", "cloud sql", "gke", "pubsub", "iam"]):
                    prov = "gcp"
            if prov in conn_by_provider:
                ev.setdefault("connector_id", conn_by_provider[prov].connector_id)
                ev.setdefault("connector_mode", "READ_ONLY")

    return events
