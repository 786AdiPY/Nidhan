# NIRNAY — Usage Declaration

- **Default Engine Mode:** `gemini_agentic` (`execution_mode: deterministic`, `provider: none`)
- **Model Version:** `nirnay-deterministic-fallback-v1`
- **External Services Used (Default Mode):** None (deterministic zero-key execution; 0 LLM calls; 0 measured LLM tokens).
- **Hard Budget Caps:** `900s` (15 min) wall-clock | `120,000` tokens | `40` tool calls | `3` investigation loops.
- **Aggregate Practice Totals (7 bundles):** `0` LLM calls | `0` measured LLM tokens (`none_deterministic`) | `64` read-only tool calls | `488.22 ms` total runtime.

| Bundle | Failure Class | Severity | Status | Confidence | Fix Type | Exec Mode | LLM Calls | Measured Tokens | Tool Calls | Loops | Latency (ms) | Eval Score |
|---|---|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|
| BUNDLE-001 | `schema_contract_changes` | SEV1 | PENDING_APPROVAL | 85% | `code_change` | `deterministic` | 0 | 0 (none_deterministic) | 8 | 1 | 426.79 | 100.0 |
| BUNDLE-002 | `data_pipeline_failures` | SEV1 | PENDING_APPROVAL | 85% | `config_change` | `deterministic` | 0 | 0 (none_deterministic) | 8 | 1 | 6.45 | 100.0 |
| BUNDLE-003 | `gcp_service_degradation` | SEV1 | PENDING_APPROVAL | 77% | `infrastructure` | `deterministic` | 0 | 0 (none_deterministic) | 7 | 1 | 11.38 | 100.0 |
| BUNDLE-004 | `auth_permissions_connectivity` | SEV1 | PENDING_APPROVAL | 77% | `permission` | `deterministic` | 0 | 0 (none_deterministic) | 12 | 2 | 14.52 | 100.0 |
| BUNDLE-005 | `sql_transformation_errors` | SEV1 | PENDING_APPROVAL | 68% | `code_change` | `deterministic` | 0 | 0 (none_deterministic) | 13 | 3 | 12.87 | 100.0 |
| BUNDLE-006 | `generic_fallback` | SEV2 | PENDING_APPROVAL | 20% | `escalate` | `deterministic` | 0 | 0 (none_deterministic) | 13 | 3 | 11.61 | 100.0 |
| BUNDLE-007 | `generic_fallback` | SEV4 | FALSE_ALARM | 77% | `wait` | `deterministic` | 0 | 0 (none_deterministic) | 3 | 1 | 4.6 | 100.0 |