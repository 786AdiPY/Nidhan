# Approval Package — BUNDLE-001: Executive Revenue Dashboard Stale After Upstream CDC Schema Change

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV1` | **Failure Class:** Schema or Data-Contract Changes | **Confidence:** `85%` (`HIGH_CONFIDENCE`)
**Severity Justification:** Business impact: High (business-facing reporting/revenue/customer table); SLA breach: 2 breached; Downstream spread: 3 dependent component(s).

## One-Screen Executive Summary
- **What Broke (Symptom):** [exec_revenue_dashboard] SLA breach: exec_revenue_dashboard stale (>90m behind freshness target). Downstream revenue numbers frozen.; [dbt_finance_orders_mart] dbt model build failed: column 'currency_code' missing or incompatible schema contract on upstream orders_raw.
- **First Affected Component:** `dbt_finance_orders_mart`
- **Why It Broke (Root Cause):** Upstream git diff in 'orders_cdc_ingest' triggered Schema or Data-Contract Changes. Evidence EV-003 (Git change a94c21f8 in schemas/orders_v2.avsc); EV-002 ([WARN] orders_cdc_ingest log event); EV-004 (Pipeline run dbt_finance_orders_mart (FAILED)) confirms fault originated at 'orders_cdc_ingest' and propagated to downstream component 'exec_revenue_dashboard'.
- **Proposed Change (NOT APPLIED):** Open a PR in data-ingestion-cdc targeting schemas/orders_v2.avsc to revert or make backward-compatible commit a94c21f8 identified in EV-003, then re-run failed downstream DAGs.

## P0 Dependency Trace
- **Upstream Chain:** dbt_finance_orders_mart, orders_raw, orders_cdc_ingest
- **Downstream Impact:** orders_raw, dbt_finance_orders_mart, exec_revenue_dashboard
- **Causal Paths:** [['orders_cdc_ingest', 'orders_raw', 'dbt_finance_orders_mart', 'exec_revenue_dashboard']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `0`

## Proposed Patch / Action (NOT APPLIED)
```diff
# PROPOSED NON-APPLIED REMEDIATION PATCH (Review Only)
--- a/schemas/orders_v2.avsc (commit a94c21f8)
+++ b/schemas/orders_v2.avsc (proposed revert / compatibility fix)
@@ -1,4 +1,4 @@
- # Regressing change identified in EV-003
+ # Proposed: restore backward-compatible contract / safe handling and add pre-deploy validation test
```

## Evidence Citations
- **EV-001** (`logs` / `logs/dbt_finance_orders_mart#1` @ 2026-12-22T05:51:10Z): Database Error in model fct_daily_revenue: Unrecognized name: currency_code; schema contract mismatch reading orders_raw.
- **EV-002** (`logs` / `logs/orders_cdc_ingest#2` @ 2026-12-22T05:45:02Z): Parquet writer emitted v2 schema payload for orders_raw (renamed currency_code -> iso_currency).
- **EV-003** (`git_diff` / `git/data-ingestion-cdc/schemas/orders_v2.avsc@a94c21f8` @ 2026-12-22T05:30:00Z): Commit a94c21f8e7b1 by platform-eng on data-ingestion-cdc/schemas/orders_v2.avsc: Normalize orders_raw schema: rename currency_code to iso_currency
- {"name": "currency_code", "type": "string"}
+ {"name": "iso_currency", "type": "string"}
- **EV-004** (`metadata` / `execution_history/dbt_finance_orders_mart/run-dbt-8821` @ 2026-12-22T05:51:00Z): Run run-dbt-8821 status=FAILED, duration=14s, rows_read=0, rows_written=0. Schema error: missing column currency_code in orders_raw
- **EV-005** (`lineage` / `lineage/dag_topology` @ 2026-12-23T03:30:30.757197Z): orders_cdc_ingest --[publishes_to]--> orders_raw; orders_raw --[transforms]--> dbt_finance_orders_mart; dbt_finance_orders_mart --[powers]--> exec_revenue_dashboard
- **EV-006** (`metrics` / `metrics/dbt_finance_orders_mart/model_error_rate#1` @ 2026-12-22T05:55:00Z): model_error_rate spiked to 100% (baseline 1%) following 05:35 UTC CDC deployment.
- **EV-007** (`metrics` / `metrics/exec_revenue_dashboard/freshness_lag_minutes#2` @ 2026-12-22T06:05:00Z): freshness_lag_minutes=98min (baseline=15min)
- **EV-008** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-009** (`prior_incident` / `history/INC-2026-097` @ 2026-12-21T16:05:00Z): Prior incident INC-2026-097 (API Failures, Rate Limits, Dependency Issues): Root cause=Polling cadence lowered from 60s to 5s exceeded partner quota of 120 req/min.; Fix=Restored 60s poll interval and added exponential jitter backoff.; Outcome=APPROVED