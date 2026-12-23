# Approval Package — BUNDLE-003: GCP Cloud SQL Connection Pool Saturation & Billing API 429 Cascade

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV1` | **Failure Class:** GCP Service Degradation or Misconfiguration | **Confidence:** `77%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: High (business-facing reporting/revenue/customer table); SLA breach: 1 breached; Downstream spread: 2 dependent component(s).

## One-Screen Executive Summary
- **What Broke (Symptom):** [settlement_ledger] Settlement ledger updates delayed >45m; billing reconciliation incomplete.; [billing_sync_worker] HTTP 503/429 errors and Cloud SQL connection timeout on billing_sync_worker.
- **First Affected Component:** `billing_sync_worker`
- **Why It Broke (Root Cause):** Upstream config in 'billing_sync_worker' triggered GCP Service Degradation or Misconfiguration. Evidence EV-005 (Config snapshot/change for billing_sync_worker (infra/terraform/billing_worker.tfvars)); EV-002 (Metric active_connections on gcp_cloudsql_orders_db); EV-003 ([ERROR] billing_sync_worker log event) confirms fault originated at 'billing_sync_worker' and propagated to downstream component 'settlement_ledger'.
- **Proposed Change (NOT APPLIED):** Restore 'max_worker_concurrency' in infra/terraform/billing_worker.tfvars from '120' back to last known-good value '8' (cited in EV-005).

## P0 Dependency Trace
- **Upstream Chain:** gcp_cloudsql_orders_db, billing_sync_worker
- **Downstream Impact:** gcp_cloudsql_orders_db, settlement_ledger
- **Causal Paths:** [['billing_sync_worker', 'gcp_cloudsql_orders_db', 'settlement_ledger']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `0`

## Proposed Patch / Action (NOT APPLIED)
```diff
# PROPOSED NON-APPLIED CONFIG PATCH (Review Only)
--- a/infra/terraform/billing_worker.tfvars
+++ b/infra/terraform/billing_worker.tfvars
@@ config: max_worker_concurrency @@
- max_worker_concurrency: 120
+ max_worker_concurrency: 8
```

## Evidence Citations
- **EV-001** (`cloud_status` / `cloud/gcp_cloudsql_orders_db/projects/prod-data/instances/orders-sql-01#1` @ 2026-12-22T07:01:00Z): Resource projects/prod-data/instances/orders-sql-01 status=EXHAUSTED: GCP Cloud SQL max_connections=500 reached; connection pool saturated after billing_sync_worker concurrency spike.
- **EV-002** (`metrics` / `metrics/gcp_cloudsql_orders_db/active_connections#1` @ 2026-12-22T07:02:00Z): active_connections=500connections (baseline=120connections)
- **EV-003** (`logs` / `logs/billing_sync_worker#1` @ 2026-12-22T07:03:20Z): FATAL: remaining connection slots are reserved for non-replication superuser connections on gcp_cloudsql_orders_db.
- **EV-004** (`logs` / `logs/billing_sync_worker#2` @ 2026-12-22T07:04:10Z): Retry storm detected against invoice API (HTTP 429 Too Many Requests).
- **EV-005** (`config` / `config/billing_sync_worker/infra/terraform/billing_worker.tfvars#1` @ 2026-12-22T06:45:00Z): infra/terraform/billing_worker.tfvars: max_worker_concurrency changed from '8' -> '120'
- **EV-006** (`lineage` / `lineage/dag_topology` @ 2026-12-23T03:30:30.779432Z): billing_sync_worker --[queries]--> gcp_cloudsql_orders_db; gcp_cloudsql_orders_db --[feeds]--> settlement_ledger
- **EV-007** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-008** (`prior_incident` / `history/INC-2026-097` @ 2026-12-21T16:05:00Z): Prior incident INC-2026-097 (API Failures, Rate Limits, Dependency Issues): Root cause=Polling cadence lowered from 60s to 5s exceeded partner quota of 120 req/min.; Fix=Restored 60s poll interval and added exponential jitter backoff.; Outcome=APPROVED