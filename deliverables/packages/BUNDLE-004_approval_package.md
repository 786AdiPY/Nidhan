# Approval Package — BUNDLE-004: IAM Service Account Permission Revocation (With Embedded Secrets Redaction)

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV1` | **Failure Class:** Authentication, Permissions, Connectivity | **Confidence:** `77%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: High (business-facing reporting/revenue/customer table); SLA breach: 1 breached; Downstream spread: 2 dependent component(s).

## One-Screen Executive Summary
- **What Broke (Symptom):** [customer_360_mart] Production customer_360_mart failed to refresh; 403 IAM permission denied upstream.
- **First Affected Component:** `customer_360_mart`
- **Why It Broke (Root Cause):** Upstream git diff in 'iam_policy_audit' triggered Authentication, Permissions, Connectivity. Evidence EV-004 (Git change f4019ab3 in iam/service_accounts.tf); EV-001 ([ERROR] warehouse_sync_job log event); EV-002 ([WARN] warehouse_sync_job log event) confirms fault originated at 'iam_policy_audit' and propagated to downstream component 'customer_360_mart'.
- **Proposed Change (NOT APPLIED):** Restore least-privilege service permission or quota capacity on iam_policy_audit referenced by EV-003.

## P0 Dependency Trace
- **Upstream Chain:** warehouse_sync_job, iam_policy_audit
- **Downstream Impact:** warehouse_sync_job, customer_360_mart
- **Causal Paths:** [['iam_policy_audit', 'warehouse_sync_job', 'customer_360_mart']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `12` (GITHUB_TOKEN, BEARER_TOKEN, PII_EMAIL, CONNECTION_STRING_SECRET)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `0`

## Proposed Patch / Action (NOT APPLIED)
```diff
# PROPOSED NON-APPLIED INFRA/IAM CHANGE (Review Only)
# Resource: cloud/iam_policy_audit/serviceAccount:svc-etl-runner@prod.iam.gserviceaccount.com#1
+ Re-attach minimal read/query permission or increase service quota ceiling with Terraform PR.
```

## Evidence Citations
- **EV-001** (`logs` / `logs/warehouse_sync_job#1` @ 2026-12-22T08:09:30Z): 403 Forbidden: Caller svc-etl-runner does not have bigquery.tables.getData permission. Debug auth header Bearer [REDACTED:TOKEN] and fallback [REDACTED:GITHUB_TOKEN] contact [REDACTED:EMAIL]
- **EV-002** (`logs` / `logs/warehouse_sync_job#2` @ 2026-12-22T08:09:35Z): Fallback DSN postgresql://etl_user:[REDACTED:PASSWORD]@db.internal:5432/prod_dw also rejected.
- **EV-003** (`cloud_status` / `cloud/iam_policy_audit/serviceAccount:svc-etl-runner@prod.iam.gserviceaccount.com#1` @ 2026-12-22T08:02:00Z): Resource serviceAccount:[REDACTED:EMAIL] status=REVOKED: SetIamPolicy removed roles/bigquery.dataViewer from svc-etl-runner during cleanup PR.
- **EV-004** (`git_diff` / `git/cloud-iam-terraform/iam/service_accounts.tf@f4019ab3` @ 2026-12-22T08:00:00Z): Commit f4019ab3c210 by secops-bot on cloud-iam-terraform/iam/service_accounts.tf: Prune unused BigQuery viewer bindings for ETL accounts
- role = "roles/bigquery.dataViewer"
- member = "serviceAccount:[REDACTED:EMAIL]"
- **EV-005** (`lineage` / `lineage/dag_topology` @ 2026-12-22T11:10:35.640974Z): iam_policy_audit --[authorizes]--> warehouse_sync_job; warehouse_sync_job --[populates]--> customer_360_mart
- **EV-006** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-007** (`prior_incident` / `history/INC-2026-094` @ 2026-12-20T02:40:00Z): Prior incident INC-2026-094 (GCP Service Degradation or Misconfiguration): Root cause=Unthrottled historical backfill exhausted shared BI BigQuery reservation slots.; Fix=Moved backfill DAG to isolated batch reservation slot pool.; Outcome=APPROVED
- **EV-008** (`metrics` / `metrics/warehouse_sync_job/auth_denied_403_count#1` @ 2026-12-22T08:10:00Z): auth_denied_403_count=42errors/min (baseline=0errors/min)