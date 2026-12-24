# Approval Package — INC-2027-012-CA73: Revenue 38% above finance ledger

```text
NIRNAY — INCIDENT REPORT  (INC-2027-012-CA73)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV2
   Failure Domain: Data pipeline

2. ROOT CAUSE
   Probable root cause (69%): Revenue report inflated by 38% due to join duplication in fct_revenue
     following a code change.
   Causal chain:
     What failed: Join logic change caused row duplication
     Why: The removal of the 'c.is_current' filter in the fct_revenue join logic (EV-006) caused the
       model to join against multiple historical versions of customer records, resulting in a 38%
       increase in row count (EV-001, EV-003) and inflated reven…
     Impact: The revenue_report shows a 38% increase in revenue compared to the finance ledger,
       corresponding to an increase in fct_revenue row counts from 1M to 1.38M.
   Confidence: 69%
   Observed facts:
     - Git commit 41de8b72 removed 'and c.is_current' from the join condition (EV-006).
     - fct_revenue row count increased from 1M baseline to 1.38M (EV-001, EV-003).
     - fct_orders row count remained stable at 1M (EV-002).
   To confirm next:
     - Check whether the dim_customer table contains multiple records per customer_id (e.g., SCD
       Type 2 history)
     - Check whether the join expansion is the sole cause of the 38% revenue discrepancy

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-001 [metrics: metrics/fct_revenue/rows#1] Metric rows on fct_revenue: rows=1380000
       (baseline=1000000)
     - EV-003 [logs: logs/fct_revenue#1] [INFO] fct_revenue: Model built successfully, 1380000 rows
     - EV-006 [git_diff: git/data-platform/models/fct_revenue.sql@41de8b72] Git change 41de8b72 in
       models/fct_revenue.sql: Simplify customer join
   Timeline:
     2027-01-31 14:00:00  fct_revenue: Git change 41de8b72 in models/fct_revenue.sql: Simplify customer join (EV-006)
     2027-02-01 02:00:00  fct_revenue: [INFO] fct_revenue: Model built successfully, 1380000 rows (EV-003)
     2027-02-01 02:05:00  fct_revenue: Metric rows on fct_revenue (EV-001)
     2027-02-01 02:05:00  fct_orders: Metric rows on fct_orders (EV-002)
   Dependency chain: fct_revenue → revenue_report
   Affected components: fct_revenue, revenue_report
   Surfaced at fct_revenue; further downstream: revenue_report

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Confirm first (read-only): Check whether the dim_customer table contains multiple
     records per customer_id (e.g., SCD Type 2 history). If confirmed, then (after human approval):
     Revert join logic change in fct_revenue (proposed, NOT applied)
   Investigation loops:
     - Loop 1: 5 new evidence item(s); went back for: Missing recent Git diff, configuration
       history, cloud/IAM events, or source data samples to explain trigger
     - Loop 2: 1 new evidence item(s)

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Revert join logic change in fct_revenue
   Change: Re-introduce the 'and c.is_current' filter to the join condition to ensure only the
     active customer record is joined, preventing duplication.
   File/resource: models/fct_revenue.sql
   Proposed patch:
     - join dim_customer c on o.customer_id=c.customer_id
     + join dim_customer c on o.customer_id=c.customer_id and c.is_current
   Data reload:
     - Reload or backfill the affected partitions after the fix is deployed (separate step, needs
       approval).
   Risk:
     - Potential for missing revenue if some orders are associated with non-current customer records
       due to data latency or late-arriving dimensions.
   Validation:
     - Run a count of dim_customer records per customer_id to confirm SCD Type 2 presence.
     - Verify row count of fct_revenue returns to 1M baseline after applying the fix.
     - Compare revenue totals against the finance ledger post-fix.
   Rollback:
     - If the fix causes data loss, revert to the current state and implement a more granular join
       filter (e.g., using effective_date ranges) instead of a simple bool…
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV2` | **Failure Class:** Data-Quality or Unexpected Source-Data Conditions | **Confidence:** `69%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: High (business-facing reporting/revenue/customer table); SLA breach: 0; Downstream spread: 2 component(s), 0 failed run(s). LLM assessment (SEV2): A 38% discrepancy in revenue reporting indicates a critical data integrity issue affecting financial reporting and business decision-making, requiring immediate investigation to prevent downstream financial misstatements.

## One-Screen Executive Summary
- **What Broke (Symptom):** The revenue_report shows a 38% increase in revenue compared to the finance ledger, corresponding to an increase in fct_revenue row counts from 1M to 1.38M.
- **First Affected Component:** `fct_revenue`
- **Why It Broke (Root Cause):** Likely hypothesis, not yet verified: The removal of the 'and c.is_current' filter in the fct_revenue join logic (EV-006) causes the model to join against all historical versions of a customer in dim_customer (SCD Type 2), resulting in row duplication for customers with multiple historical records.
- **Proposed Change (NOT APPLIED):** Re-introduce the 'and c.is_current' filter to the join condition to ensure only the active customer record is joined, preventing duplication.

## P0 Dependency Trace
- **Upstream Chain:** fct_revenue, fct_orders, dim_customer
- **Downstream Impact:** revenue_report
- **Causal Paths:** [['fct_revenue', 'revenue_report']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `0`

## Proposed Patch / Action (NOT APPLIED)
```diff
- join dim_customer c on o.customer_id=c.customer_id
+ join dim_customer c on o.customer_id=c.customer_id and c.is_current
```

## Evidence Citations
- **EV-001** (`metrics` / `metrics/fct_revenue/rows#1` @ 2027-02-01T02:05:00Z): rows=1380000 (baseline=1000000)
- **EV-002** (`metrics` / `metrics/fct_orders/rows#2` @ 2027-02-01T02:05:00Z): rows=1000000 (baseline=995000)
- **EV-003** (`logs` / `logs/fct_revenue#1` @ 2027-02-01T02:00:00Z): Model built successfully, 1380000 rows
- **EV-004** (`lineage` / `lineage/dag_topology` @ 2026-12-24T12:42:56.592785Z): fct_orders --[feeds]--> fct_revenue; dim_customer --[feeds]--> fct_revenue; fct_revenue --[feeds]--> revenue_report
- **EV-005** (`prior_incident` / `history/INC-2026-089` @ 2026-12-18T11:20:00Z): Prior incident INC-2026-089 (Schema or Data-Contract Changes): Root cause=Upstream Avro schema bump altered decimal precision without backward compatibility in orders_cdc_ingest.; Fix=Reverted Avro schema PR and added CI schema-registry compatibility gate (approved by SRE).; Outcome=APPROVED
- **EV-006** (`git_diff` / `git/data-platform/models/fct_revenue.sql@41de8b72` @ 2027-01-31T14:00:00Z): Commit 41de8b72 by unknown on data-platform/models/fct_revenue.sql: Simplify customer join
- join dim_customer c on o.customer_id=c.customer_id and c.is_current
+ join dim_customer c on o.customer_id=c.customer_id