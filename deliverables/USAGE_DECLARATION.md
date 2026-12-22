# Nidhan — Usage Declaration

- **Default Engine Mode:** `deterministic_framework`
- **Model Version:** `nidhan-deterministic-reasoner-v1`
- **External Services Used (Default Mode):** None (deterministic zero-key execution; optional Gemini/OpenAI augmentation passes strictly redacted payloads only when explicitly enabled with an API key).
- **Hard Budget Caps:** `900s` (15 min) wall-clock | `120,000` tokens | `40` tool calls | `3` investigation loops.
- **Aggregate Practice Totals (7 bundles):** `58,390` tokens | `53` read-only tool calls | `96.01 ms` total runtime.

| Bundle | Failure Class | Severity | Status | Confidence | Fix Type | Tokens | Tool Calls | Loops | Latency (ms) | Eval Score |
|---|---|---|---|---:|---|---:|---:|---:|---:|---:|
| BUNDLE-001 | `schema_contract_changes` | SEV1 | PENDING_APPROVAL | 85% | `code_change` | 7,810 | 7 | 1 | 29.01 | 100.0 |
| BUNDLE-002 | `data_pipeline_failures` | SEV1 | PENDING_APPROVAL | 85% | `config_change` | 7,810 | 7 | 1 | 12.83 | 100.0 |
| BUNDLE-003 | `gcp_service_degradation` | SEV1 | PENDING_APPROVAL | 77% | `infrastructure` | 7,360 | 6 | 1 | 11.1 | 100.0 |
| BUNDLE-004 | `auth_permissions_connectivity` | SEV1 | PENDING_APPROVAL | 77% | `permission` | 11,320 | 10 | 2 | 15.03 | 100.0 |
| BUNDLE-005 | `sql_transformation_errors` | SEV1 | PENDING_APPROVAL | 68% | `code_change` | 11,320 | 10 | 2 | 12.89 | 100.0 |
| BUNDLE-006 | `generic_fallback` | SEV2 | PENDING_APPROVAL | 20% | `escalate` | 11,320 | 10 | 2 | 9.04 | 100.0 |
| BUNDLE-007 | `generic_fallback` | SEV4 | FALSE_ALARM | 77% | `wait` | 1,450 | 3 | 1 | 6.11 | 100.0 |