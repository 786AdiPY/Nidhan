from __future__ import annotations

from typing import Any

from backend.models import ConnectorConfig


def build_default_connectors() -> list[ConnectorConfig]:
    """
    Strictly READ_ONLY multi-cloud, Kubernetes, repository, observability, and collaboration connectors,
    modeled on Aurora's AWS / Azure / GCP / Kubectl / GitHub / Jira / Slack integration matrix.
    """
    return [
        ConnectorConfig(
            connector_id="conn-github",
            name="GitHub Enterprise (Read-Only)",
            category="github",
            provider="github",
            status="CONNECTED",
            scopes=["contents:read", "pull_requests:read", "commits:read", "metadata:read"],
            endpoint="https://api.github.com/orgs/nidhan-data-platform",
            credential_hint="ghp_[REDACTED:MASKED_SECRET_REF]",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="GET /repos OK (200). Write scope PUT/POST/MERGE blocked at connector proxy.",
            sample_resources=[
                {"repo": "data-ingestion-cdc", "default_branch": "main", "latest_commit": "a94c21f8"},
                {"repo": "analytics-sql-models", "default_branch": "main", "latest_commit": "c71e80b1"},
                {"repo": "k8s-platform-manifests", "default_branch": "main", "latest_commit": "e3b91a04"},
            ],
            metadata={"safe_tools": ["read_git_diff", "fetch_config_history"]},
        ),
        ConnectorConfig(
            connector_id="conn-logs-metrics",
            name="Cloud Logging & Prometheus Telemetry",
            category="logs_metrics",
            provider="prometheus_logging",
            status="CONNECTED",
            scopes=["logging.entries:list", "monitoring.timeSeries:read", "alertmanager.alerts:read"],
            endpoint="https://monitoring.googleapis.com/v3/projects/prod-data",
            credential_hint="sa-ro-telemetry@[REDACTED]",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="TimeSeries & log sink read probes healthy; alert mutation disabled.",
            sample_resources=[
                {"stream": "k8s-container-logs", "retention_days": 30, "status": "ACTIVE"},
                {"stream": "dbt-cloud-run-logs", "retention_days": 90, "status": "ACTIVE"},
                {"stream": "prometheus-pipeline-metrics", "scrape_interval": "15s", "status": "ACTIVE"},
            ],
        ),
        ConnectorConfig(
            connector_id="conn-data-platform",
            name="Data Platform Lineage & Catalog (Airflow / dbt / BigQuery)",
            category="data_platform",
            provider="data_catalog",
            status="CONNECTED",
            scopes=["bigquery.metadata:get", "bigquery.tables:list", "airflow.dags:read", "dbt.manifest:read"],
            endpoint="https://datacatalog.googleapis.com/v1/projects/prod-data",
            credential_hint="sa-ro-catalog@[REDACTED]",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="Metadata catalog & DAG lineage graph readable; DDL/DML writes disabled.",
            sample_resources=[
                {"asset": "orders_raw", "type": "BigQuery Table", "owner": "cdc-team"},
                {"asset": "dbt_finance_orders_mart", "type": "dbt Model", "owner": "analytics-eng"},
                {"asset": "clickstream_enrichment_dag", "type": "Airflow DAG", "owner": "data-infra"},
            ],
        ),
        ConnectorConfig(
            connector_id="conn-gcp-iam",
            name="GCP Services, GKE & IAM Audit (Read-Only)",
            category="cloud_gcp",
            provider="gcp",
            status="CONNECTED",
            scopes=[
                "cloudsql.instances:get",
                "container.clusters:get",
                "serviceusage.quotas:get",
                "monitoring.timeSeries:read",
                "iam.auditLogs:read",
            ],
            endpoint="https://cloudresourcemanager.googleapis.com/v1/projects/prod-data",
            credential_hint="sa-ro-auditor@[REDACTED]",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="GCP asset, Cloud SQL & IAM audit read-only; SetIamPolicy strictly denied.",
            sample_resources=[
                {"resource": "orders-sql-01", "service": "Cloud SQL", "region": "asia-south1", "project": "prod-data"},
                {"resource": "svc-etl-runner", "service": "IAM Principal", "status": "Monitored"},
                {"resource": "gke-analytics-prod", "service": "GKE Cluster", "region": "asia-south1"},
            ],
            metadata={"webhook_endpoint": "/api/alerts/ingest/gcp_monitoring", "auth_mode": "ServiceAccountReadOnly"},
        ),
        ConnectorConfig(
            connector_id="conn-aws-cloud",
            name="AWS CloudWatch, EKS, RDS & IAM (Read-Only)",
            category="cloud_aws",
            provider="aws",
            status="CONNECTED",
            scopes=[
                "cloudwatch:GetMetricData",
                "cloudwatch:DescribeAlarms",
                "eks:DescribeCluster",
                "rds:DescribeDBInstances",
                "ec2:DescribeInstances",
                "iam:GetRolePolicy",
            ],
            endpoint="https://monitoring.us-east-1.amazonaws.com",
            credential_hint="arn:aws:iam::[REDACTED]:role/NidhanReadOnlyAudit",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="AWS STS ReadOnlyAudit verified; ec2:Terminate / rds:Modify / iam:PutRolePolicy denied.",
            sample_resources=[
                {"resource": "eks-checkout-prod", "service": "Amazon EKS", "region": "us-east-1", "nodes": 12},
                {"resource": "orders-aurora-pg", "service": "Amazon RDS", "region": "us-east-1", "status": "AVAILABLE"},
                {"resource": "HighPodOOMAndLatency", "service": "CloudWatch Alarm", "state": "MONITORING"},
            ],
            metadata={"webhook_endpoint": "/api/alerts/ingest/cloudwatch", "auth_mode": "STSAssumeRoleReadOnly"},
        ),
        ConnectorConfig(
            connector_id="conn-azure-cloud",
            name="Azure Monitor, AKS & Resource Graph (Read-Only)",
            category="cloud_azure",
            provider="azure",
            status="CONNECTED",
            scopes=[
                "Microsoft.Insights/metrics/read",
                "Microsoft.Insights/alertRules/read",
                "Microsoft.ContainerService/managedClusters/read",
                "Microsoft.Sql/servers/read",
                "Microsoft.Authorization/roleAssignments/read",
            ],
            endpoint="https://management.azure.com/subscriptions/[REDACTED]",
            credential_hint="sp-nidhan-ro@[REDACTED].onmicrosoft.com",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="Azure Reader RBAC verified; write & deployment scopes excluded at subscription level.",
            sample_resources=[
                {"resource": "aks-core-eastus", "service": "Azure AKS", "region": "eastus", "nodes": 8},
                {"resource": "ledger-azsql-prod", "service": "Azure SQL", "region": "eastus", "tier": "GeneralPurpose"},
                {"resource": "payments-latency-sev1", "service": "Azure Monitor Rule", "schema": "CommonAlertSchema"},
            ],
            metadata={"webhook_endpoint": "/api/alerts/ingest/azure_monitor", "auth_mode": "ClientSecretReaderRBAC"},
        ),
        ConnectorConfig(
            connector_id="conn-kubernetes",
            name="Kubernetes Cluster Telemetry & Config Proxy (Read-Only)",
            category="kubernetes",
            provider="kubernetes",
            status="CONNECTED",
            scopes=[
                "pods:get,list,logs",
                "deployments:get,list",
                "events:get,list",
                "nodes:get,list,top",
                "hpa:get,list",
                "configmaps:get,list",
            ],
            endpoint="https://k8s-bridge.internal.nidhan.ops/readonly",
            credential_hint="kubeconfig-ro-context@[REDACTED]",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="Read-only kubectl telemetry proxy healthy; apply/delete/patch/scale blocked.",
            sample_resources=[
                {"cluster": "eks-checkout-prod", "namespace": "checkout", "workloads": 14, "provider": "aws_eks"},
                {"cluster": "aks-core-eastus", "namespace": "payments", "workloads": 9, "provider": "azure_aks"},
                {"cluster": "gke-analytics-prod", "namespace": "data-platform", "workloads": 11, "provider": "gcp_gke"},
            ],
            metadata={"blocked_verbs": ["apply", "delete", "patch", "scale", "cordon", "drain", "exec"]},
        ),
        ConnectorConfig(
            connector_id="conn-comms-jira-slack",
            name="Jira, Slack & Teams Collaboration Outbox (Gated)",
            category="ticketing_chat",
            provider="jira_slack_teams",
            status="CONNECTED",
            scopes=["jira:read,draft_ticket", "slack:channels:read,notify", "teams:webhook:notify"],
            endpoint="https://actions.nidhan.ops/outbox",
            credential_hint="bot-token-[REDACTED]",
            last_tested_at="2026-12-22T08:00:00Z",
            last_probe_result="Incident report export, ticket drafting & notification formatting ready (no code/infra writes).",
            sample_resources=[
                {"integration": "Jira / OPS", "mode": "Drafted Pending Human Gate"},
                {"integration": "Slack / #incident-response", "mode": "Sanitized Digest Outbox"},
                {"integration": "MS Teams / SRE Channel", "mode": "Adaptive Card Outbox"},
            ],
        ),
    ]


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
