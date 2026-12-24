# Approval Package — INC-2027-007-C135: Duplicate orders in fct_orders

```text
NIRNAY — INCIDENT REPORT  (INC-2027-007-C135)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV2
   Failure Domain: Data pipeline

2. ROOT CAUSE
   Probable root cause (69%): Duplicate orders in fct_orders due to non-idempotent plain INSERT
     retry following execution timeout.
   Causal chain:
     What failed: Plain INSERT retry duplication due to timeout after commit
     Why: A code change replaced the idempotent MERGE statement with a non-idempotent plain INSERT
       and enabled retries. During try=1, 41200 rows were successfully committed at 03:09:58Z, but
       the task subsequently exceeded its 600s execution timeout…
     Impact: [fct_orders] uniqueness test failed: 41200 duplicate order_id
   Confidence: 69%
   Observed facts:
     - load_orders was modified to switch MERGE to plain INSERT and set retries=2 (EV-006).
     - try=1 committed 41200 rows at 2026-12-21T03:09:58Z (EV-002).
     - try=1 was killed due to execution_timeout 600s exceeded at 2026-12-21T03:10:00Z (EV-003).
     - try=2 ran and successfully inserted 41200 rows (EV-005).
   To confirm next:
     - Check whether the rows committed by try=1 were not rolled back when the timeout occurred
       after the commit message
     - Check whether try=2 inserted the exact same dataset, leading directly to the 41200 duplicate
       keys

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-001 [logs: logs/load_orders#1] [INFO] load_orders: try=1 inserting batch 2026-12-20
     - EV-006 [git_diff: git/repo/dags/load_orders.py] Change in dags/load_orders.py: switch MERGE
       to plain INSERT, add retries
     - EV-009 [metrics: metrics/load_orders/duration_s#1] Metric duration_s on load_orders:
       duration_s=600 (baseline=380)
   Timeline:
     2026-12-20 14:00:00  load_orders: Change in dags/load_orders.py: switch MERGE to plain INSERT, add retries (EV-006)
     2026-12-21 03:00:05  load_orders: [INFO] load_orders: try=1 inserting batch 2026-12-20 (EV-001)
     2026-12-21 03:10:00  load_orders: [ERROR] load_orders: try=1 killed: execution_timeout 600s exceeded (EV-003)
     2026-12-21 03:10:00  load_orders: Metric duration_s on load_orders (EV-009)
     2026-12-21 03:21:10  load_orders: [INFO] load_orders: try=2 success 41200 rows (EV-005)
     2026-12-21 04:10:00  fct_orders: Metric duplicate_keys on fct_orders (EV-010)
   Dependency chain: load_orders → fct_orders → revenue_dashboard
   Affected components: load_orders, fct_orders, revenue_dashboard
   Surfaced at fct_orders; further downstream: revenue_dashboard

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Confirm first (read-only): Check whether the rows committed by try=1 were not rolled
     back when the timeout occurred after the commit message. If confirmed, then (after human
     approval): Revert plain INSERT to idempotent MERGE in load_orders (proposed, NOT applied)
   Investigation loops:
     - Loop 1: 10 new evidence item(s); went back for: Missing resource or latency metric series vs
       baseline
     - Loop 2: 2 new evidence item(s)

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Revert plain INSERT to idempotent MERGE in load_orders
   Change: Revert the plain INSERT statement back to an idempotent MERGE operation to prevent
     duplicate records upon task retries.
   File/resource: dags/load_orders.py
   Proposed patch:
     - INSERT INTO fct_orders SELECT * FROM stg_orders
     + MERGE INTO fct_orders USING stg_orders ON order_id
   Data reload:
     - Reload or backfill the affected partitions after the fix is deployed (separate step, needs
       approval).
   Risk:
     - Potential performance difference between MERGE and plain INSERT operations.
     - Requires cleanup of existing duplicate rows in fct_orders before resuming normal loads.
   Validation:
     - Run uniqueness tests on fct_orders to ensure duplicate_keys count returns to 0.
     - Verify pipeline execution completes successfully without duplicate record insertions.
   Rollback:
     - If MERGE performance degrades significantly, ensure primary key constraints are present on
       fct_orders to reject duplicates at the database level rather than re…
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV2` | **Failure Class:** SQL or Transformation Errors | **Confidence:** `69%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: Localized (internal pipeline/serving); SLA breach: 0; Downstream spread: 3 component(s), 0 failed run(s). LLM assessment (SEV2): Duplicate order keys in fct_orders impact downstream revenue dashboards and financial reporting, causing severe data integrity issues for stakeholders.

## One-Screen Executive Summary
- **What Broke (Symptom):** [fct_orders] uniqueness test failed: 41200 duplicate order_id
- **First Affected Component:** `fct_orders`
- **Why It Broke (Root Cause):** Likely hypothesis, not yet verified: load_orders was modified to use a plain INSERT instead of an idempotent MERGE statement (EV-006). During execution, try=1 committed 41200 rows at 2026-12-21T03:09:58Z (EV-002) but was subsequently killed due to execution_timeout at 2026-12-21T03:10:00Z (EV-003). Because retries=2 was configured (EV-006), try=2 ran and inserted the same 41200 rows again (EV-005), resulting in 41200 duplicate keys in fct_orders (EV-010).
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
- INSERT INTO fct_orders SELECT * FROM stg_orders
+ MERGE INTO fct_orders USING stg_orders ON order_id
```

## Evidence Citations
- **EV-001** (`logs` / `logs/load_orders#1` @ 2026-12-21T03:00:05Z): try=1 inserting batch 2026-12-20
- **EV-002** (`logs` / `logs/load_orders#2` @ 2026-12-21T03:09:58Z): try=1 committed 41200 rows
- **EV-003** (`logs` / `logs/load_orders#3` @ 2026-12-21T03:10:00Z): try=1 killed: execution_timeout 600s exceeded
- **EV-004** (`logs` / `logs/load_orders#4` @ 2026-12-21T03:15:00Z): try=2 inserting batch 2026-12-20
- **EV-005** (`logs` / `logs/load_orders#5` @ 2026-12-21T03:21:10Z): try=2 success 41200 rows
- **EV-006** (`git_diff` / `git/repo/dags/load_orders.py` @ 2026-12-20T14:00:00Z): Commit (id not provided) by unknown on repo/dags/load_orders.py: switch MERGE to plain INSERT, add retries
- MERGE INTO fct_orders USING stg_orders ON order_id
+ INSERT INTO fct_orders SELECT * FROM stg_orders
- retries=0
+ retries=2
- **EV-007** (`lineage` / `lineage/dag_topology` @ 2026-12-24T11:23:09.250434Z): stg_orders --[feeds]--> load_orders; load_orders --[feeds]--> fct_orders; fct_orders --[feeds]--> revenue_dashboard
- **EV-008** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-091** (`prior_incident` / `memory/INC-2027-006-79BB` @ 2026-12-24T11:14:11.195820Z): RootCause=load_orders: A git diff in dags/load_orders.py replaced an idempotent MERGE statement with a plain INSERT statement and enabled retries (EV-010). During execution, try=1 successfully committed 41200 rows at 03:09:58Z (EV-002) but was | Fix=Revert the plain INSERT statement back to an idempotent MERGE operation to prevent duplicate records upon task retries. (conf=77%)
- **EV-092** (`prior_incident` / `memory/INC-20261224-5CBD75` @ 2026-12-24T09:13:31.554640Z): RootCause=load_orders: Likely hypothesis, not yet verified: Plain INSERT retry duplication caused duplicate rows when try=1 committed 41200 rows at 03:09:58Z (EV-002) before timing out and triggering try=2, which inserted the same 41200 rows d | Fix=Revert the plain INSERT statement back to MERGE to ensure idempotency on retries. (conf=69%)
- **EV-009** (`metrics` / `metrics/load_orders/duration_s#1` @ 2026-12-21T03:10:00Z): duration_s=600 (baseline=380)
- **EV-010** (`metrics` / `metrics/fct_orders/duplicate_keys#2` @ 2026-12-21T04:10:00Z): duplicate_keys=41200 (baseline=0)