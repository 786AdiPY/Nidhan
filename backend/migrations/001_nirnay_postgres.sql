-- NIRNAY — Shared Persistent Incident Memory Schema (Supabase / PostgreSQL)
-- Domain records are kept strictly isolated from workflow checkpoints.
-- Production infrastructure remains READ-ONLY; writes here target NIRNAY's own investigation memory.

CREATE TABLE IF NOT EXISTS incidents (
    incident_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    severity TEXT NOT NULL,
    failure_class_id TEXT NOT NULL DEFAULT 'unclassified',
    first_affected_component TEXT NOT NULL DEFAULT 'unknown',
    source_bundle_id TEXT,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evidence (
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    evidence_id TEXT NOT NULL,
    source_name TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_ref TEXT NOT NULL,
    source_locator JSONB NOT NULL DEFAULT '{}'::jsonb,
    component TEXT NOT NULL DEFAULT 'unknown',
    event_time TEXT NOT NULL,
    ingested_at TEXT NOT NULL,
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    trust_level TEXT NOT NULL DEFAULT 'untrusted_external_data',
    occurrence_count INTEGER NOT NULL DEFAULT 1,
    prompt_injection_detected BOOLEAN NOT NULL DEFAULT FALSE,
    redacted_count INTEGER NOT NULL DEFAULT 0,
    relevance_score DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (incident_id, evidence_id)
);

CREATE TABLE IF NOT EXISTS evidence_chunks (
    chunk_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    evidence_id TEXT NOT NULL,
    component TEXT NOT NULL DEFAULT 'unknown',
    source_type TEXT NOT NULL,
    content TEXT NOT NULL,
    tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', coalesce(component, '') || ' ' || coalesce(content, ''))) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_chunks_tsv ON evidence_chunks USING GIN (tsv);
CREATE INDEX IF NOT EXISTS idx_evidence_chunks_inc_comp ON evidence_chunks (incident_id, component, source_type);

CREATE TABLE IF NOT EXISTS components (
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    component_name TEXT NOT NULL,
    component_type TEXT NOT NULL DEFAULT 'service',
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (incident_id, component_name)
);

CREATE TABLE IF NOT EXISTS dependencies (
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    upstream TEXT NOT NULL,
    downstream TEXT NOT NULL,
    relationship TEXT NOT NULL DEFAULT 'feeds',
    PRIMARY KEY (incident_id, upstream, downstream, relationship)
);

CREATE TABLE IF NOT EXISTS hypotheses (
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    hypothesis_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    suspected_component TEXT NOT NULL,
    failure_class_id TEXT NOT NULL,
    status TEXT NOT NULL,
    confidence DOUBLE PRECISION NOT NULL,
    challenger_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
    verifier_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at_loop INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (incident_id, hypothesis_id)
);

CREATE TABLE IF NOT EXISTS hypothesis_evidence (
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    hypothesis_id TEXT NOT NULL,
    evidence_id TEXT NOT NULL,
    relation TEXT NOT NULL CHECK (relation IN ('supports', 'contradicts')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (incident_id, hypothesis_id, evidence_id, relation)
);

CREATE TABLE IF NOT EXISTS investigation_state (
    incident_id TEXT PRIMARY KEY REFERENCES incidents(incident_id) ON DELETE CASCADE,
    current_agent TEXT NOT NULL,
    current_loop INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    evidence_coverage DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    missing_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_events (
    event_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    agent TEXT NOT NULL,
    phase TEXT NOT NULL,
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    loop_number INTEGER NOT NULL DEFAULT 1,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rca_reports (
    incident_id TEXT PRIMARY KEY REFERENCES incidents(incident_id) ON DELETE CASCADE,
    root_cause_component TEXT NOT NULL,
    failure_class_id TEXT NOT NULL,
    confidence DOUBLE PRECISION NOT NULL,
    uncertainty_level TEXT NOT NULL,
    report_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS remediation_proposals (
    incident_id TEXT PRIMARY KEY REFERENCES incidents(incident_id) ON DELETE CASCADE,
    fix_type TEXT NOT NULL,
    applied BOOLEAN NOT NULL DEFAULT FALSE CHECK (applied = FALSE),
    proposal_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_records (
    decision_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
    decision TEXT NOT NULL,
    reviewer TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    execution_performed BOOLEAN NOT NULL DEFAULT FALSE CHECK (execution_performed = FALSE),
    timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_records (
    audit_id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL,
    actor TEXT NOT NULL,
    category TEXT NOT NULL,
    action TEXT NOT NULL,
    status TEXT NOT NULL,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    timestamp TEXT NOT NULL
);

-- Logically separate workflow checkpoint storage for durable pause/resume
CREATE TABLE IF NOT EXISTS nirnay_workflow_checkpoints (
    incident_id TEXT PRIMARY KEY REFERENCES incidents(incident_id) ON DELETE CASCADE,
    active_stage TEXT NOT NULL,
    loop_number INTEGER NOT NULL DEFAULT 1,
    state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
