# Approval Package — INC-20261224-889983: Daily sales totals about 20% low, all jobs green

```text
NIRNAY — INCIDENT REPORT  (INC-20261224-889983)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV2
   Failure Domain: Data pipeline

2. ROOT CAUSE
   Probable root cause (74%): Daily sales totals are 21% low due to a timezone serialization change
     dropping offset information in pos_export.
   Causal chain:
     What failed: Timezone serialization change dropping or misaligning exported sales rows
     Why: A recent code change in pos_export modified event_ts serialization from UTC ISO format to
       a local IST string without timezone offset, causing ingestion filtering or timestamp parsing
       discrepancies that result in ~20% fewer rows loaded.
     Impact: [sales_daily_report] sales_daily_report total is 21% below 7-day average.
   Confidence: 74%
   Observed facts:
     - Git diff 7c1de90a changed serialization from UTC isoformat to IST strftime without offset
       (EV-006)
     - pos_export log confirms event_ts written as local time Asia/Kolkata without offset (EV-004)
     - load_sales_daily loaded 78,940 rows against a baseline of 100,000 rows (EV-001)
     - load_sales_daily job ran with SUCCESS status (EV-002, EV-003)
   To confirm next:
     - Check whether the string format change without offset causes downstream consumers or loaders
       to drop or filter out approximately 21% of records due to timezone parsing ambiguities

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-001 [metrics: metrics/load_sales_daily/rows_loaded#1] Metric rows_loaded on
       load_sales_daily: rows_loaded=78940rows (baseline=100000rows)
     - EV-003 [logs: logs/load_sales_daily#1] [INFO] load_sales_daily: Loaded 78940 rows for
       ds=2026-12-19. Status success.
     - EV-006 [git_diff: git/pos-exporter/export/serialize.py@7c1de90a] Git change 7c1de90a in
       export/serialize.py: Serialize event_ts as local time
   Timeline:
     2026-12-18 16:00:00  pos_export: Git change 7c1de90a in export/serialize.py: Serialize event_ts as local time (EV-006)
     2026-12-19 11:00:00  sales_daily_report: Git change 11aa22bb in theme.json: Change chart colours (EV-007)
     2026-12-20 01:30:00  pos_export: [INFO] pos_export: Export complete. event_ts written as local time Asia/Kolkata without offset. (EV-004)
     2026-12-20 02:00:00  load_sales_daily: Pipeline run load_sales_daily (SUCCESS) (EV-002)
     2026-12-20 02:00:40  load_sales_daily: [INFO] load_sales_daily: Loaded 78940 rows for ds=2026-12-19. Status success. (EV-003)
     2026-12-20 02:01:00  load_sales_daily: Metric rows_loaded on load_sales_daily (EV-001)
   Dependency chain: pos_export → load_sales_daily → sales_daily_report
   Affected components: pos_export, load_sales_daily, sales_daily_report
   Surfaced at pos_export; further downstream: load_sales_daily, sales_daily_report

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Confirm first (read-only): Check whether the string format change without offset
     causes downstream consumers or loaders to drop or filter out approximately 21% of records due
     to timezone parsing ambiguities. If confirmed, then (after human approval): Revert timezone
     serialization to UTC ISO format…
   Investigation loops:
     - Loop 1: 8 new evidence item(s); went back for: Missing recent Git diff, configuration
       history, cloud/IAM events, or source data samples to explain trigger
     - Loop 2: 2 new evidence item(s)
   Claims rejected for lacking citations:
     - Symptom manifested on sales_daily_report: [sales_daily_report] sales_daily_report total is
       21% below 7-day average.

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Revert timezone serialization to UTC ISO format with offset
   Change: Revert the commit changing timestamp serialization back to UTC ISO format to include
     proper timezone offset handling for downstream consumers.
   File/resource: export/serialize.py
   Proposed patch:
     --- export/serialize.py
     +++ export/serialize.py
     @@ -1,1 +1,1
     -ts = event.ts.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S')
     +ts = event.ts.astimezone(UTC).isoformat()
   Data reload:
     - Reload or backfill the affected partitions after the fix is deployed (separate step, needs
       approval).
   Risk:
     - Rollback might require backfilling or reprocessing historical records for the affected date
       range.
   Validation:
     - Deploy the serialization fix to staging and verify exported payload contains proper ISO
       offset timestamps.
     - Run a test ingestion via load_sales_daily and confirm rows_loaded matches the 100,000
       baseline.
   Rollback:
     - Keep the previous serialization logic documented and ensure downstream pipelines are
       compatible with ISO format.
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV2` | **Failure Class:** Data-Quality or Unexpected Source-Data Conditions | **Confidence:** `74%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Daily sales totals are 21% below average, impacting core business reporting and financial visibility, but jobs are succeeding without errors.

## One-Screen Executive Summary
- **What Broke (Symptom):** [sales_daily_report] sales_daily_report total is 21% below 7-day average.
- **First Affected Component:** `pos_export`
- **Why It Broke (Root Cause):** Likely (hypothesis, not yet verified): Timezone serialization change in export/serialize.py dropping or misaligning exported sales rows by changing from UTC isoformat to IST strftime without offset.
- **Proposed Change (NOT APPLIED):** Revert the commit changing timestamp serialization back to UTC ISO format to include proper timezone offset handling for downstream consumers.

## P0 Dependency Trace
- **Upstream Chain:** load_sales_daily, pos_export
- **Downstream Impact:** load_sales_daily, sales_daily_report
- **Causal Paths:** [['pos_export', 'load_sales_daily', 'sales_daily_report']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `1`

## Proposed Patch / Action (NOT APPLIED)
```diff
--- export/serialize.py
+++ export/serialize.py
@@ -1,1 +1,1
-ts = event.ts.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S')
+ts = event.ts.astimezone(UTC).isoformat()
```

## Evidence Citations
- **EV-001** (`metrics` / `metrics/load_sales_daily/rows_loaded#1` @ 2026-12-20T02:01:00Z): rows_loaded=78940rows (baseline=100000rows)
- **EV-002** (`metadata` / `execution_history/load_sales_daily/r-55` @ 2026-12-20T02:00:00Z): Run r-55 status=SUCCESS, duration=?s, rows_read=?, rows_written=78940.
- **EV-003** (`logs` / `logs/load_sales_daily#1` @ 2026-12-20T02:00:40Z): Loaded 78940 rows for ds=2026-12-19. Status success.
- **EV-004** (`logs` / `logs/pos_export#2` @ 2026-12-20T01:30:00Z): Export complete. event_ts written as local time Asia/Kolkata without offset.
- **EV-005** (`lineage` / `lineage/dag_topology` @ 2026-12-24T09:12:12.855536Z): pos_export --[feeds]--> load_sales_daily; load_sales_daily --[feeds]--> sales_daily_report
- **EV-091** (`prior_incident` / `memory/INC-2027-1003-D7E6` @ 2026-12-24T09:02:20.638319Z): RootCause=pricing_margin_sql: Upstream git diff in 'pricing_margin_sql' triggered SQL or Transformation Errors. Evidence EV-002 (Git change c71e80b1 in models/pricing_margin_transform.sql: Simplify margin formula removing NULLIF denominator guard); E | Fix=Open a PR in analytics-sql-models targeting models/pricing_margin_transform.sql to revert or make backward-compatible commit c71e80b1 identified in EV-002, then re-run failed downstream DAGs. (conf=68%)
- **EV-092** (`prior_incident` / `memory/INC-2027-998-BD6A` @ 2026-12-24T09:02:17.805286Z): RootCause=pricing_margin_sql: Upstream git diff in 'pricing_margin_sql' triggered SQL or Transformation Errors. Evidence EV-002 (Git change c71e80b1 in models/pricing_margin_transform.sql: Simplify margin formula removing NULLIF denominator guard); E | Fix=Open a PR in analytics-sql-models targeting models/pricing_margin_transform.sql to revert or make backward-compatible commit c71e80b1 identified in EV-002, then re-run failed downstream DAGs. (conf=68%)
- **EV-093** (`prior_incident` / `memory/INC-2027-981-6DA5` @ 2026-12-24T08:56:50.758283Z): RootCause=pricing_margin_sql: Upstream git diff in 'pricing_margin_sql' triggered SQL or Transformation Errors. Evidence EV-002 (Git change c71e80b1 in models/pricing_margin_transform.sql: Simplify margin formula removing NULLIF denominator guard); E | Fix=Open a PR in analytics-sql-models targeting models/pricing_margin_transform.sql to revert or make backward-compatible commit c71e80b1 identified in EV-002, then re-run failed downstream DAGs. (conf=68%)
- **EV-006** (`git_diff` / `git/pos-exporter/export/serialize.py@7c1de90a` @ 2026-12-18T16:00:00Z): Commit 7c1de90a by unknown on pos-exporter/export/serialize.py: Serialize event_ts as local time
- ts = event.ts.astimezone(UTC).isoformat()
+ ts = event.ts.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S')
- **EV-007** (`git_diff` / `git/bi-dashboards/theme.json@11aa22bb` @ 2026-12-19T11:00:00Z): Commit 11aa22bb by unknown on bi-dashboards/theme.json: Change chart colours
- blue
+ teal