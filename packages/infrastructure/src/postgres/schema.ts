export const CORE_SCHEMA_MIGRATION_ID = "001_core_rights_workflow";
export const TIMELINE_SEQUENCE_MIGRATION_ID =
  "002_case_timeline_sequence";
export const TRANSACTIONAL_OUTBOX_MIGRATION_ID =
  "003_transactional_outbox";
export const EVENT_INBOX_MIGRATION_ID = "004_event_inbox";
export const IDENTITY_WORKSPACE_MIGRATION_ID =
  "005_identity_workspace";
export const WORKSPACE_RLS_MIGRATION_ID = "006_workspace_rls";
export const VAULT_FILES_MIGRATION_ID = "007_vault_files";
export const VAULT_FILES_RLS_MIGRATION_ID = "008_vault_files_rls";

export const CORE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS works (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text,
  status text NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS works_workspace_updated_idx
  ON works (workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS detections (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  dedupe_key text NOT NULL,
  provider text NOT NULL,
  provider_result_id text,
  provider_score double precision,
  source_url text NOT NULL,
  image_url text,
  domain text NOT NULL,
  fingerprint text,
  match_type text NOT NULL CHECK (match_type IN ('exact', 'partial', 'similar')),
  review_status text NOT NULL CHECK (
    review_status IN (
      'pending',
      'authorized',
      'needs_review',
      'suspected_infringement',
      'excluded'
    )
  ),
  review_note text,
  reviewed_at timestamptz,
  detected_at timestamptz NOT NULL,
  first_seen_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  occurrence_count integer NOT NULL CHECK (occurrence_count > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, dedupe_key),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS detections_workspace_seen_idx
  ON detections (workspace_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS detections_work_seen_idx
  ON detections (workspace_id, work_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS detections_review_queue_idx
  ON detections (workspace_id, review_status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS rights_cases (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  detection_id text NOT NULL,
  title text NOT NULL,
  subject_url text NOT NULL,
  status text NOT NULL CHECK (
    status IN (
      'new',
      'reviewing',
      'contact_prepared',
      'sent',
      'waiting',
      'resolved',
      'closed_no_action'
    )
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, detection_id),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, detection_id)
    REFERENCES detections (workspace_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS rights_cases_workspace_updated_idx
  ON rights_cases (workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS case_timeline_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('created', 'status_changed')),
  from_status text,
  to_status text NOT NULL,
  note text,
  occurred_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, case_id)
    REFERENCES rights_cases (workspace_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS case_timeline_case_time_idx
  ON case_timeline_events (workspace_id, case_id, occurred_at ASC);
`;

export const TIMELINE_SEQUENCE_SQL = `
ALTER TABLE case_timeline_events
  ADD COLUMN IF NOT EXISTS sequence_number integer;

WITH ranked_events AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY workspace_id, case_id
      ORDER BY occurred_at ASC, id ASC
    ) AS sequence_number
  FROM case_timeline_events
)
UPDATE case_timeline_events AS event
SET sequence_number = ranked.sequence_number
FROM ranked_events AS ranked
WHERE event.id = ranked.id
  AND event.sequence_number IS NULL;

ALTER TABLE case_timeline_events
  ALTER COLUMN sequence_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS case_timeline_case_sequence_idx
  ON case_timeline_events (workspace_id, case_id, sequence_number);
`;

export const TRANSACTIONAL_OUTBOX_SQL = `
CREATE TABLE IF NOT EXISTS outbox_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  aggregate_type text NOT NULL CHECK (
    aggregate_type IN ('work', 'detection', 'case')
  ),
  aggregate_id text NOT NULL,
  event_type text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  claimed_by text,
  claimed_until timestamptz,
  last_error text
);

CREATE INDEX IF NOT EXISTS outbox_pending_idx
  ON outbox_events (available_at ASC, occurred_at ASC, id ASC)
  WHERE published_at IS NULL;

CREATE INDEX IF NOT EXISTS outbox_aggregate_idx
  ON outbox_events (
    workspace_id,
    aggregate_type,
    aggregate_id,
    occurred_at ASC
  );
`;

export const EVENT_INBOX_SQL = `
CREATE TABLE IF NOT EXISTS consumer_event_receipts (
  consumer_name text NOT NULL,
  event_id text NOT NULL,
  workspace_id text NOT NULL,
  event_type text NOT NULL,
  status text NOT NULL CHECK (
    status IN ('processing', 'completed', 'failed')
  ),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  claimed_by text,
  claimed_until timestamptz,
  processed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer_name, event_id)
);

CREATE INDEX IF NOT EXISTS consumer_event_receipts_status_idx
  ON consumer_event_receipts (
    consumer_name,
    status,
    claimed_until
  );
`;

export const IDENTITY_WORKSPACE_SQL = `
CREATE TABLE IF NOT EXISTS workspaces (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_memberships (
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  subject text NOT NULL,
  role text NOT NULL CHECK (
    role IN ('owner', 'admin', 'editor', 'viewer', 'support')
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, subject)
);

CREATE INDEX IF NOT EXISTS workspace_memberships_subject_idx
  ON workspace_memberships (subject, updated_at DESC);
`;

export const WORKSPACE_RLS_SQL = `
ALTER TABLE works ENABLE ROW LEVEL SECURITY;
ALTER TABLE works FORCE ROW LEVEL SECURITY;
CREATE POLICY works_workspace_isolation ON works
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE detections ENABLE ROW LEVEL SECURITY;
ALTER TABLE detections FORCE ROW LEVEL SECURITY;
CREATE POLICY detections_workspace_isolation ON detections
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE rights_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE rights_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY rights_cases_workspace_isolation ON rights_cases
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE case_timeline_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_timeline_events FORCE ROW LEVEL SECURITY;
CREATE POLICY case_timeline_workspace_isolation ON case_timeline_events
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;

export const VAULT_FILES_SQL = `
CREATE TABLE IF NOT EXISTS vault_files (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  file_kind text NOT NULL CHECK (file_kind IN ('source', 'public')),
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  content_type text NOT NULL,
  object_key text NOT NULL UNIQUE,
  expected_size_bytes bigint NOT NULL CHECK (expected_size_bytes > 0),
  actual_size_bytes bigint CHECK (
    actual_size_bytes IS NULL OR actual_size_bytes >= 0
  ),
  client_sha256 text CHECK (
    client_sha256 IS NULL OR client_sha256 ~ '^[0-9a-f]{64}$'
  ),
  sha256 text CHECK (
    sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'
  ),
  status text NOT NULL CHECK (
    status IN ('pending_upload', 'quarantined', 'rejected')
  ),
  failure_code text CHECK (
    failure_code IS NULL OR failure_code IN (
      'upload_expired',
      'size_mismatch',
      'content_type_mismatch',
      'checksum_mismatch'
    )
  ),
  expires_at timestamptz NOT NULL,
  received_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, work_id, version_number),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS vault_files_work_version_idx
  ON vault_files (workspace_id, work_id, version_number ASC);

CREATE INDEX IF NOT EXISTS vault_files_processing_idx
  ON vault_files (status, updated_at ASC)
  WHERE status IN ('pending_upload', 'quarantined');

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN ('work', 'detection', 'case', 'vault_file')
  );
`;

export const VAULT_FILES_RLS_SQL = `
ALTER TABLE vault_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE vault_files FORCE ROW LEVEL SECURITY;
CREATE POLICY vault_files_workspace_isolation ON vault_files
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;
