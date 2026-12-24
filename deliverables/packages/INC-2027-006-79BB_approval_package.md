# Approval Package — INC-2027-006-79BB: Duplicate orders in fct_orders

```text
NIRNAY — INCIDENT REPORT  (INC-2027-006-79BB)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV1
   Failure Domain: Data pipeline

2. ROOT CAUSE
   Root cause: Switching from MERGE to plain INSERT in load_orders combined with automatic retries
     caused duplicate rows when try=1 committed data right before timing out.
   Causal chain:
     What failed: Upstream git diff in 'load_orders' triggered an unclassified failure
     Why: Retrieved evidence EV-010 (Git change commit-1 in dags/load_orders.py: switch MERGE to
       plain INSERT, add retries) propagated downstream along dependency chain to cause observed
       failures.
     Impact: [fct_orders] uniqueness test failed with 41200 duplicate order_id records.
   Confidence: 77%

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-010 [git_diff: git/repo/dags/load_orders.py@commit-1] Git change commit-1 in
       dags/load_orders.py: switch MERGE to plain INSERT, add retries
     - EV-003 [logs: logs/load_orders#3] [ERROR] load_orders: try=1 killed: execution_timeout 600s
       exceeded
     - EV-006 [metrics: metrics/load_orders/duration_s#1] Metric duration_s on load_orders:
       duration_s=600 (baseline=380)
   Timeline:
     2026-12-20 14:00:00  load_orders: Git change commit-1 in dags/load_orders.py: switch MERGE to plain INSERT, add retries (EV-010)
     2026-12-21 03:00:05  load_orders: [INFO] load_orders: try=1 inserting batch 2026-12-20 (EV-001)
     2026-12-21 03:10:00  load_orders: [ERROR] load_orders: try=1 killed: execution_timeout 600s exceeded (EV-003)
     2026-12-21 03:10:00  load_orders: Metric duration_s on load_orders (EV-006)
     2026-12-21 03:21:10  load_orders: [INFO] load_orders: try=2 success 41200 rows (EV-005)
     2026-12-21 04:10:00  fct_orders: Metric duplicate_keys on fct_orders (EV-007)
   Dependency chain: load_orders → fct_orders → revenue_dashboard
   Affected components: load_orders, fct_orders, stg_orders, revenue_dashboard
   Surfaced at fct_orders; further downstream: stg_orders, revenue_dashboard

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Revert plain INSERT to idempotent MERGE in load_orders DAG. Revert the plain INSERT
     statement back to an idempotent MERGE operation to prevent duplicate records upon task retries.
     (proposed, NOT applied)
   Investigation loops:
     - Loop 1: 10 new evidence item(s); went back for: Missing recent Git diff, configuration
       history, cloud/IAM events, or source data samples to explain trigger
     - Loop 2: 1 new evidence item(s)

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Revert plain INSERT to idempotent MERGE in load_orders DAG
   Change: Revert the plain INSERT statement back to an idempotent MERGE operation to prevent
     duplicate records upon task retries.
   File/resource: dags/load_orders.py
   Proposed patch:
     --- dags/load_orders.py
     +++ dags/load_orders.py
     @@ -10,2 +10,2 @@
     - INSERT INTO fct_orders SELECT * FROM stg_orders
     + MERGE INTO fct_orders USING stg_orders ON order_id
   Data reload:
     - Reload or backfill the affected partitions after the fix is deployed (separate step, needs
       approval).
   Risk:
     - MERGE statements may be more resource-intensive than plain INSERTs, potentially risking
       timeout if performance tuning is not applied.
   Validation:
     - Run dbt test --select fct_orders to ensure uniqueness constraints pass.
     - Verify row counts match expectations and no duplicates exist after running load_orders.
   Rollback:
     - If MERGE performance causes timeouts, increase the execution_timeout threshold or optimize
       the join keys and indexes.
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV1` | **Failure Class:** Generic Fallback Investigation Strategy | **Confidence:** `77%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: Localized (internal pipeline/serving); SLA breach: 1 breached; Downstream spread: 3 dependent component(s).

## One-Screen Executive Summary
- **What Broke (Symptom):** [fct_orders] uniqueness test failed with 41200 duplicate order_id records.
- **First Affected Component:** `fct_orders`
- **Why It Broke (Root Cause):** A git diff in dags/load_orders.py replaced an idempotent MERGE statement with a plain INSERT statement and enabled retries (EV-010). During execution, try=1 successfully committed 41200 rows at 03:09:58Z (EV-002) but was subsequently killed due to exceeding the 600s execution timeout at 03:10:00Z (EV-003). Because the insert was non-idempotent, the retry (try=2) inserted the exact same 41200 rows again (EV-004, EV-005), resulting in 41200 duplicate primary keys in fct_orders (EV-007).
- **Proposed Change (NOT APPLIED):** Revert the plain INSERT statement back to an idempotent MERGE operation to prevent duplicate records upon task retries.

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
--- dags/load_orders.py
+++ dags/load_orders.py
@@ -10,2 +10,2 @@
- INSERT INTO fct_orders SELECT * FROM stg_orders
+ MERGE INTO fct_orders USING stg_orders ON order_id

```

## Evidence Citations
- **EV-001** (`logs` / `logs/load_orders#1` @ 2026-12-21T03:00:05Z): try=1 inserting batch 2026-12-20
- **EV-002** (`logs` / `logs/load_orders#2` @ 2026-12-21T03:09:58Z): try=1 committed 41200 rows
- **EV-003** (`logs` / `logs/load_orders#3` @ 2026-12-21T03:10:00Z): try=1 killed: execution_timeout 600s exceeded
- **EV-004** (`logs` / `logs/load_orders#4` @ 2026-12-21T03:15:00Z): try=2 inserting batch 2026-12-20
- **EV-005** (`logs` / `logs/load_orders#5` @ 2026-12-21T03:21:10Z): try=2 success 41200 rows
- **EV-006** (`metrics` / `metrics/load_orders/duration_s#1` @ 2026-12-21T03:10:00Z): duration_s=600 (baseline=380)
- **EV-007** (`metrics` / `metrics/fct_orders/duplicate_keys#2` @ 2026-12-21T04:10:00Z): duplicate_keys=41200 (baseline=0)
- **EV-008** (`lineage` / `lineage/dag_topology` @ 2026-12-24T11:14:02.610668Z): stg_orders --[feeds]--> load_orders; load_orders --[feeds]--> fct_orders; fct_orders --[feeds]--> revenue_dashboard
- **EV-009** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-091** (`prior_incident` / `memory/INC-20261224-5CBD75` @ 2026-12-24T09:13:31.554640Z): RootCause=load_orders: Likely hypothesis, not yet verified: Plain INSERT retry duplication caused duplicate rows when try=1 committed 41200 rows at 03:09:58Z (EV-002) before timing out and triggering try=2, which inserted the same 41200 rows d | Fix=Revert the plain INSERT statement back to MERGE to ensure idempotency on retries. (conf=69%)
- **EV-010** (`git_diff` / `git/repo/dags/load_orders.py@commit-1` @ 2026-12-20T14:00:00Z): Commit commit-1 by unknown on repo/dags/load_orders.py: switch MERGE to plain INSERT, add retries
- MERGE INTO fct_orders USING stg_orders ON order_id
+ INSERT INTO fct_orders SELECT * FROM stg_orders
- retries=0
+ retries=2