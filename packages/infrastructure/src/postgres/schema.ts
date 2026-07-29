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
export const VAULT_SIGNATURE_MIGRATION_ID =
  "009_vault_file_signatures";
export const VAULT_MALWARE_SCAN_MIGRATION_ID =
  "010_vault_malware_scan";
export const VAULT_FORMAT_VALIDATION_MIGRATION_ID =
  "011_vault_format_validation";
export const VAULT_FORMAT_BACKFILL_MIGRATION_ID =
  "012_vault_format_backfill";
export const VAULT_PUBLICATION_MIGRATION_ID =
  "013_vault_publication";
export const MONITORING_RUNS_MIGRATION_ID =
  "014_monitoring_runs";
export const MONITORING_RUN_CONCURRENCY_MIGRATION_ID =
  "015_monitoring_run_concurrency";
export const MONITORING_ALLOWLIST_MIGRATION_ID =
  "016_monitoring_allowlist";
export const MONITORING_RUN_HISTORY_MIGRATION_ID =
  "017_monitoring_run_history";
export const MONITORING_PROVIDER_CALLS_MIGRATION_ID =
  "018_monitoring_provider_calls";
export const MONITORING_PROVIDER_PRICING_MIGRATION_ID =
  "019_monitoring_provider_pricing";
export const MONITORING_PROVIDER_BILLING_MIGRATION_ID =
  "020_monitoring_provider_billing";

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
  detected_content_type text CHECK (
    detected_content_type IS NULL OR
    char_length(detected_content_type) BETWEEN 1 AND 255
  ),
  format_validation_completed_at timestamptz,
  format_validator text CHECK (
    format_validator IS NULL OR
    char_length(format_validator) BETWEEN 1 AND 100
  ),
  malware_scan_completed_at timestamptz,
  malware_scanner text CHECK (
    malware_scanner IS NULL OR char_length(malware_scanner) BETWEEN 1 AND 100
  ),
  malware_threat_name text CHECK (
    malware_threat_name IS NULL OR
    char_length(malware_threat_name) BETWEEN 1 AND 255
  ),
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
    status IN (
      'pending_upload',
      'quarantined',
      'verified',
      'validated',
      'rejected'
    )
  ),
  failure_code text CHECK (
    failure_code IS NULL OR failure_code IN (
      'upload_expired',
      'size_mismatch',
      'content_type_mismatch',
      'checksum_mismatch',
      'file_signature_unrecognized',
      'file_signature_mismatch',
      'malware_detected',
      'file_structure_invalid',
      'polyglot_suspected'
    )
  ),
  expires_at timestamptz NOT NULL,
  received_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT vault_files_malware_scan_result_check CHECK (
    (
      status NOT IN ('verified', 'validated') OR (
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      failure_code <> 'malware_detected' OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        malware_threat_name IS NOT NULL
      )
    )
  ),
  CONSTRAINT vault_files_format_validation_result_check CHECK (
    (
      (
        format_validation_completed_at IS NULL AND
        format_validator IS NULL
      ) OR (
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL
      )
    ) AND (
      status <> 'validated' OR (
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      format_validation_completed_at IS NULL OR
      status = 'validated' OR (
        status = 'rejected' AND
        failure_code IN (
          'file_structure_invalid',
          'polyglot_suspected'
        )
      )
    ) AND (
      failure_code NOT IN (
        'file_structure_invalid',
        'polyglot_suspected'
      ) OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL
      )
    )
  ),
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
  WHERE status IN ('pending_upload', 'quarantined', 'verified');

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

export const VAULT_SIGNATURE_SQL = `
ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS detected_content_type text;

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_detected_content_type_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_detected_content_type_check CHECK (
    detected_content_type IS NULL OR
    char_length(detected_content_type) BETWEEN 1 AND 255
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_failure_code_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_failure_code_check CHECK (
    failure_code IS NULL OR failure_code IN (
      'upload_expired',
      'size_mismatch',
      'content_type_mismatch',
      'checksum_mismatch',
      'file_signature_unrecognized',
      'file_signature_mismatch'
    )
  );
`;

export const VAULT_MALWARE_SCAN_SQL = `
ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS malware_scan_completed_at timestamptz;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS malware_scanner text;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS malware_threat_name text;

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_malware_scanner_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_malware_scanner_check CHECK (
    malware_scanner IS NULL OR
    char_length(malware_scanner) BETWEEN 1 AND 100
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_malware_threat_name_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_malware_threat_name_check CHECK (
    malware_threat_name IS NULL OR
    char_length(malware_threat_name) BETWEEN 1 AND 255
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_status_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_status_check CHECK (
    status IN ('pending_upload', 'quarantined', 'verified', 'rejected')
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_failure_code_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_failure_code_check CHECK (
    failure_code IS NULL OR failure_code IN (
      'upload_expired',
      'size_mismatch',
      'content_type_mismatch',
      'checksum_mismatch',
      'file_signature_unrecognized',
      'file_signature_mismatch',
      'malware_detected'
    )
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_malware_scan_result_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_malware_scan_result_check CHECK (
    (
      status <> 'verified' OR (
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      failure_code <> 'malware_detected' OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        malware_threat_name IS NOT NULL
      )
    )
  );
`;

export const VAULT_FORMAT_VALIDATION_SQL = `
ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS format_validation_completed_at timestamptz;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS format_validator text;

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_format_validator_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_format_validator_check CHECK (
    format_validator IS NULL OR
    char_length(format_validator) BETWEEN 1 AND 100
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_status_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_status_check CHECK (
    status IN (
      'pending_upload',
      'quarantined',
      'verified',
      'validated',
      'rejected'
    )
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_failure_code_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_failure_code_check CHECK (
    failure_code IS NULL OR failure_code IN (
      'upload_expired',
      'size_mismatch',
      'content_type_mismatch',
      'checksum_mismatch',
      'file_signature_unrecognized',
      'file_signature_mismatch',
      'malware_detected',
      'file_structure_invalid',
      'polyglot_suspected'
    )
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_malware_scan_result_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_malware_scan_result_check CHECK (
    (
      status NOT IN ('verified', 'validated') OR (
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      failure_code <> 'malware_detected' OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        malware_threat_name IS NOT NULL
      )
    )
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_format_validation_result_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_format_validation_result_check CHECK (
    (
      (
        format_validation_completed_at IS NULL AND
        format_validator IS NULL
      ) OR (
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL
      )
    ) AND (
      status <> 'validated' OR (
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      format_validation_completed_at IS NULL OR
      status = 'validated' OR (
        status = 'rejected' AND
        failure_code IN (
          'file_structure_invalid',
          'polyglot_suspected'
        )
      )
    ) AND (
      failure_code NOT IN (
        'file_structure_invalid',
        'polyglot_suspected'
      ) OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL
      )
    )
  );

DROP INDEX IF EXISTS vault_files_processing_idx;

CREATE INDEX vault_files_processing_idx
  ON vault_files (status, updated_at ASC)
  WHERE status IN ('pending_upload', 'quarantined', 'verified');
`;

export const VAULT_FORMAT_BACKFILL_SQL = `
CREATE INDEX IF NOT EXISTS outbox_vault_verified_backfill_idx
  ON outbox_events (occurred_at ASC, id ASC)
  WHERE event_type = 'vault.file.verified'
    AND aggregate_type = 'vault_file';
`;

export const VAULT_PUBLICATION_SQL = `
ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS source_stored_at timestamptz;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_object_key text;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_content_type text;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_created_at timestamptz;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_height integer;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_processor text;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_sha256 text;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_size_bytes bigint;

ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS derivative_width integer;

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_status_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_status_check CHECK (
    status IN (
      'pending_upload',
      'quarantined',
      'verified',
      'validated',
      'available',
      'rejected'
    )
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_malware_scan_result_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_malware_scan_result_check CHECK (
    (
      status NOT IN ('verified', 'validated', 'available') OR (
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      failure_code <> 'malware_detected' OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        malware_threat_name IS NOT NULL
      )
    )
  );

ALTER TABLE vault_files
  DROP CONSTRAINT IF EXISTS vault_files_format_validation_result_check;

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_format_validation_result_check CHECK (
    (
      (
        format_validation_completed_at IS NULL AND
        format_validator IS NULL
      ) OR (
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL
      )
    ) AND (
      status NOT IN ('validated', 'available') OR (
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL AND
        failure_code IS NULL
      )
    ) AND (
      format_validation_completed_at IS NULL OR
      status IN ('validated', 'available') OR (
        status = 'rejected' AND
        failure_code IN (
          'file_structure_invalid',
          'polyglot_suspected'
        )
      )
    ) AND (
      failure_code NOT IN (
        'file_structure_invalid',
        'polyglot_suspected'
      ) OR (
        status = 'rejected' AND
        malware_scan_completed_at IS NOT NULL AND
        malware_scanner IS NOT NULL AND
        format_validation_completed_at IS NOT NULL AND
        format_validator IS NOT NULL
      )
    )
  );

ALTER TABLE vault_files
  ADD CONSTRAINT vault_files_publication_result_check CHECK (
    (
      source_stored_at IS NULL OR (
        file_kind = 'source' AND
        object_key LIKE 'source/%' AND
        status IN ('validated', 'available')
      )
    ) AND (
      (
        status <> 'available' AND
        derivative_object_key IS NULL AND
        derivative_content_type IS NULL AND
        derivative_created_at IS NULL AND
        derivative_height IS NULL AND
        derivative_processor IS NULL AND
        derivative_sha256 IS NULL AND
        derivative_size_bytes IS NULL AND
        derivative_width IS NULL
      ) OR (
        status = 'available' AND
        source_stored_at IS NOT NULL AND
        derivative_object_key LIKE 'public/%' AND
        derivative_content_type = 'image/webp' AND
        derivative_created_at IS NOT NULL AND
        derivative_height > 0 AND
        char_length(derivative_processor) BETWEEN 1 AND 100 AND
        derivative_sha256 ~ '^[0-9a-f]{64}$' AND
        derivative_size_bytes > 0 AND
        derivative_width > 0 AND
        failure_code IS NULL
      )
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS vault_files_derivative_object_key_idx
  ON vault_files (derivative_object_key)
  WHERE derivative_object_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS outbox_vault_validated_backfill_idx
  ON outbox_events (occurred_at ASC, id ASC)
  WHERE event_type = 'vault.file.validated'
    AND aggregate_type = 'vault_file';

CREATE OR REPLACE FUNCTION enforce_vault_file_publication_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.source_stored_at IS NOT NULL AND (
    NEW.object_key IS DISTINCT FROM OLD.object_key OR
    NEW.sha256 IS DISTINCT FROM OLD.sha256 OR
    NEW.source_stored_at IS DISTINCT FROM OLD.source_stored_at
  ) THEN
    RAISE EXCEPTION 'vault source publication record is immutable';
  END IF;

  IF OLD.derivative_created_at IS NOT NULL AND (
    NEW.derivative_object_key IS DISTINCT FROM
      OLD.derivative_object_key OR
    NEW.derivative_content_type IS DISTINCT FROM
      OLD.derivative_content_type OR
    NEW.derivative_created_at IS DISTINCT FROM
      OLD.derivative_created_at OR
    NEW.derivative_height IS DISTINCT FROM
      OLD.derivative_height OR
    NEW.derivative_processor IS DISTINCT FROM
      OLD.derivative_processor OR
    NEW.derivative_sha256 IS DISTINCT FROM
      OLD.derivative_sha256 OR
    NEW.derivative_size_bytes IS DISTINCT FROM
      OLD.derivative_size_bytes OR
    NEW.derivative_width IS DISTINCT FROM
      OLD.derivative_width
  ) THEN
    RAISE EXCEPTION 'vault derivative publication record is immutable';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vault_file_publication_immutability
  ON vault_files;

CREATE TRIGGER vault_file_publication_immutability
BEFORE UPDATE ON vault_files
FOR EACH ROW
EXECUTE FUNCTION enforce_vault_file_publication_immutability();
`;

export const MONITORING_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS monitoring_runs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  provider text NOT NULL CHECK (
    char_length(provider) BETWEEN 1 AND 100
  ),
  trigger text NOT NULL CHECK (
    trigger IN (
      'manual',
      'scheduled',
      'vault_file_available',
      'work_activated'
    )
  ),
  idempotency_key text NOT NULL CHECK (
    char_length(idempotency_key) BETWEEN 1 AND 200
  ),
  status text NOT NULL CHECK (
    status IN ('running', 'completed', 'skipped', 'failed')
  ),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (
    attempt_count > 0
  ),
  derivative_file_id text,
  matches_received integer CHECK (
    matches_received IS NULL OR matches_received >= 0
  ),
  recorded integer CHECK (
    recorded IS NULL OR recorded >= 0
  ),
  skip_reason text CHECK (
    skip_reason IS NULL OR skip_reason IN (
      'derivative_unavailable',
      'derivative_unsupported',
      'work_not_active'
    )
  ),
  error_code text CHECK (
    error_code IS NULL OR char_length(error_code) BETWEEN 1 AND 100
  ),
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (
    workspace_id,
    work_id,
    provider,
    idempotency_key
  ),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT monitoring_runs_result_check CHECK (
    (
      status = 'running' AND
      finished_at IS NULL AND
      derivative_file_id IS NULL AND
      matches_received IS NULL AND
      recorded IS NULL AND
      skip_reason IS NULL AND
      error_code IS NULL
    ) OR (
      status = 'completed' AND
      finished_at IS NOT NULL AND
      derivative_file_id IS NOT NULL AND
      matches_received IS NOT NULL AND
      recorded IS NOT NULL AND
      skip_reason IS NULL AND
      error_code IS NULL
    ) OR (
      status = 'skipped' AND
      finished_at IS NOT NULL AND
      derivative_file_id IS NULL AND
      matches_received IS NULL AND
      recorded IS NULL AND
      skip_reason IS NOT NULL AND
      error_code IS NULL
    ) OR (
      status = 'failed' AND
      finished_at IS NOT NULL AND
      derivative_file_id IS NULL AND
      matches_received IS NULL AND
      recorded IS NULL AND
      skip_reason IS NULL AND
      error_code IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS monitoring_runs_work_finished_idx
  ON monitoring_runs (
    workspace_id,
    work_id,
    provider,
    finished_at DESC
  );

CREATE INDEX IF NOT EXISTS monitoring_runs_active_idx
  ON monitoring_runs (provider, updated_at ASC)
  WHERE status IN ('running', 'failed');

ALTER TABLE monitoring_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_runs_workspace_isolation ON monitoring_runs
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;

export const MONITORING_RUN_CONCURRENCY_SQL = `
WITH ranked_running AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY workspace_id, work_id, provider
      ORDER BY updated_at DESC, id DESC
    ) AS position
  FROM monitoring_runs
  WHERE status = 'running'
)
UPDATE monitoring_runs AS run
SET
  status = 'failed',
  error_code = 'superseded_running_claim',
  finished_at = run.updated_at
FROM ranked_running AS ranked
WHERE run.id = ranked.id
  AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS monitoring_runs_single_active_idx
  ON monitoring_runs (workspace_id, work_id, provider)
  WHERE status = 'running';
`;

export const MONITORING_ALLOWLIST_SQL = `
CREATE TABLE IF NOT EXISTS monitoring_allowlist_entries (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text,
  domain text NOT NULL CHECK (
    char_length(domain) BETWEEN 1 AND 253 AND
    domain = lower(domain)
  ),
  include_subdomains boolean NOT NULL DEFAULT false,
  note text CHECK (
    note IS NULL OR char_length(note) BETWEEN 1 AND 2000
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS
  monitoring_allowlist_scope_domain_idx
  ON monitoring_allowlist_entries (
    workspace_id,
    coalesce(work_id, ''),
    domain,
    include_subdomains
  );

CREATE INDEX IF NOT EXISTS monitoring_allowlist_workspace_domain_idx
  ON monitoring_allowlist_entries (
    workspace_id,
    domain,
    work_id
  );

ALTER TABLE monitoring_allowlist_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_allowlist_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_allowlist_workspace_isolation
  ON monitoring_allowlist_entries
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;

export const MONITORING_RUN_HISTORY_SQL = `
CREATE INDEX IF NOT EXISTS monitoring_runs_workspace_started_idx
  ON monitoring_runs (workspace_id, started_at DESC, id DESC);
`;

export const MONITORING_PROVIDER_CALLS_SQL = `
CREATE TABLE IF NOT EXISTS monitoring_provider_calls (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  monitoring_run_id text NOT NULL,
  provider text NOT NULL CHECK (
    char_length(provider) BETWEEN 1 AND 100
  ),
  unit_type text NOT NULL CHECK (
    char_length(unit_type) BETWEEN 1 AND 100
  ),
  requested_units integer NOT NULL CHECK (requested_units > 0),
  status text NOT NULL CHECK (
    status IN ('started', 'succeeded', 'failed')
  ),
  error_code text CHECK (
    error_code IS NULL OR char_length(error_code) BETWEEN 1 AND 100
  ),
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, monitoring_run_id)
    REFERENCES monitoring_runs (workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT monitoring_provider_calls_result_check CHECK (
    (
      status = 'started' AND
      finished_at IS NULL AND
      error_code IS NULL
    ) OR (
      status = 'succeeded' AND
      finished_at IS NOT NULL AND
      error_code IS NULL
    ) OR (
      status = 'failed' AND
      finished_at IS NOT NULL AND
      error_code IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS monitoring_provider_calls_workspace_started_idx
  ON monitoring_provider_calls (
    workspace_id,
    started_at DESC,
    id DESC
  );

CREATE INDEX IF NOT EXISTS monitoring_provider_calls_run_idx
  ON monitoring_provider_calls (
    workspace_id,
    monitoring_run_id,
    started_at ASC
  );

ALTER TABLE monitoring_provider_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_calls_workspace_isolation
  ON monitoring_provider_calls
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;

export const MONITORING_PROVIDER_PRICING_SQL = `
ALTER TABLE monitoring_provider_calls
  ADD COLUMN pricing_version text,
  ADD COLUMN currency text,
  ADD COLUMN unit_price_micros bigint,
  ADD CONSTRAINT monitoring_provider_calls_pricing_check CHECK (
    (
      pricing_version IS NULL AND
      currency IS NULL AND
      unit_price_micros IS NULL
    ) OR (
      pricing_version IS NOT NULL AND
      currency IS NOT NULL AND
      unit_price_micros IS NOT NULL AND
      char_length(pricing_version) BETWEEN 1 AND 100 AND
      currency ~ '^[A-Z]{3}$' AND
      unit_price_micros >= 0
    )
  );
`;

export const MONITORING_PROVIDER_BILLING_SQL = `
CREATE TABLE IF NOT EXISTS monitoring_provider_billing_records (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  monitoring_provider_call_id text NOT NULL,
  status text NOT NULL CHECK (
    status IN ('billed', 'not_billed')
  ),
  provider_reference text CHECK (
    provider_reference IS NULL OR
    char_length(provider_reference) BETWEEN 1 AND 500
  ),
  billable_units integer NOT NULL CHECK (billable_units >= 0),
  amount_micros numeric(30, 0),
  currency text,
  note text CHECK (
    note IS NULL OR char_length(note) BETWEEN 1 AND 2000
  ),
  reconciled_at timestamptz NOT NULL,
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, monitoring_provider_call_id),
  FOREIGN KEY (workspace_id, monitoring_provider_call_id)
    REFERENCES monitoring_provider_calls (workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT monitoring_provider_billing_result_check CHECK (
    (
      status = 'billed' AND
      amount_micros IS NOT NULL AND
      amount_micros >= 0 AND
      currency IS NOT NULL AND
      currency ~ '^[A-Z]{3}$'
    ) OR (
      status = 'not_billed' AND
      billable_units = 0 AND
      amount_micros IS NULL AND
      currency IS NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS
  monitoring_provider_billing_workspace_reconciled_idx
  ON monitoring_provider_billing_records (
    workspace_id,
    reconciled_at DESC,
    id DESC
  );

ALTER TABLE monitoring_provider_billing_records
  ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_billing_records
  FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_billing_workspace_isolation
  ON monitoring_provider_billing_records
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;
