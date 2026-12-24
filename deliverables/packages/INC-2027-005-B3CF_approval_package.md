# Approval Package — INC-2027-005-B3CF: sales_daily_report total is 21% below 7-day average.

```text
NIRNAY — INCIDENT REPORT  (INC-2027-005-B3CF)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV2
   Failure Domain: Data pipeline

2. ROOT CAUSE
   Root cause: sales_daily_report total is 21% below 7-day average due to a recent timezone
     serialization change in pos_export.
   Causal chain:
     What failed: Upstream git diff in 'pos_export' triggered the observed failure
     Why: Retrieved evidence EV-006 (Git change 7c1de90a in export/serialize.py: Serialize event_ts
       as local time) propagated downstream along dependency chain to cause observed failures.
     Impact: sales_daily_report total is 21% below the 7-day average while upstream jobs report
       success.
   Confidence: 81%

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-006 [git_diff: git/pos-exporter/export/serialize.py@7c1de90a] Git change 7c1de90a in
       export/serialize.py: Serialize event_ts as local time
     - EV-004 [lineage: lineage/dag_topology] Data platform dependency lineage (2 edges)
     - EV-091 [prior_incident: memory/INC-20261224-889983] Memory Recall INC-20261224-889983: Daily
       sales totals about 20% low, all jobs green
   Timeline:
     2026-12-18 16:00:00  pos_export: Git change 7c1de90a in export/serialize.py: Serialize event_ts as local time (EV-006)
     2026-12-19 11:00:00  sales_daily_report: Git change 11aa22bb in theme.json: Change chart colours (EV-007)
     2026-12-20 01:30:00  pos_export: [INFO] pos_export: Export complete. event_ts written as local time Asia/Kolkata without offset. (EV-002)
     2026-12-20 02:00:00  load_sales_daily: Pipeline run load_sales_daily (SUCCESS) (EV-005)
     2026-12-20 02:00:40  load_sales_daily: [INFO] load_sales_daily: Loaded 78940 rows for ds=2026-12-19. Status success. (EV-001)
     2026-12-20 02:01:00  load_sales_daily: Metric rows_loaded on load_sales_daily (EV-003)
   Dependency chain: pos_export → load_sales_daily → sales_daily_report
   Affected components: pos_export, sales_daily_report, load_sales_daily
   Surfaced at sales_daily_report; further downstream: load_sales_daily

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Revert timezone serialization change in pos_export. Revert the commit changing
     timestamp serialization back to UTC ISO format to include proper timezone offset handling for
     downstream consumers. (proposed, NOT applied)
   Investigation loops:
     - Loop 1: 6 new evidence item(s); went back for: Missing recent Git diff, configuration
       history, cloud/IAM events, or source data samples to explain trigger
     - Loop 2: 2 new evidence item(s)
   Claims rejected for lacking citations:
     - Symptom manifested on sales_daily_report: [sales_daily_report] sales_daily_report total is
       21% below 7-day average.

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Revert timezone serialization change in pos_export
   Change: Revert the commit changing timestamp serialization back to UTC ISO format to include
     proper timezone offset handling for downstream consumers.
   File/resource: export/serialize.py
   Proposed patch:
     --- export/serialize.py
     +++ export/serialize.py
     @@ -1,1 +1,1
     - ts = event.ts.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S')
     + ts = event.ts.astimezone(UTC).isoformat()
   Data reload:
     - Reload or backfill the affected partitions after the fix is deployed (separate step, needs
       approval).
   Risk:
     - Downstream consumers relying on local time string format without offset might need
       adjustments if not handled correctly.
   Validation:
     - Run unit tests for pos_export serialization.
     - Verify row counts and daily totals return to baseline in sales_daily_report after the next
       pipeline execution.
   Rollback:
     - Keep the previous local time serialization commit handy in case downstream jobs explicitly
       require IST strings without offset.
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV2` | **Failure Class:** Generic Fallback Investigation Strategy | **Confidence:** `81%` (`HIGH_CONFIDENCE`)
**Severity Justification:** Business impact: Localized (internal pipeline/serving); SLA breach: 0; Downstream spread: 2 component(s), 0 failed run(s).

## One-Screen Executive Summary
- **What Broke (Symptom):** sales_daily_report total is 21% below the 7-day average while upstream jobs report success.
- **First Affected Component:** `sales_daily_report`
- **Why It Broke (Root Cause):** A git commit in pos_export changed timestamp serialization from UTC ISO format to local time (IST) without offset, causing downstream row alignment issues and lower reported totals.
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
- ts = event.ts.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S')
+ ts = event.ts.astimezone(UTC).isoformat()
```

## Evidence Citations
- **EV-001** (`logs` / `logs/load_sales_daily#1` @ 2026-12-20T02:00:40Z): Loaded 78940 rows for ds=2026-12-19. Status success.
- **EV-002** (`logs` / `logs/pos_export#2` @ 2026-12-20T01:30:00Z): Export complete. event_ts written as local time Asia/Kolkata without offset.
- **EV-003** (`metrics` / `metrics/load_sales_daily/rows_loaded#1` @ 2026-12-20T02:01:00Z): rows_loaded=78940rows (baseline=100000rows)
- **EV-004** (`lineage` / `lineage/dag_topology` @ 2026-12-24T10:49:45.991303Z): pos_export --[feeds]--> load_sales_daily; load_sales_daily --[feeds]--> sales_daily_report
- **EV-005** (`metadata` / `execution_history/load_sales_daily/r-55` @ 2026-12-20T02:00:00Z): Run r-55 status=SUCCESS, duration=?s, rows_read=?, rows_written=78940. Run r-55 status=SUCCESS, duration=?s, rows_read=?, rows_written=78940.
- **EV-091** (`prior_incident` / `memory/INC-20261224-889983` @ 2026-12-24T09:12:24.123974Z): RootCause=pos_export: Likely (hypothesis, not yet verified): Timezone serialization change in export/serialize.py dropping or misaligning exported sales rows by changing from UTC isoformat to IST strftime without offset. | Fix=Revert the commit changing timestamp serialization back to UTC ISO format to include proper timezone offset handling for downstream consumers. (conf=74%)
- **EV-006** (`git_diff` / `git/pos-exporter/export/serialize.py@7c1de90a` @ 2026-12-18T16:00:00Z): Commit 7c1de90a by unknown on pos-exporter/export/serialize.py: Serialize event_ts as local time
- ts = event.ts.astimezone(UTC).isoformat()
+ ts = event.ts.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S')
- **EV-007** (`git_diff` / `git/bi-dashboards/theme.json@11aa22bb` @ 2026-12-19T11:00:00Z): Commit 11aa22bb by unknown on bi-dashboards/theme.json: Change chart colours
- blue
+ teal