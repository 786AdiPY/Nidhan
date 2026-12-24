# Approval Package — INC-2027-013-B9AA: Dashboard lag 55 minutes

```text
NIRNAY — INCIDENT REPORT  (INC-2027-013-B9AA)

1. INCIDENT DETECTION
   Verdict:        Real incident
   Status:         Confirmed
   Severity:       SEV2
   Failure Domain: Infrastructure

2. ROOT CAUSE
   Probable root cause (69%): Dataflow worker count dropped to 2 due to GCP zone resource exhaustion
     in us-central1-a, causing 55-minute dashboard lag.
   Causal chain:
     What failed: GCP Resource Exhaustion in us-central1-a
     Why: Dataflow workers failed to scale due to a regional resource pool exhaustion, causing a
       backlog in Pub/Sub and subsequent dashboard lag.
     Impact: The realtime_dashboard is experiencing a 55-minute lag, correlated with a spike in
       Pub/Sub oldest unacked message age to 3300s (EV-002) and a reduction in Dataflow workers from
       20 to 2 (EV-001).
   Confidence: 69%
   Observed facts:
     - GCP reported capacity disruption in us-central1 (EV-004).
     - Dataflow failed to create workers due to ZONE_RESOURCE_POOL_EXHAUSTED (EV-003).
     - Dataflow worker count dropped to 2 from a baseline of 20 (EV-001).
     - Pub/Sub oldest unacked message age increased to 3300s (EV-002).
   To confirm next:
     - Check whether the Dataflow job was unable to automatically failover to a different zone
       within the region

3. INVESTIGATION EVIDENCE
   Key supporting evidence:
     - EV-001 [metrics: metrics/dataflow_stream/workers#1] Metric workers on dataflow_stream:
       workers=2 (baseline=20)
     - EV-003 [logs: logs/dataflow_stream#1] [ERROR] dataflow_stream: ZONE_RESOURCE_POOL_EXHAUSTED:
       unable to create workers in us-central1-a
     - EV-002 [metrics: metrics/pubsub_sub/oldest_unacked_age_s#2] Metric oldest_unacked_age_s on
       pubsub_sub: oldest_unacked_age_s=3300 (baseline=30)
   Timeline:
     2027-01-31 14:00:00  dataflow_stream: Git change 0b5e9d14 in README.md: Docs (EV-006)
     2027-02-01 08:00:00  gcp_status: [WARN] gcp_status: Compute Engine capacity disruption reported in us-central1 (EV-004)
     2027-02-01 08:05:00  dataflow_stream: [ERROR] dataflow_stream: ZONE_RESOURCE_POOL_EXHAUSTED: unable to create workers in us-central1… (EV-003)
     2027-02-01 08:30:00  dataflow_stream: Metric workers on dataflow_stream (EV-001)
     2027-02-01 08:30:00  pubsub_sub: Metric oldest_unacked_age_s on pubsub_sub (EV-002)
   Dependency chain: dataflow_stream → realtime_dashboard
   Affected components: dataflow_stream, pubsub_sub, realtime_dashboard
   Surfaced at dataflow_stream; further downstream: realtime_dashboard

4. INVESTIGATION STATUS
   Conclusion: Diagnosed
   Next step: Confirm first (read-only): Check whether the Dataflow job was unable to automatically
     failover to a different zone within the region. If confirmed, then (after human approval):
     Update Dataflow job to use regional endpoints or multi-zone configuration (proposed, NOT
     applied)
   Investigation loops:
     - Loop 1: 5 new evidence item(s); went back for: Missing recent Git diff, configuration
       history, cloud/IAM events, or source data samples to explain trigger
     - Loop 2: 1 new evidence item(s)
   Claims rejected for lacking citations:
     - Symptom manifested on realtime_dashboard: [realtime_dashboard] Dashboard lag 55 minutes

5. PROPOSED REMEDIATION (NOT APPLIED)
   Fix: Update Dataflow job to use regional endpoints or multi-zone configuration
   Change: Modify the Dataflow job configuration to remove specific zone constraints (e.g., us-
     central1-a) and enable regional worker placement to allow the service to provision resources in
     any available zone within the region.
   File/resource: dataflow_job_config.yaml
   Proposed patch:
     - zone: us-central1-a
     + # No zone specified to allow regional placement
   Risk:
     - Changing zone configuration may require a job restart, causing temporary data processing
       interruption.
   Validation:
     - Verify the Dataflow job configuration in the GCP Console.
     - Monitor worker count metrics to ensure they return to the baseline of 20.
     - Observe Pub/Sub oldest_unacked_age_s to confirm it returns to the baseline of 30s.
   Rollback:
     - Revert the configuration change to the previous zone-specific setting if the job fails to
       initialize or exhibits unexpected behavior in other zones.
   Approval status: PENDING_APPROVAL (a human must approve; nothing is applied automatically)
```

**Gate Status:** `PENDING_APPROVAL` | **Auto Execution Allowed:** `False (Human Gate Mandatory)`
**Severity:** `SEV2` | **Failure Class:** GCP Service Degradation or Misconfiguration | **Confidence:** `69%` (`MODERATE_CONFIDENCE`)
**Severity Justification:** Business impact: High (business-facing reporting/revenue/customer table); SLA breach: 0; Downstream spread: 1 component(s), 0 failed run(s). LLM assessment (SEV2): The dashboard lag of 55 minutes indicates a significant impact on real-time data visibility for stakeholders, caused by a confirmed GCP resource exhaustion in us-central1-a.

## One-Screen Executive Summary
- **What Broke (Symptom):** The realtime_dashboard is experiencing a 55-minute lag, correlated with a spike in Pub/Sub oldest unacked message age to 3300s (EV-002) and a reduction in Dataflow workers from 20 to 2 (EV-001).
- **First Affected Component:** `dataflow_stream`
- **Why It Broke (Root Cause):** Likely hypothesis, not yet verified: GCP Compute Engine capacity disruption in us-central1 (EV-004) triggered a ZONE_RESOURCE_POOL_EXHAUSTED error (EV-003) during Dataflow worker scaling, preventing the job from maintaining its required worker count and causing processing throughput to collapse.
- **Proposed Change (NOT APPLIED):** Modify the Dataflow job configuration to remove specific zone constraints (e.g., us-central1-a) and enable regional worker placement to allow the service to provision resources in any available zone within the region.

## P0 Dependency Trace
- **Upstream Chain:** dataflow_stream, pubsub_sub
- **Downstream Impact:** realtime_dashboard
- **Causal Paths:** [['dataflow_stream', 'realtime_dashboard']]

## Guardrail Compliance
- Read-Only Enforced: `True` (Blocked writes: 0)
- Redacted Before External LLM: `True`
- Secrets/PII Redacted: `0` (none)
- Prompt Injections Quarantined: `0`
- Uncited Claims Rejected: `1`

## Proposed Patch / Action (NOT APPLIED)
```diff
- zone: us-central1-a
+ # No zone specified to allow regional placement
```

## Evidence Citations
- **EV-001** (`metrics` / `metrics/dataflow_stream/workers#1` @ 2027-02-01T08:30:00Z): workers=2 (baseline=20)
- **EV-002** (`metrics` / `metrics/pubsub_sub/oldest_unacked_age_s#2` @ 2027-02-01T08:30:00Z): oldest_unacked_age_s=3300 (baseline=30)
- **EV-003** (`logs` / `logs/dataflow_stream#1` @ 2027-02-01T08:05:00Z): ZONE_RESOURCE_POOL_EXHAUSTED: unable to create workers in us-central1-a
- **EV-004** (`logs` / `logs/gcp_status#2` @ 2027-02-01T08:00:00Z): Compute Engine capacity disruption reported in us-central1
- **EV-005** (`lineage` / `lineage/dag_topology` @ 2026-12-24T13:13:02.604871Z): pubsub_sub --[feeds]--> dataflow_stream; dataflow_stream --[feeds]--> realtime_dashboard
- **EV-006** (`git_diff` / `git/data-platform/README.md@0b5e9d14` @ 2027-01-31T14:00:00Z): Commit 0b5e9d14 by unknown on data-platform/README.md: Docs
+ add owner