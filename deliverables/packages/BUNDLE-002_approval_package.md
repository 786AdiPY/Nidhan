# Approval Package — BUNDLE-002: Clickstream Enrichment Pipeline Executor OOM & Shuffle Collapse

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV1` | **Failure Class:** Data Pipeline Failures | **Confidence:** `85%` (`HIGH_CONFIDENCE`)
**Severity Justification:** Business impact: High (business-facing reporting/revenue/customer table); SLA breach: 2 breached; Downstream spread: 2 dependent component(s).

## One-Screen Executive Summary
- **What Broke (Symptom):** [retention_cohort_table] Freshness SLA breach: retention_cohort_table missing 04:00 partition.; [clickstream_enrichment_dag] Spark job stalled after 4 executor OutOfMemoryError retries.
- **First Affected Component:** `clickstream_enrichment_dag`
- **Why It Broke (Root Cause):** Upstream config in 'clickstream_enrichment_dag' triggered Data Pipeline Failures. Evidence EV-005 (Config snapshot/change for clickstream_enrichment_dag (dags/config/clickstream_spark.yaml)); EV-003 (Metric executor_heap_usage_pct on clickstream_enrichment_dag); EV-001 ([ERROR] clickstream_enrichment_dag log event) confirms fault originated at 'clickstream_enrichment_dag' and propagated to downstream component 'retention_cohort_table'.
- **Proposed Change (NOT APPLIED):** Restore 'batch_fetch_size' in dags/config/clickstream_spark.yaml from '2500000' back to last known-good value '50000' (cited in EV-005).

## P0 Dependency Trace
- **Upstream Chain:** clickstream_enrichment_dag, raw_clickstream_events
- **Downstream Impact:** retention_cohort_table
- **Causal Paths:** [['clickstream_enrichment_dag', 'retention_cohort_table']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `0`

## Proposed Patch / Action (NOT APPLIED)
```diff
# PROPOSED NON-APPLIED CONFIG PATCH (Review Only)
--- a/dags/config/clickstream_spark.yaml
+++ b/dags/config/clickstream_spark.yaml
@@ config: batch_fetch_size @@
- batch_fetch_size: 2500000
+ batch_fetch_size: 50000
```

## Evidence Citations
- **EV-001** (`logs` / `logs/clickstream_enrichment_dag#1` @ 2026-12-22T04:18:11Z): java.lang.OutOfMemoryError: Java heap space during shuffle partition fetch (batch_fetch_size=2500000).
- **EV-002** (`logs` / `logs/clickstream_enrichment_dag#2` @ 2026-12-22T04:21:45Z): Airflow task enrich_sessions failed after max retries (OOMKilled exit code 137).
- **EV-003** (`metrics` / `metrics/clickstream_enrichment_dag/executor_heap_usage_pct#1` @ 2026-12-22T04:17:00Z): executor_heap_usage_pct=99.6% (baseline=64.0%)
- **EV-004** (`metadata` / `execution_history/clickstream_enrichment_dag/airflow-cs-412` @ 2026-12-22T04:22:00Z): Run airflow-cs-412 status=FAILED, duration=1340s, rows_read=42000000, rows_written=0. Executor OOMKilled (137) during shuffle
- **EV-005** (`config` / `config/clickstream_enrichment_dag/dags/config/clickstream_spark.yaml#1` @ 2026-12-22T03:50:00Z): dags/config/clickstream_spark.yaml: batch_fetch_size changed from '50000' -> '2500000'
- **EV-006** (`lineage` / `lineage/dag_topology` @ 2026-12-22T11:10:35.594011Z): raw_clickstream_events --[ingested_by]--> clickstream_enrichment_dag; clickstream_enrichment_dag --[writes_to]--> retention_cohort_table
- **EV-007** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-008** (`prior_incident` / `history/INC-2026-097` @ 2026-12-21T16:05:00Z): Prior incident INC-2026-097 (API Failures, Rate Limits, Dependency Issues): Root cause=Polling cadence lowered from 60s to 5s exceeded partner quota of 120 req/min.; Fix=Restored 60s poll interval and added exponential jitter backoff.; Outcome=APPROVED