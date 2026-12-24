# Approval Package — INC-20261224-5CBD75: Duplicate orders in fct_orders

```text
NIRNAY — INCIDENT REPORT  (INC-20261224-5CBD75)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV1
   Failure Domain: Data pipeline

2. ROOT CAUSE
   Probable root cause (69%): Duplicate orders created in fct_orders due to plain INSERT retry
     duplication after a timeout in load_orders.
   Causal chain:
     What failed: Plain INSERT Retry Duplication
     Why: Switching the load logic in load_orders from MERGE to a plain INSERT (EV-006) caused
       duplicate rows when try=1 committed 41200 rows (EV-002) right before timing out at the 600s
       execution limit (EV-003, EV-009). The retry mechanism then exe…
     Impact: [fct_orders] uniqueness test failed: 41200 duplicate order_id
   Confidence: 69%
   Observed facts:
     - Git diff in load_orders.py switched MERGE to plain INSERT and added retries=2 (EV-006)
     - load_orders try=1 committed 41200 rows at 03:09:58Z (EV-002)
     - load_orders try=1 was killed due to execution_timeout 600s exceeded (EV-003)
     - load_orders try=2 inserted batch and succeeded with 41200 rows (EV-005)
   To confirm next:
     - Check whether rows committed during try=1 persisted in the database despite the task
       execution timing out immediately afterward

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-002 [logs: logs/load_orders#2] [INFO] load_orders: try=1 committed 41200 rows
     - EV-006 [git_diff: git/repo/dags/load_orders.py@commit-1] Git change commit-1 in
       dags/load_orders.py: switch MERGE to plain INSERT, add retries
     - EV-009 [metrics: metrics/load_orders/duration_s#1] Metric duration_s on load_orders:
       duration_s=600 (baseline=380)
   Timeline:
     2026-12-20 14:00:00  load_orders: Git change commit-1 in dags/load_orders.py: switch MERGE to plain INSERT, add retries (EV-006)
     2026-12-21 03:00:05  load_orders: [INFO] load_orders: try=1 inserting batch 2026-12-20 (EV-001)
     2026-12-21 03:10:00  load_orders: [ERROR] load_orders: try=1 killed: execution_timeout 600s exceeded (EV-003)
     2026-12-21 03:10:00  load_orders: Metric duration_s on load_orders (EV-009)
     2026-12-21 03:21:10  load_orders: [INFO] load_orders: try=2 success 41200 rows (EV-005)
     2026-12-21 04:10:00  fct_orders: Metric duplicate_keys on fct_orders (EV-010)
   Dependency chain: load_orders → fct_orders → revenue_dashboard
   Affected components: load_orders, fct_orders, stg_orders, revenue_dashboard
   Surfaced at load_orders; further downstream: stg_orders, fct_orders, revenue_dashboard

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Confirm first (read-only): Check whether rows committed during try=1 persisted in the
     database despite the task execution timing out immediately afterward. If confirmed, then (after
     human approval): Revert plain INSERT to MERGE and clean up duplicate orders (proposed, NOT
     applied)
   Investigation loops:
     - Loop 1: 11 new evidence item(s); went back for: Missing resource or latency metric series vs
       baseline
     - Loop 2: 2 new evidence item(s)

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Revert plain INSERT to MERGE and clean up duplicate orders
   Change: Revert the plain INSERT statement back to MERGE to ensure idempotency on retries.
   File/resource: dags/load_orders.py
   Proposed patch:
     - INSERT INTO fct_orders SELECT * FROM stg_orders
     + MERGE INTO fct_orders USING stg_orders ON order_id
   Data reload:
     - Reload or backfill the affected partitions after the fix is deployed (separate step, needs
       approval).
   Risk:
     - Potential performance impact of MERGE vs INSERT if not indexed properly
     - Duplicate records currently in fct_orders need to be manually or programmatically purged
   Validation:
     - Run dbt test or uniqueness uniqueness tests on fct_orders
     - Verify row count matches expected staging count without duplicates
   Rollback:
     - Keep a backup or staging table snapshot before deleting duplicate rows in fct_orders
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV1` | **Failure Class:** SQL or Transformation Errors | **Confidence:** `69%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: Localized (internal pipeline/serving); SLA breach: 1 breached; Downstream spread: 3 dependent component(s). LLM assessment (SEV2): Duplicate primary keys detected in fct_orders affecting down-stream revenue dashboards with an active SLA breach.

## One-Screen Executive Summary
- **What Broke (Symptom):** [fct_orders] uniqueness test failed: 41200 duplicate order_id
- **First Affected Component:** `load_orders`
- **Why It Broke (Root Cause):** Likely hypothesis, not yet verified: Plain INSERT retry duplication caused duplicate rows when try=1 committed 41200 rows at 03:09:58Z (EV-002) before timing out and triggering try=2, which inserted the same 41200 rows due to switching from MERGE to plain INSERT in load_orders.py (EV-006).
- **Proposed Change (NOT APPLIED):** Revert the plain INSERT statement back to MERGE to ensure idempotency on retries.

## P0 Dependency Trace
- **Upstream Chain:** load_orders, stg_orders
- **Downstream Impact:** fct_orders, revenue_dashboard
- **Causal Paths:** [['load_orders', 'fct_orders', 'revenue_dashboard']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `0`

## Proposed Patch / Action (NOT APPLIED)
```diff
- INSERT INTO fct_orders SELECT * FROM stg_orders
+ MERGE INTO fct_orders USING stg_orders ON order_id
```

## Evidence Citations
- **EV-001** (`logs` / `logs/load_orders#1` @ 2026-12-21T03:00:05Z): try=1 inserting batch 2026-12-20
- **EV-002** (`logs` / `logs/load_orders#2` @ 2026-12-21T03:09:58Z): try=1 committed 41200 rows
- **EV-003** (`logs` / `logs/load_orders#3` @ 2026-12-21T03:10:00Z): try=1 killed: execution_timeout 600s exceeded
- **EV-004** (`logs` / `logs/load_orders#4` @ 2026-12-21T03:15:00Z): try=2 inserting batch 2026-12-20
- **EV-005** (`logs` / `logs/load_orders#5` @ 2026-12-21T03:21:10Z): try=2 success 41200 rows
- **EV-006** (`git_diff` / `git/repo/dags/load_orders.py@commit-1` @ 2026-12-20T14:00:00Z): Commit commit-1 by unknown on repo/dags/load_orders.py: switch MERGE to plain INSERT, add retries
- MERGE INTO fct_orders USING stg_orders ON order_id
+ INSERT INTO fct_orders SELECT * FROM stg_orders
- retries=0
+ retries=2
- **EV-007** (`lineage` / `lineage/dag_topology` @ 2026-12-24T09:13:18.999314Z): stg_orders --[feeds]--> load_orders; load_orders --[feeds]--> fct_orders; fct_orders --[feeds]--> revenue_dashboard
- **EV-008** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-091** (`prior_incident` / `memory/INC-2027-1023-1D14` @ 2026-12-24T09:12:43.324378Z): RootCause=billing_sync_worker: Upstream config in 'billing_sync_worker' triggered GCP Service Degradation or Misconfiguration. Evidence EV-005 (Config snapshot/change for billing_sync_worker (infra/terraform/billing_worker.tfvars)); EV-002 (Metric act | Fix=Restore 'max_worker_concurrency' in infra/terraform/billing_worker.tfvars from '120' back to last known-good value '8' (cited in EV-005). (conf=77%)
- **EV-092** (`prior_incident` / `memory/INC-2027-1021-D174` @ 2026-12-24T09:12:42.010929Z): RootCause=orders_cdc_ingest: Upstream git diff in 'orders_cdc_ingest' triggered Schema or Data-Contract Changes. Evidence EV-003 (Git change a94c21f8 in schemas/orders_v2.avsc: Normalize orders_raw schema: rename currency_code to iso_currency); EV-0 | Fix=Open a PR in data-ingestion-cdc targeting schemas/orders_v2.avsc to revert or make backward-compatible commit a94c21f8 identified in EV-003, then re-run failed downstream DAGs. (conf=85%)
- **EV-093** (`prior_incident` / `memory/INC-2027-1001-36B6` @ 2026-12-24T09:02:19.477394Z): RootCause=billing_sync_worker: Upstream config in 'billing_sync_worker' triggered GCP Service Degradation or Misconfiguration. Evidence EV-005 (Config snapshot/change for billing_sync_worker (infra/terraform/billing_worker.tfvars)); EV-002 (Metric act | Fix=Restore 'max_worker_concurrency' in infra/terraform/billing_worker.tfvars from '120' back to last known-good value '8' (cited in EV-005). (conf=77%)
- **EV-009** (`metrics` / `metrics/load_orders/duration_s#1` @ 2026-12-21T03:10:00Z): duration_s=600 (baseline=380)
- **EV-010** (`metrics` / `metrics/fct_orders/duplicate_keys#2` @ 2026-12-21T04:10:00Z): duplicate_keys=41200 (baseline=0)