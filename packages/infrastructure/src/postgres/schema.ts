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
export const LICENSES_MIGRATION_ID = "021_licenses";
export const LICENSE_OUTBOX_MIGRATION_ID =
  "022_license_outbox_aggregate";
export const EVIDENCE_PACKAGES_MIGRATION_ID =
  "023_evidence_packages";
export const CASE_CAPTURES_MIGRATION_ID = "024_case_captures";
export const CASE_EVIDENCE_ATTACHMENTS_MIGRATION_ID =
  "025_case_evidence_attachments";
export const CASE_RESPONSES_MIGRATION_ID = "026_case_responses";
export const LICENSE_DOCUMENTS_MIGRATION_ID = "027_license_documents";
export const WORKSPACE_DELETION_MIGRATION_ID = "028_workspace_deletion";
export const CASE_RESPONSE_DELIVERIES_MIGRATION_ID =
  "029_case_response_deliveries";
export const WORK_PROVENANCE_MIGRATION_ID = "030_work_provenance";
export const WORK_PROVENANCE_REVISION_GUARD_MIGRATION_ID =
  "031_work_provenance_revision_guard";
export const LICENSE_TEMPLATES_MIGRATION_ID = "032_license_templates";
export const NOTIFICATIONS_MIGRATION_ID = "033_notifications";
export const LICENSE_RENEWALS_MIGRATION_ID = "034_license_renewals";
export const LICENSE_ACCEPTANCE_SESSIONS_MIGRATION_ID =
  "035_license_acceptance_sessions";
export const MONITORING_PROVIDER_BILLING_CORRECTIONS_MIGRATION_ID =
  "036_monitoring_provider_billing_corrections";
export const CASE_CAPTURE_TYPES_MIGRATION_ID =
  "037_case_capture_types";
export const MONITORING_PROVIDER_BILLING_IMPORTS_MIGRATION_ID =
  "038_monitoring_provider_billing_imports";
export const WORKSPACE_DELETION_BILLING_SOURCES_MIGRATION_ID =
  "039_workspace_deletion_billing_sources";
export const MONITORING_PROVIDER_BILLING_FETCH_TARGETS_MIGRATION_ID =
  "040_monitoring_provider_billing_fetch_targets";
export const MONITORING_PROVIDER_BILLING_IMPORT_COUNT_GUARD_FIX_MIGRATION_ID =
  "041_monitoring_provider_billing_import_count_guard_fix";
export const LICENSE_SIGNATURE_ENVELOPES_MIGRATION_ID =
  "042_license_signature_envelopes";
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
  updated_at timestamptz NOT NULL CHECK (updated_at >= started_at),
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
  updated_at timestamptz NOT NULL CHECK (updated_at >= started_at),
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

export const LICENSES_SQL = `
CREATE TABLE IF NOT EXISTS licenses (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  buyer_name text NOT NULL CHECK (
    char_length(buyer_name) BETWEEN 1 AND 200
  ),
  buyer_email text CHECK (
    buyer_email IS NULL OR char_length(buyer_email) BETWEEN 3 AND 320
  ),
  external_reference text CHECK (
    external_reference IS NULL OR
    char_length(external_reference) BETWEEN 1 AND 500
  ),
  status text NOT NULL CHECK (
    status IN ('draft', 'issued', 'accepted', 'revoked')
  ),
  terms jsonb NOT NULL CHECK (jsonb_typeof(terms) = 'object'),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  issued_at timestamptz,
  issued_by_subject text,
  accepted_at timestamptz,
  accepted_by_subject text,
  revoked_at timestamptz,
  revoked_by_subject text,
  revocation_reason text CHECK (
    revocation_reason IS NULL OR
    char_length(revocation_reason) BETWEEN 1 AND 2000
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT licenses_valid_period_check CHECK (
    valid_until > valid_from
  ),
  CONSTRAINT licenses_issue_audit_check CHECK (
    (issued_at IS NULL) = (issued_by_subject IS NULL)
  ),
  CONSTRAINT licenses_acceptance_audit_check CHECK (
    (accepted_at IS NULL) = (accepted_by_subject IS NULL)
  ),
  CONSTRAINT licenses_revocation_audit_check CHECK (
    (revoked_at IS NULL) = (revoked_by_subject IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS licenses_workspace_work_updated_idx
  ON licenses (workspace_id, work_id, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS licenses_effective_match_idx
  ON licenses (
    workspace_id,
    work_id,
    valid_from,
    valid_until
  )
  WHERE status = 'accepted';

CREATE TABLE IF NOT EXISTS license_domains (
  workspace_id text NOT NULL,
  license_id text NOT NULL,
  domain text NOT NULL CHECK (
    char_length(domain) BETWEEN 1 AND 253 AND
    domain = lower(domain)
  ),
  include_subdomains boolean NOT NULL DEFAULT false,
  PRIMARY KEY (
    workspace_id,
    license_id,
    domain,
    include_subdomains
  ),
  FOREIGN KEY (workspace_id, license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS license_domains_workspace_domain_idx
  ON license_domains (workspace_id, domain, license_id);

ALTER TABLE licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE licenses FORCE ROW LEVEL SECURITY;
CREATE POLICY licenses_workspace_isolation ON licenses
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE license_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_domains FORCE ROW LEVEL SECURITY;
CREATE POLICY license_domains_workspace_isolation ON license_domains
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );
`;

export const LICENSE_OUTBOX_SQL = `
ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'vault_file',
      'license'
    )
  );
`;

export const EVIDENCE_PACKAGES_SQL = `
CREATE TABLE IF NOT EXISTS evidence_packages (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  work_id text NOT NULL,
  manifest jsonb NOT NULL CHECK (
    jsonb_typeof(manifest) = 'object' AND
    manifest->>'packageId' = id AND
    manifest->>'workspaceId' = workspace_id AND
    manifest->'case'->>'id' = case_id AND
    manifest->'work'->>'id' = work_id AND
    manifest->>'schemaVersion' = '1'
  ),
  manifest_sha256 text NOT NULL CHECK (
    manifest_sha256 ~ '^[0-9a-f]{64}$'
  ),
  signature_algorithm text NOT NULL CHECK (
    signature_algorithm = 'hmac-sha256'
  ),
  signing_key_id text NOT NULL CHECK (
    char_length(signing_key_id) BETWEEN 1 AND 200
  ),
  signature text NOT NULL CHECK (
    signature ~ '^[0-9a-f]{64}$'
  ),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, case_id)
    REFERENCES rights_cases (workspace_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS evidence_packages_case_created_idx
  ON evidence_packages (
    workspace_id,
    case_id,
    created_at DESC,
    id DESC
  );

ALTER TABLE evidence_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_packages FORCE ROW LEVEL SECURITY;
CREATE POLICY evidence_packages_workspace_isolation
  ON evidence_packages
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE OR REPLACE FUNCTION enforce_evidence_package_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'evidence package record is immutable';
END;
$$;

DROP TRIGGER IF EXISTS evidence_package_immutability
  ON evidence_packages;

CREATE TRIGGER evidence_package_immutability
BEFORE UPDATE ON evidence_packages
FOR EACH ROW
EXECUTE FUNCTION enforce_evidence_package_immutability();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'vault_file',
      'license',
      'evidence_package'
    )
  );
`;

export const CASE_CAPTURES_SQL = `
CREATE TABLE IF NOT EXISTS case_captures (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  source_url text NOT NULL CHECK (
    char_length(source_url) BETWEEN 1 AND 4096 AND
    source_url ~ '^https?://'
  ),
  version_number integer NOT NULL CHECK (version_number > 0),
  status text NOT NULL CHECK (
    status IN ('requested', 'captured', 'failed')
  ),
  requested_by_subject text NOT NULL CHECK (
    char_length(requested_by_subject) BETWEEN 1 AND 500
  ),
  requested_at timestamptz NOT NULL,
  final_url text CHECK (
    final_url IS NULL OR (
      char_length(final_url) BETWEEN 1 AND 4096 AND
      final_url ~ '^https?://'
    )
  ),
  http_status integer CHECK (
    http_status IS NULL OR http_status BETWEEN 200 AND 299
  ),
  content_type text CHECK (
    content_type IS NULL OR char_length(content_type) BETWEEN 3 AND 200
  ),
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes > 0),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  object_key text CHECK (
    object_key IS NULL OR char_length(object_key) BETWEEN 1 AND 2000
  ),
  captured_at timestamptz,
  completed_at timestamptz,
  error_code text CHECK (
    error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,100}$'
  ),
  error_message text CHECK (
    error_message IS NULL OR char_length(error_message) BETWEEN 1 AND 1000
  ),
  updated_at timestamptz NOT NULL CHECK (updated_at >= requested_at),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, case_id, source_url, version_number),
  FOREIGN KEY (workspace_id, case_id)
    REFERENCES rights_cases (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (
    (
      status = 'requested' AND
      final_url IS NULL AND http_status IS NULL AND
      content_type IS NULL AND size_bytes IS NULL AND
      sha256 IS NULL AND object_key IS NULL AND
      captured_at IS NULL AND completed_at IS NULL AND
      error_code IS NULL AND error_message IS NULL
    ) OR (
      status = 'captured' AND
      final_url IS NOT NULL AND http_status IS NOT NULL AND
      content_type IS NOT NULL AND size_bytes IS NOT NULL AND
      sha256 IS NOT NULL AND object_key IS NOT NULL AND
      captured_at IS NOT NULL AND completed_at = captured_at AND
      error_code IS NULL AND error_message IS NULL
    ) OR (
      status = 'failed' AND
      final_url IS NULL AND http_status IS NULL AND
      content_type IS NULL AND size_bytes IS NULL AND
      sha256 IS NULL AND object_key IS NULL AND
      captured_at IS NULL AND completed_at IS NOT NULL AND
      error_code IS NOT NULL AND error_message IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS case_captures_case_requested_idx
  ON case_captures (workspace_id, case_id, requested_at DESC, id DESC);

ALTER TABLE case_captures ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_captures FORCE ROW LEVEL SECURITY;
CREATE POLICY case_captures_workspace_isolation
  ON case_captures
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE OR REPLACE FUNCTION enforce_case_capture_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.case_id IS DISTINCT FROM NEW.case_id OR
     OLD.source_url IS DISTINCT FROM NEW.source_url OR
     OLD.version_number IS DISTINCT FROM NEW.version_number OR
     OLD.requested_by_subject IS DISTINCT FROM NEW.requested_by_subject OR
     OLD.requested_at IS DISTINCT FROM NEW.requested_at THEN
    RAISE EXCEPTION 'case capture request metadata is immutable';
  END IF;

  IF OLD.status <> 'requested' OR NEW.status NOT IN ('captured', 'failed') THEN
    RAISE EXCEPTION 'case capture terminal record is immutable';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS case_capture_transition ON case_captures;

CREATE TRIGGER case_capture_transition
BEFORE UPDATE ON case_captures
FOR EACH ROW
EXECUTE FUNCTION enforce_case_capture_transition();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'case_capture',
      'vault_file',
      'license',
      'evidence_package'
    )
  );
`;

export const CASE_EVIDENCE_ATTACHMENTS_SQL = `
CREATE TABLE IF NOT EXISTS case_evidence_attachments (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  note text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 2000),
  content_type text NOT NULL CHECK (char_length(content_type) BETWEEN 3 AND 255),
  detected_content_type text,
  expected_size_bytes bigint NOT NULL CHECK (expected_size_bytes > 0),
  actual_size_bytes bigint CHECK (actual_size_bytes IS NULL OR actual_size_bytes >= 0),
  client_sha256 text NOT NULL CHECK (client_sha256 ~ '^[0-9a-f]{64}$'),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  upload_object_key text NOT NULL CHECK (
    char_length(upload_object_key) BETWEEN 1 AND 2000
  ),
  evidence_object_key text CHECK (
    evidence_object_key IS NULL OR (
      char_length(evidence_object_key) BETWEEN 1 AND 2000 AND
      evidence_object_key LIKE 'case-evidence/%'
    )
  ),
  status text NOT NULL CHECK (
    status IN ('pending_upload', 'quarantined', 'verified', 'available', 'rejected')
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
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  expires_at timestamptz NOT NULL,
  received_at timestamptz,
  malware_scan_completed_at timestamptz,
  malware_scanner text,
  malware_threat_name text,
  format_validation_completed_at timestamptz,
  format_validator text,
  evidence_stored_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, case_id, version_number),
  FOREIGN KEY (workspace_id, case_id)
    REFERENCES rights_cases (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (expires_at > created_at AND updated_at >= created_at),
  CHECK (
    (status = 'pending_upload' AND received_at IS NULL AND sha256 IS NULL AND
      actual_size_bytes IS NULL AND detected_content_type IS NULL AND
      malware_scan_completed_at IS NULL AND format_validation_completed_at IS NULL AND
      evidence_object_key IS NULL AND evidence_stored_at IS NULL AND failure_code IS NULL) OR
    (status = 'quarantined' AND received_at IS NOT NULL AND sha256 IS NOT NULL AND
      actual_size_bytes IS NOT NULL AND detected_content_type IS NOT NULL AND
      malware_scan_completed_at IS NULL AND format_validation_completed_at IS NULL AND
      evidence_object_key IS NULL AND evidence_stored_at IS NULL AND failure_code IS NULL) OR
    (status = 'verified' AND received_at IS NOT NULL AND sha256 IS NOT NULL AND
      actual_size_bytes IS NOT NULL AND detected_content_type IS NOT NULL AND
      malware_scan_completed_at IS NOT NULL AND malware_scanner IS NOT NULL AND
      malware_threat_name IS NULL AND format_validation_completed_at IS NULL AND
      evidence_object_key IS NULL AND evidence_stored_at IS NULL AND failure_code IS NULL) OR
    (status = 'available' AND received_at IS NOT NULL AND sha256 IS NOT NULL AND
      actual_size_bytes IS NOT NULL AND detected_content_type IS NOT NULL AND
      malware_scan_completed_at IS NOT NULL AND malware_scanner IS NOT NULL AND
      malware_threat_name IS NULL AND format_validation_completed_at IS NOT NULL AND
      format_validator IS NOT NULL AND evidence_object_key IS NOT NULL AND
      evidence_stored_at IS NOT NULL AND failure_code IS NULL) OR
    (status = 'rejected' AND failure_code IS NOT NULL AND
      evidence_object_key IS NULL AND evidence_stored_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS case_evidence_attachments_case_version_idx
  ON case_evidence_attachments (
    workspace_id,
    case_id,
    version_number DESC,
    id DESC
  );

ALTER TABLE case_evidence_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_evidence_attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY case_evidence_attachments_workspace_isolation
  ON case_evidence_attachments
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE OR REPLACE FUNCTION enforce_case_evidence_attachment_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.case_id IS DISTINCT FROM NEW.case_id OR
     OLD.version_number IS DISTINCT FROM NEW.version_number OR
     OLD.file_name IS DISTINCT FROM NEW.file_name OR
     OLD.note IS DISTINCT FROM NEW.note OR
     OLD.content_type IS DISTINCT FROM NEW.content_type OR
     OLD.expected_size_bytes IS DISTINCT FROM NEW.expected_size_bytes OR
     OLD.client_sha256 IS DISTINCT FROM NEW.client_sha256 OR
     OLD.upload_object_key IS DISTINCT FROM NEW.upload_object_key OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.expires_at IS DISTINCT FROM NEW.expires_at OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'case evidence attachment request metadata is immutable';
  END IF;

  IF OLD.status <> 'pending_upload' AND (
     OLD.detected_content_type IS DISTINCT FROM NEW.detected_content_type OR
     OLD.actual_size_bytes IS DISTINCT FROM NEW.actual_size_bytes OR
     OLD.sha256 IS DISTINCT FROM NEW.sha256 OR
     OLD.received_at IS DISTINCT FROM NEW.received_at) THEN
    RAISE EXCEPTION 'case evidence attachment inspection is immutable';
  END IF;

  IF OLD.status NOT IN ('pending_upload', 'quarantined') AND (
     OLD.malware_scan_completed_at IS DISTINCT FROM NEW.malware_scan_completed_at OR
     OLD.malware_scanner IS DISTINCT FROM NEW.malware_scanner OR
     OLD.malware_threat_name IS DISTINCT FROM NEW.malware_threat_name) THEN
    RAISE EXCEPTION 'case evidence attachment malware result is immutable';
  END IF;

  IF NOT (
    (OLD.status = 'pending_upload' AND NEW.status IN ('quarantined', 'rejected')) OR
    (OLD.status = 'quarantined' AND NEW.status IN ('verified', 'rejected')) OR
    (OLD.status = 'verified' AND NEW.status IN ('available', 'rejected'))
  ) THEN
    RAISE EXCEPTION 'case evidence attachment transition is invalid or terminal';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS case_evidence_attachment_transition
  ON case_evidence_attachments;

CREATE TRIGGER case_evidence_attachment_transition
BEFORE UPDATE ON case_evidence_attachments
FOR EACH ROW
EXECUTE FUNCTION enforce_case_evidence_attachment_transition();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'case_capture',
      'case_evidence_attachment',
      'vault_file',
      'license',
      'evidence_package'
    )
  );
`;

export const CASE_RESPONSES_SQL = `
CREATE TABLE IF NOT EXISTS case_responses (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  response_type text NOT NULL CHECK (
    response_type IN ('attribution_request', 'license_offer', 'takedown_request')
  ),
  status text NOT NULL CHECK (status IN ('draft', 'approved')),
  current_revision_number integer NOT NULL CHECK (current_revision_number > 0),
  approved_revision_number integer CHECK (
    approved_revision_number IS NULL OR approved_revision_number > 0
  ),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  approved_by_subject text CHECK (
    approved_by_subject IS NULL OR
    char_length(approved_by_subject) BETWEEN 1 AND 500
  ),
  approved_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, case_id)
    REFERENCES rights_cases (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (updated_at >= created_at),
  CHECK (
    (status = 'draft' AND approved_revision_number IS NULL AND
      approved_by_subject IS NULL AND approved_at IS NULL) OR
    (status = 'approved' AND approved_revision_number = current_revision_number AND
      approved_by_subject IS NOT NULL AND approved_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS case_response_revisions (
  workspace_id text NOT NULL,
  response_id text NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  channel text NOT NULL CHECK (channel IN ('email', 'other', 'platform_form')),
  recipient_name text CHECK (
    recipient_name IS NULL OR char_length(recipient_name) BETWEEN 1 AND 300
  ),
  recipient_address text NOT NULL CHECK (
    char_length(recipient_address) BETWEEN 1 AND 500
  ),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 300),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, response_id, revision_number),
  FOREIGN KEY (workspace_id, response_id)
    REFERENCES case_responses (workspace_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS case_responses_case_updated_idx
  ON case_responses (workspace_id, case_id, updated_at DESC, id DESC);

ALTER TABLE case_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY case_responses_workspace_isolation ON case_responses
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE case_response_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_response_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY case_response_revisions_workspace_isolation
  ON case_response_revisions
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE OR REPLACE FUNCTION enforce_case_response_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.case_id IS DISTINCT FROM NEW.case_id OR
     OLD.response_type IS DISTINCT FROM NEW.response_type OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'case response identity is immutable';
  END IF;

  IF NEW.current_revision_number = OLD.current_revision_number + 1 AND
     NEW.status = 'draft' AND
     NEW.approved_revision_number IS NULL AND
     NEW.approved_by_subject IS NULL AND
     NEW.approved_at IS NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'approved' AND
     NEW.current_revision_number = OLD.current_revision_number AND
     NEW.approved_revision_number = NEW.current_revision_number AND
     NEW.approved_by_subject IS NOT NULL AND
     NEW.approved_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'case response transition is invalid';
END;
$$;

DROP TRIGGER IF EXISTS case_response_transition ON case_responses;
CREATE TRIGGER case_response_transition
BEFORE UPDATE ON case_responses
FOR EACH ROW
EXECUTE FUNCTION enforce_case_response_transition();

CREATE OR REPLACE FUNCTION prevent_case_response_revision_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'case response revision is immutable';
END;
$$;

DROP TRIGGER IF EXISTS case_response_revision_immutable
  ON case_response_revisions;
CREATE TRIGGER case_response_revision_immutable
BEFORE UPDATE ON case_response_revisions
FOR EACH ROW
EXECUTE FUNCTION prevent_case_response_revision_update();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'case_capture',
      'case_evidence_attachment',
      'case_response',
      'vault_file',
      'license',
      'evidence_package'
    )
  );
`;

export const LICENSE_DOCUMENTS_SQL = `
CREATE TABLE IF NOT EXISTS license_documents (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  license_id text NOT NULL,
  work_id text NOT NULL,
  license_revision_number integer NOT NULL CHECK (license_revision_number > 0),
  license_snapshot jsonb NOT NULL CHECK (jsonb_typeof(license_snapshot) = 'object'),
  work_snapshot jsonb NOT NULL CHECK (jsonb_typeof(work_snapshot) = 'object'),
  renderer_version text NOT NULL CHECK (char_length(renderer_version) BETWEEN 1 AND 100),
  document_sha256 text NOT NULL CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, license_id, license_revision_number),
  FOREIGN KEY (workspace_id, license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE RESTRICT,
  CHECK ((license_snapshot->>'id') IS NOT DISTINCT FROM license_id),
  CHECK ((license_snapshot->>'workspaceId') IS NOT DISTINCT FROM workspace_id),
  CHECK ((license_snapshot->>'workId') IS NOT DISTINCT FROM work_id),
  CHECK (
    ((license_snapshot->>'revisionNumber')::integer)
      IS NOT DISTINCT FROM license_revision_number
  ),
  CHECK (
    license_snapshot->>'status' IS NOT NULL AND
    license_snapshot->>'status' IN ('issued', 'accepted')
  ),
  CHECK ((work_snapshot->>'id') IS NOT DISTINCT FROM work_id),
  CHECK ((work_snapshot->>'workspaceId') IS NOT DISTINCT FROM workspace_id)
);

CREATE INDEX IF NOT EXISTS license_documents_license_revision_idx
  ON license_documents (
    workspace_id,
    license_id,
    license_revision_number DESC,
    created_at DESC,
    id DESC
  );

ALTER TABLE license_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY license_documents_workspace_isolation ON license_documents
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE OR REPLACE FUNCTION prevent_license_document_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'license document is immutable';
END;
$$;

DROP TRIGGER IF EXISTS license_document_immutable ON license_documents;
CREATE TRIGGER license_document_immutable
BEFORE UPDATE ON license_documents
FOR EACH ROW
EXECUTE FUNCTION prevent_license_document_update();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;

ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'case_capture',
      'case_evidence_attachment',
      'case_response',
      'vault_file',
      'license',
      'license_document',
      'evidence_package'
    )
  );
`;

export const WORKSPACE_DELETION_SQL = `
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'pending_deletion', 'deleted')
  ),
  ADD COLUMN IF NOT EXISTS deletion_request_id text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE workspaces
  DROP CONSTRAINT IF EXISTS workspaces_deletion_state_check;
ALTER TABLE workspaces
  ADD CONSTRAINT workspaces_deletion_state_check CHECK (
    (status = 'active' AND deletion_request_id IS NULL AND deleted_at IS NULL) OR
    (status = 'pending_deletion' AND deletion_request_id IS NOT NULL AND deleted_at IS NULL) OR
    (status = 'deleted' AND deletion_request_id IS NOT NULL AND deleted_at IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS workspace_deletion_requests (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  status text NOT NULL CHECK (
    status IN ('scheduled', 'executing', 'failed', 'completed', 'cancelled')
  ),
  policy_version text NOT NULL CHECK (char_length(policy_version) BETWEEN 1 AND 100),
  requested_by_subject_hash text NOT NULL CHECK (
    requested_by_subject_hash ~ '^[0-9a-f]{64}$'
  ),
  inventory jsonb NOT NULL CHECK (jsonb_typeof(inventory) = 'object'),
  retention_exceptions jsonb NOT NULL CHECK (
    jsonb_typeof(retention_exceptions) = 'array'
  ),
  scheduled_for timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  last_error text CHECK (
    last_error IS NULL OR char_length(last_error) BETWEEN 1 AND 2000
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  CHECK (scheduled_for >= created_at AND updated_at >= created_at),
  CHECK (
    (status = 'scheduled' AND attempts = 0 AND started_at IS NULL AND
      completed_at IS NULL AND cancelled_at IS NULL AND last_error IS NULL) OR
    (status = 'executing' AND attempts > 0 AND started_at IS NOT NULL AND
      completed_at IS NULL AND cancelled_at IS NULL AND last_error IS NULL) OR
    (status = 'failed' AND attempts > 0 AND started_at IS NOT NULL AND
      completed_at IS NULL AND cancelled_at IS NULL AND last_error IS NOT NULL) OR
    (status = 'completed' AND attempts > 0 AND started_at IS NOT NULL AND
      completed_at IS NOT NULL AND cancelled_at IS NULL AND last_error IS NULL) OR
    (status = 'cancelled' AND completed_at IS NULL AND cancelled_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_deletion_active_idx
  ON workspace_deletion_requests (workspace_id)
  WHERE status IN ('scheduled', 'executing', 'failed');

CREATE INDEX IF NOT EXISTS workspace_deletion_due_idx
  ON workspace_deletion_requests (scheduled_for ASC, id ASC)
  WHERE status IN ('scheduled', 'failed');

CREATE TABLE IF NOT EXISTS workspace_deletion_objects (
  workspace_id text NOT NULL,
  request_id text NOT NULL,
  store_kind text NOT NULL CHECK (
    store_kind IN ('vault_source', 'vault_public', 'case_capture', 'case_evidence')
  ),
  object_key text NOT NULL CHECK (char_length(object_key) BETWEEN 1 AND 2000),
  action text NOT NULL CHECK (action IN ('delete', 'retain')),
  retention_reason text CHECK (
    retention_reason IS NULL OR retention_reason IN (
      'accepted_or_issued_license',
      'evidence_package',
      'license_document'
    )
  ),
  status text NOT NULL CHECK (status IN ('pending', 'deleted', 'retained', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text CHECK (
    last_error IS NULL OR char_length(last_error) BETWEEN 1 AND 2000
  ),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, request_id, store_kind, object_key),
  FOREIGN KEY (workspace_id, request_id)
    REFERENCES workspace_deletion_requests (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (
    (action = 'retain' AND status = 'retained' AND retention_reason IS NOT NULL AND
      attempts = 0 AND last_error IS NULL) OR
    (action = 'delete' AND retention_reason IS NULL AND (
      (status = 'pending' AND attempts = 0 AND last_error IS NULL) OR
      (status = 'deleted' AND attempts > 0 AND last_error IS NULL) OR
      (status = 'failed' AND attempts > 0 AND last_error IS NOT NULL)
    ))
  )
);

ALTER TABLE workspace_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_deletion_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_deletion_requests_isolation
  ON workspace_deletion_requests
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE workspace_deletion_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_deletion_objects FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_deletion_objects_isolation
  ON workspace_deletion_objects
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'case_capture',
      'case_evidence_attachment',
      'case_response',
      'vault_file',
      'license',
      'license_document',
      'evidence_package',
      'workspace_deletion'
    )
  );
`;

export const CASE_RESPONSE_DELIVERIES_SQL = `
CREATE TABLE IF NOT EXISTS case_response_deliveries (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  response_id text NOT NULL,
  response_type text NOT NULL CHECK (
    response_type IN ('attribution_request', 'license_offer', 'takedown_request')
  ),
  approved_revision_number integer NOT NULL CHECK (approved_revision_number > 0),
  approved_revision jsonb NOT NULL CHECK (jsonb_typeof(approved_revision) = 'object'),
  approved_by_subject text NOT NULL CHECK (
    char_length(approved_by_subject) BETWEEN 1 AND 500
  ),
  approved_at timestamptz NOT NULL,
  idempotency_key text NOT NULL CHECK (
    char_length(idempotency_key) BETWEEN 1 AND 200
  ),
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  provider_message_id text CHECK (
    provider_message_id IS NULL OR char_length(provider_message_id) BETWEEN 1 AND 500
  ),
  status text NOT NULL CHECK (
    status IN ('sending', 'submitted', 'delivered', 'bounced', 'failed')
  ),
  attempts integer NOT NULL CHECK (attempts > 0),
  submitted_at timestamptz,
  delivered_at timestamptz,
  bounced_at timestamptz,
  failure_code text CHECK (
    failure_code IS NULL OR char_length(failure_code) BETWEEN 1 AND 100
  ),
  failure_message text CHECK (
    failure_message IS NULL OR char_length(failure_message) BETWEEN 1 AND 2000
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, response_id, idempotency_key),
  FOREIGN KEY (workspace_id, case_id)
    REFERENCES rights_cases (workspace_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, response_id)
    REFERENCES case_responses (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (updated_at >= created_at),
  CHECK ((approved_revision->>'revisionNumber')::integer = approved_revision_number),
  CHECK (approved_revision->>'channel' IN ('email', 'other', 'platform_form')),
  CHECK (approved_revision->>'recipientAddress' IS NOT NULL),
  CHECK (approved_revision->>'subject' IS NOT NULL),
  CHECK (approved_revision->>'body' IS NOT NULL),
  CHECK (
    (status = 'sending' AND provider_message_id IS NULL AND submitted_at IS NULL AND
      delivered_at IS NULL AND bounced_at IS NULL AND failure_code IS NULL AND
      failure_message IS NULL) OR
    (status = 'submitted' AND provider_message_id IS NOT NULL AND submitted_at IS NOT NULL AND
      delivered_at IS NULL AND bounced_at IS NULL AND failure_code IS NULL AND
      failure_message IS NULL) OR
    (status = 'delivered' AND provider_message_id IS NOT NULL AND submitted_at IS NOT NULL AND
      delivered_at IS NOT NULL AND bounced_at IS NULL AND failure_code IS NULL) OR
    (status = 'bounced' AND provider_message_id IS NOT NULL AND submitted_at IS NOT NULL AND
      delivered_at IS NULL AND bounced_at IS NOT NULL AND failure_code IS NULL) OR
    (status = 'failed' AND delivered_at IS NULL AND bounced_at IS NULL AND
      failure_code IS NOT NULL AND failure_message IS NOT NULL)
  ),
  CHECK (submitted_at IS NULL OR submitted_at >= created_at),
  CHECK (delivered_at IS NULL OR delivered_at >= submitted_at),
  CHECK (bounced_at IS NULL OR bounced_at >= submitted_at)
);

CREATE INDEX IF NOT EXISTS case_response_deliveries_response_created_idx
  ON case_response_deliveries (
    workspace_id, response_id, created_at DESC, id DESC
  );

CREATE UNIQUE INDEX IF NOT EXISTS case_response_deliveries_provider_message_idx
  ON case_response_deliveries (workspace_id, provider, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS case_response_delivery_provider_events (
  workspace_id text NOT NULL,
  delivery_id text NOT NULL,
  provider_event_id text NOT NULL CHECK (
    char_length(provider_event_id) BETWEEN 1 AND 500
  ),
  status text NOT NULL CHECK (status IN ('delivered', 'bounced', 'failed')),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, delivery_id, provider_event_id),
  FOREIGN KEY (workspace_id, delivery_id)
    REFERENCES case_response_deliveries (workspace_id, id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS case_response_inbound_responses (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  delivery_id text NOT NULL,
  idempotency_key text NOT NULL CHECK (
    char_length(idempotency_key) BETWEEN 1 AND 200
  ),
  channel text NOT NULL CHECK (channel IN ('email', 'other', 'platform_form')),
  sender_name text CHECK (
    sender_name IS NULL OR char_length(sender_name) BETWEEN 1 AND 300
  ),
  sender_address text NOT NULL CHECK (
    char_length(sender_address) BETWEEN 1 AND 500
  ),
  subject text CHECK (subject IS NULL OR char_length(subject) BETWEEN 1 AND 300),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  received_at timestamptz NOT NULL,
  recorded_by_subject text NOT NULL CHECK (
    char_length(recorded_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, delivery_id, idempotency_key),
  FOREIGN KEY (workspace_id, delivery_id)
    REFERENCES case_response_deliveries (workspace_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS case_response_inbound_delivery_received_idx
  ON case_response_inbound_responses (
    workspace_id, delivery_id, received_at ASC, id ASC
  );

ALTER TABLE case_response_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_response_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY case_response_deliveries_workspace_isolation
  ON case_response_deliveries
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE case_response_delivery_provider_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_response_delivery_provider_events FORCE ROW LEVEL SECURITY;
CREATE POLICY case_response_delivery_provider_events_isolation
  ON case_response_delivery_provider_events
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE case_response_inbound_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_response_inbound_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY case_response_inbound_responses_isolation
  ON case_response_inbound_responses
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION enforce_case_response_delivery_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.case_id IS DISTINCT FROM NEW.case_id OR
     OLD.response_id IS DISTINCT FROM NEW.response_id OR
     OLD.response_type IS DISTINCT FROM NEW.response_type OR
     OLD.approved_revision_number IS DISTINCT FROM NEW.approved_revision_number OR
     OLD.approved_revision IS DISTINCT FROM NEW.approved_revision OR
     OLD.approved_by_subject IS DISTINCT FROM NEW.approved_by_subject OR
     OLD.approved_at IS DISTINCT FROM NEW.approved_at OR
     OLD.idempotency_key IS DISTINCT FROM NEW.idempotency_key OR
     OLD.provider IS DISTINCT FROM NEW.provider OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'case response delivery approval snapshot is immutable';
  END IF;

  IF OLD.status = 'failed' AND NEW.status = 'sending' AND
     NEW.attempts = OLD.attempts + 1 AND
     NEW.provider_message_id IS NULL AND NEW.submitted_at IS NULL AND
     NEW.delivered_at IS NULL AND NEW.bounced_at IS NULL AND
     NEW.failure_code IS NULL AND NEW.failure_message IS NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'sending' AND NEW.status IN ('submitted', 'failed') AND
     NEW.attempts = OLD.attempts THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'submitted' AND NEW.status IN ('delivered', 'bounced', 'failed') AND
     NEW.attempts = OLD.attempts THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'case response delivery transition is invalid or terminal';
END;
$$;

DROP TRIGGER IF EXISTS case_response_delivery_transition
  ON case_response_deliveries;
CREATE TRIGGER case_response_delivery_transition
BEFORE UPDATE ON case_response_deliveries
FOR EACH ROW
EXECUTE FUNCTION enforce_case_response_delivery_transition();

CREATE OR REPLACE FUNCTION prevent_case_response_delivery_ledger_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'case response delivery ledger record is immutable';
END;
$$;

DROP TRIGGER IF EXISTS case_response_delivery_provider_event_immutable
  ON case_response_delivery_provider_events;
CREATE TRIGGER case_response_delivery_provider_event_immutable
BEFORE UPDATE ON case_response_delivery_provider_events
FOR EACH ROW
EXECUTE FUNCTION prevent_case_response_delivery_ledger_update();

DROP TRIGGER IF EXISTS case_response_inbound_response_immutable
  ON case_response_inbound_responses;
CREATE TRIGGER case_response_inbound_response_immutable
BEFORE UPDATE ON case_response_inbound_responses
FOR EACH ROW
EXECUTE FUNCTION prevent_case_response_delivery_ledger_update();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work',
      'detection',
      'case',
      'case_capture',
      'case_evidence_attachment',
      'case_response',
      'case_response_delivery',
      'vault_file',
      'license',
      'license_document',
      'evidence_package',
      'workspace_deletion'
    )
  );
`;

export const WORK_PROVENANCE_SQL = `
ALTER TABLE works
  ADD COLUMN IF NOT EXISTS created_by_subject text,
  ADD COLUMN IF NOT EXISTS current_revision_number integer,
  ADD COLUMN IF NOT EXISTS authored_at timestamptz,
  ADD COLUMN IF NOT EXISTS first_published_at timestamptz,
  ADD COLUMN IF NOT EXISTS publication_urls jsonb;

UPDATE works
SET
  created_by_subject = COALESCE(created_by_subject, 'legacy-migration'),
  current_revision_number = COALESCE(current_revision_number, 1),
  publication_urls = COALESCE(publication_urls, '[]'::jsonb)
WHERE created_by_subject IS NULL
   OR current_revision_number IS NULL
   OR publication_urls IS NULL;

ALTER TABLE works
  ALTER COLUMN created_by_subject SET NOT NULL,
  ALTER COLUMN current_revision_number SET NOT NULL,
  ALTER COLUMN publication_urls SET NOT NULL;

ALTER TABLE works
  DROP CONSTRAINT IF EXISTS works_created_by_subject_check,
  DROP CONSTRAINT IF EXISTS works_current_revision_check,
  DROP CONSTRAINT IF EXISTS works_publication_urls_check,
  DROP CONSTRAINT IF EXISTS works_provenance_chronology_check;
ALTER TABLE works
  ADD CONSTRAINT works_created_by_subject_check CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  ADD CONSTRAINT works_current_revision_check CHECK (
    current_revision_number > 0
  ),
  ADD CONSTRAINT works_publication_urls_check CHECK (
    jsonb_typeof(publication_urls) = 'array' AND
    jsonb_array_length(publication_urls) <= 20
  ),
  ADD CONSTRAINT works_provenance_chronology_check CHECK (
    authored_at IS NULL OR first_published_at IS NULL OR
    first_published_at >= authored_at
  );

CREATE TABLE IF NOT EXISTS work_metadata_revisions (
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text CHECK (
    description IS NULL OR char_length(description) BETWEEN 1 AND 2000
  ),
  authored_at timestamptz,
  first_published_at timestamptz,
  publication_urls jsonb NOT NULL CHECK (
    jsonb_typeof(publication_urls) = 'array' AND
    jsonb_array_length(publication_urls) <= 20
  ),
  changed_by_subject text NOT NULL CHECK (
    char_length(changed_by_subject) BETWEEN 1 AND 500
  ),
  changed_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, work_id, revision_number),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (
    authored_at IS NULL OR first_published_at IS NULL OR
    first_published_at >= authored_at
  )
);

INSERT INTO work_metadata_revisions (
  workspace_id, work_id, revision_number, title, description,
  authored_at, first_published_at, publication_urls,
  changed_by_subject, changed_at
)
SELECT
  workspace_id, id, current_revision_number, title, description,
  authored_at, first_published_at, publication_urls,
  created_by_subject, created_at
FROM works
ON CONFLICT (workspace_id, work_id, revision_number) DO NOTHING;

ALTER TABLE work_metadata_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_metadata_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY work_metadata_revisions_workspace_isolation
  ON work_metadata_revisions
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION enforce_work_provenance_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  metadata_changed boolean;
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'work creation provenance is immutable';
  END IF;

  metadata_changed :=
    OLD.title IS DISTINCT FROM NEW.title OR
    OLD.description IS DISTINCT FROM NEW.description OR
    OLD.authored_at IS DISTINCT FROM NEW.authored_at OR
    OLD.first_published_at IS DISTINCT FROM NEW.first_published_at OR
    OLD.publication_urls IS DISTINCT FROM NEW.publication_urls;

  IF metadata_changed AND
     NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
    RAISE EXCEPTION 'work metadata change requires the next revision';
  END IF;
  IF NOT metadata_changed AND
     NEW.current_revision_number <> OLD.current_revision_number THEN
    RAISE EXCEPTION 'work revision cannot advance without metadata changes';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS work_provenance_transition ON works;
CREATE TRIGGER work_provenance_transition
BEFORE UPDATE ON works
FOR EACH ROW
EXECUTE FUNCTION enforce_work_provenance_transition();

CREATE OR REPLACE FUNCTION prevent_work_metadata_revision_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'work metadata revision is immutable';
END;
$$;

DROP TRIGGER IF EXISTS work_metadata_revision_immutable
  ON work_metadata_revisions;
CREATE TRIGGER work_metadata_revision_immutable
BEFORE UPDATE ON work_metadata_revisions
FOR EACH ROW
EXECUTE FUNCTION prevent_work_metadata_revision_update();
`;

export const WORK_PROVENANCE_REVISION_GUARD_SQL = `
CREATE OR REPLACE FUNCTION enforce_work_provenance_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  metadata_changed boolean;
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'work creation provenance is immutable';
  END IF;

  metadata_changed :=
    OLD.title IS DISTINCT FROM NEW.title OR
    OLD.description IS DISTINCT FROM NEW.description OR
    OLD.authored_at IS DISTINCT FROM NEW.authored_at OR
    OLD.first_published_at IS DISTINCT FROM NEW.first_published_at OR
    OLD.publication_urls IS DISTINCT FROM NEW.publication_urls;

  IF metadata_changed AND
     NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
    RAISE EXCEPTION 'work metadata change requires the next revision';
  END IF;
  IF NOT metadata_changed AND
     NEW.current_revision_number <> OLD.current_revision_number THEN
    RAISE EXCEPTION 'work revision cannot advance without metadata changes';
  END IF;
  IF metadata_changed AND NOT EXISTS (
    SELECT 1
    FROM work_metadata_revisions revision
    WHERE revision.workspace_id = NEW.workspace_id
      AND revision.work_id = NEW.id
      AND revision.revision_number = NEW.current_revision_number
      AND revision.title IS NOT DISTINCT FROM NEW.title
      AND revision.description IS NOT DISTINCT FROM NEW.description
      AND revision.authored_at IS NOT DISTINCT FROM NEW.authored_at
      AND revision.first_published_at IS NOT DISTINCT FROM NEW.first_published_at
      AND revision.publication_urls IS NOT DISTINCT FROM NEW.publication_urls
  ) THEN
    RAISE EXCEPTION 'work metadata revision snapshot is missing';
  END IF;
  RETURN NEW;
END;
$$;
`;

export const LICENSE_TEMPLATES_SQL = `
CREATE TABLE IF NOT EXISTS license_templates (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description text CHECK (
    description IS NULL OR char_length(description) BETWEEN 1 AND 2000
  ),
  default_validity_days integer NOT NULL CHECK (
    default_validity_days BETWEEN 1 AND 3650
  ),
  domains jsonb NOT NULL CHECK (
    jsonb_typeof(domains) = 'array' AND jsonb_array_length(domains) <= 100
  ),
  terms jsonb NOT NULL CHECK (jsonb_typeof(terms) = 'object'),
  current_revision_number integer NOT NULL CHECK (
    current_revision_number > 0
  ),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  updated_by_subject text NOT NULL CHECK (
    char_length(updated_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS license_template_revisions (
  workspace_id text NOT NULL,
  template_id text NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description text CHECK (
    description IS NULL OR char_length(description) BETWEEN 1 AND 2000
  ),
  default_validity_days integer NOT NULL CHECK (
    default_validity_days BETWEEN 1 AND 3650
  ),
  domains jsonb NOT NULL CHECK (
    jsonb_typeof(domains) = 'array' AND jsonb_array_length(domains) <= 100
  ),
  terms jsonb NOT NULL CHECK (jsonb_typeof(terms) = 'object'),
  changed_by_subject text NOT NULL CHECK (
    char_length(changed_by_subject) BETWEEN 1 AND 500
  ),
  changed_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, template_id, revision_number),
  FOREIGN KEY (workspace_id, template_id)
    REFERENCES license_templates (workspace_id, id)
    ON DELETE CASCADE
);

ALTER TABLE licenses
  ADD COLUMN IF NOT EXISTS template_id text,
  ADD COLUMN IF NOT EXISTS template_revision_number integer;
ALTER TABLE licenses
  DROP CONSTRAINT IF EXISTS licenses_template_origin_check,
  DROP CONSTRAINT IF EXISTS licenses_template_revision_fk;
ALTER TABLE licenses
  ADD CONSTRAINT licenses_template_origin_check CHECK (
    (template_id IS NULL AND template_revision_number IS NULL) OR
    (template_id IS NOT NULL AND template_revision_number > 0)
  ),
  ADD CONSTRAINT licenses_template_revision_fk
    FOREIGN KEY (workspace_id, template_id, template_revision_number)
    REFERENCES license_template_revisions (
      workspace_id, template_id, revision_number
    )
    ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION prevent_license_template_origin_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.template_id IS DISTINCT FROM NEW.template_id OR
     OLD.template_revision_number IS DISTINCT FROM NEW.template_revision_number THEN
    RAISE EXCEPTION 'license template origin is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER license_template_origin_immutable
BEFORE UPDATE OF template_id, template_revision_number ON licenses
FOR EACH ROW EXECUTE FUNCTION prevent_license_template_origin_update();

CREATE INDEX IF NOT EXISTS license_templates_workspace_updated_idx
  ON license_templates (workspace_id, updated_at DESC, id DESC);

ALTER TABLE license_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY license_templates_workspace_isolation
  ON license_templates
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE license_template_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_template_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY license_template_revisions_workspace_isolation
  ON license_template_revisions
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION enforce_license_template_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  content_changed boolean;
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'license template creation provenance is immutable';
  END IF;
  content_changed :=
    OLD.name IS DISTINCT FROM NEW.name OR
    OLD.description IS DISTINCT FROM NEW.description OR
    OLD.default_validity_days IS DISTINCT FROM NEW.default_validity_days OR
    OLD.domains IS DISTINCT FROM NEW.domains OR
    OLD.terms IS DISTINCT FROM NEW.terms;
  IF content_changed AND
     NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
    RAISE EXCEPTION 'license template change requires the next revision';
  END IF;
  IF NOT content_changed AND
     NEW.current_revision_number <> OLD.current_revision_number THEN
    RAISE EXCEPTION 'license template revision cannot advance without changes';
  END IF;
  IF content_changed AND NOT EXISTS (
    SELECT 1 FROM license_template_revisions revision
    WHERE revision.workspace_id = NEW.workspace_id
      AND revision.template_id = NEW.id
      AND revision.revision_number = NEW.current_revision_number
      AND revision.name IS NOT DISTINCT FROM NEW.name
      AND revision.description IS NOT DISTINCT FROM NEW.description
      AND revision.default_validity_days = NEW.default_validity_days
      AND revision.domains IS NOT DISTINCT FROM NEW.domains
      AND revision.terms IS NOT DISTINCT FROM NEW.terms
  ) THEN
    RAISE EXCEPTION 'license template revision snapshot is missing';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER license_template_transition
BEFORE UPDATE ON license_templates
FOR EACH ROW EXECUTE FUNCTION enforce_license_template_transition();

CREATE OR REPLACE FUNCTION prevent_license_template_revision_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'license template revision is immutable';
END;
$$;
CREATE TRIGGER license_template_revision_immutable
BEFORE UPDATE ON license_template_revisions
FOR EACH ROW EXECUTE FUNCTION prevent_license_template_revision_update();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work', 'detection', 'case', 'case_capture',
      'case_evidence_attachment', 'case_response',
      'case_response_delivery', 'vault_file', 'license',
      'license_document', 'license_template', 'evidence_package',
      'workspace_deletion'
    )
  );
`;

export const NOTIFICATIONS_SQL = `
CREATE TABLE IF NOT EXISTS notification_preferences (
  workspace_id text NOT NULL,
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 500),
  email text CHECK (
    email IS NULL OR char_length(email) BETWEEN 3 AND 320
  ),
  license_expiry_in_app boolean NOT NULL DEFAULT true,
  license_expiry_email boolean NOT NULL DEFAULT false,
  license_expiry_lead_days integer NOT NULL DEFAULT 14 CHECK (
    license_expiry_lead_days BETWEEN 1 AND 90
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, subject),
  CHECK (NOT license_expiry_email OR email IS NOT NULL),
  CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  recipient_subject text NOT NULL CHECK (
    char_length(recipient_subject) BETWEEN 1 AND 500
  ),
  type text NOT NULL CHECK (type IN ('license_expiring')),
  license_id text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  dedupe_key text NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 700),
  valid_until timestamptz NOT NULL,
  occurred_at timestamptz NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, dedupe_key),
  FOREIGN KEY (workspace_id, license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (read_at IS NULL OR read_at >= created_at)
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  notification_id text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('in_app', 'email')),
  recipient_address text CHECK (
    recipient_address IS NULL OR char_length(recipient_address) BETWEEN 3 AND 320
  ),
  provider text CHECK (
    provider IS NULL OR char_length(provider) BETWEEN 1 AND 100
  ),
  provider_message_id text CHECK (
    provider_message_id IS NULL OR char_length(provider_message_id) BETWEEN 1 AND 500
  ),
  status text NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL,
  claimed_by text,
  claimed_until timestamptz,
  sent_at timestamptz,
  last_error text CHECK (
    last_error IS NULL OR char_length(last_error) BETWEEN 1 AND 2000
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, notification_id, channel),
  FOREIGN KEY (workspace_id, notification_id)
    REFERENCES notifications (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (
    (channel = 'in_app' AND recipient_address IS NULL AND status = 'sent') OR
    (channel = 'email' AND recipient_address IS NOT NULL)
  ),
  CHECK (
    (status = 'sent' AND sent_at IS NOT NULL AND provider IS NOT NULL) OR
    (status <> 'sent' AND sent_at IS NULL)
  ),
  CHECK (sent_at IS NULL OR sent_at >= created_at),
  CHECK (
    (claimed_by IS NULL AND claimed_until IS NULL) OR
    (claimed_by IS NOT NULL AND claimed_until IS NOT NULL)
  ),
  CHECK (updated_at >= created_at)
);

CREATE INDEX IF NOT EXISTS notifications_recipient_occurred_idx
  ON notifications (
    workspace_id, recipient_subject, occurred_at DESC, id DESC
  );
CREATE INDEX IF NOT EXISTS notifications_license_expiry_idx
  ON notifications (workspace_id, license_id, type, valid_until);
CREATE INDEX IF NOT EXISTS notification_deliveries_due_idx
  ON notification_deliveries (
    workspace_id, status, available_at, created_at, id
  ) WHERE channel = 'email' AND status IN ('pending', 'failed');

ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_preferences_workspace_isolation
  ON notification_preferences
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notifications_workspace_isolation
  ON notifications
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_deliveries_workspace_isolation
  ON notification_deliveries
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION enforce_notification_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.recipient_subject IS DISTINCT FROM NEW.recipient_subject OR
     OLD.type IS DISTINCT FROM NEW.type OR
     OLD.license_id IS DISTINCT FROM NEW.license_id OR
     OLD.title IS DISTINCT FROM NEW.title OR
     OLD.body IS DISTINCT FROM NEW.body OR
     OLD.dedupe_key IS DISTINCT FROM NEW.dedupe_key OR
     OLD.valid_until IS DISTINCT FROM NEW.valid_until OR
     OLD.occurred_at IS DISTINCT FROM NEW.occurred_at OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'notification content is immutable';
  END IF;
  IF OLD.read_at IS NOT NULL AND OLD.read_at IS DISTINCT FROM NEW.read_at THEN
    RAISE EXCEPTION 'notification read timestamp is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notification_transition
BEFORE UPDATE ON notifications
FOR EACH ROW EXECUTE FUNCTION enforce_notification_transition();

CREATE OR REPLACE FUNCTION enforce_notification_delivery_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.notification_id IS DISTINCT FROM NEW.notification_id OR
     OLD.channel IS DISTINCT FROM NEW.channel OR
     OLD.recipient_address IS DISTINCT FROM NEW.recipient_address OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'notification delivery identity is immutable';
  END IF;
  IF NEW.attempts < OLD.attempts THEN
    RAISE EXCEPTION 'notification delivery attempts cannot decrease';
  END IF;
  IF OLD.status = 'sent' AND (
     OLD.provider IS DISTINCT FROM NEW.provider OR
     OLD.provider_message_id IS DISTINCT FROM NEW.provider_message_id OR
     OLD.status IS DISTINCT FROM NEW.status OR
     OLD.attempts IS DISTINCT FROM NEW.attempts OR
     OLD.available_at IS DISTINCT FROM NEW.available_at OR
     OLD.claimed_by IS DISTINCT FROM NEW.claimed_by OR
     OLD.claimed_until IS DISTINCT FROM NEW.claimed_until OR
     OLD.sent_at IS DISTINCT FROM NEW.sent_at OR
     OLD.last_error IS DISTINCT FROM NEW.last_error OR
     OLD.updated_at IS DISTINCT FROM NEW.updated_at
  ) THEN
    RAISE EXCEPTION 'sent notification delivery is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notification_delivery_transition
BEFORE UPDATE ON notification_deliveries
FOR EACH ROW EXECUTE FUNCTION enforce_notification_delivery_transition();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'work', 'detection', 'case', 'case_capture',
      'case_evidence_attachment', 'case_response',
      'case_response_delivery', 'vault_file', 'license',
      'license_document', 'license_template', 'notification',
      'evidence_package', 'workspace_deletion'
    )
  );
`;

export const LICENSE_RENEWALS_SQL = `
ALTER TABLE licenses
  ADD COLUMN IF NOT EXISTS renewed_from_license_id text,
  ADD COLUMN IF NOT EXISTS renewal_root_license_id text;

UPDATE licenses
SET renewal_root_license_id = id
WHERE renewal_root_license_id IS NULL;

ALTER TABLE licenses
  ALTER COLUMN renewal_root_license_id SET NOT NULL,
  DROP CONSTRAINT IF EXISTS licenses_renewed_from_fk,
  DROP CONSTRAINT IF EXISTS licenses_renewal_root_fk,
  DROP CONSTRAINT IF EXISTS licenses_renewal_shape_check,
  DROP CONSTRAINT IF EXISTS licenses_renewal_revision_unique;
ALTER TABLE licenses
  ADD CONSTRAINT licenses_renewed_from_fk
    FOREIGN KEY (workspace_id, renewed_from_license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE CASCADE,
  ADD CONSTRAINT licenses_renewal_root_fk
    FOREIGN KEY (workspace_id, renewal_root_license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE CASCADE,
  ADD CONSTRAINT licenses_renewal_shape_check CHECK (
    (revision_number = 1 AND renewed_from_license_id IS NULL
      AND renewal_root_license_id = id) OR
    (revision_number > 1 AND renewed_from_license_id IS NOT NULL)
  ),
  ADD CONSTRAINT licenses_renewal_revision_unique UNIQUE (
    workspace_id, renewal_root_license_id, revision_number
  );

CREATE INDEX IF NOT EXISTS licenses_renewal_chain_idx
  ON licenses (workspace_id, renewal_root_license_id, revision_number);

CREATE OR REPLACE FUNCTION enforce_license_renewal_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  predecessor_root text;
  predecessor_revision integer;
  predecessor_work text;
BEGIN
  IF NEW.revision_number = 1 THEN RETURN NEW; END IF;
  SELECT renewal_root_license_id, revision_number, work_id
  INTO predecessor_root, predecessor_revision, predecessor_work
  FROM licenses
  WHERE workspace_id = NEW.workspace_id
    AND id = NEW.renewed_from_license_id;
  IF predecessor_root IS NULL OR
     predecessor_root IS DISTINCT FROM NEW.renewal_root_license_id OR
     predecessor_revision + 1 <> NEW.revision_number OR
     predecessor_work IS DISTINCT FROM NEW.work_id THEN
    RAISE EXCEPTION 'license renewal predecessor is invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER license_renewal_insert
BEFORE INSERT ON licenses
FOR EACH ROW EXECUTE FUNCTION enforce_license_renewal_insert();

CREATE OR REPLACE FUNCTION prevent_license_renewal_identity_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.renewed_from_license_id IS DISTINCT FROM NEW.renewed_from_license_id OR
     OLD.renewal_root_license_id IS DISTINCT FROM NEW.renewal_root_license_id OR
     OLD.revision_number IS DISTINCT FROM NEW.revision_number THEN
    RAISE EXCEPTION 'license renewal identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER license_renewal_identity_immutable
BEFORE UPDATE OF renewed_from_license_id, renewal_root_license_id,
  revision_number ON licenses
FOR EACH ROW EXECUTE FUNCTION prevent_license_renewal_identity_update();
`;

export const LICENSE_ACCEPTANCE_SESSIONS_SQL = `
CREATE TABLE IF NOT EXISTS license_acceptance_sessions (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  license_id text NOT NULL,
  license_revision_number integer NOT NULL CHECK (license_revision_number > 0),
  buyer_email text NOT NULL CHECK (char_length(buyer_email) BETWEEN 3 AND 320),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  license_snapshot jsonb NOT NULL CHECK (jsonb_typeof(license_snapshot) = 'object'),
  license_snapshot_sha256 text NOT NULL CHECK (
    license_snapshot_sha256 ~ '^[0-9a-f]{64}$'
  ),
  work_title text NOT NULL CHECK (char_length(work_title) BETWEEN 1 AND 200),
  consent_version text NOT NULL CHECK (
    consent_version = 'artist-guild-license-clickwrap-v1'
  ),
  consent_text text NOT NULL CHECK (char_length(consent_text) BETWEEN 1 AND 2000),
  signature_method text NOT NULL CHECK (signature_method = 'clickwrap'),
  status text NOT NULL CHECK (
    status IN ('pending', 'accepted', 'cancelled', 'expired')
  ),
  expires_at timestamptz NOT NULL,
  acceptance_evidence_sha256 text CHECK (
    acceptance_evidence_sha256 IS NULL OR
    acceptance_evidence_sha256 ~ '^[0-9a-f]{64}$'
  ),
  accepted_at timestamptz,
  accepted_by_name text CHECK (
    accepted_by_name IS NULL OR char_length(accepted_by_name) BETWEEN 1 AND 200
  ),
  accepted_by_email text CHECK (
    accepted_by_email IS NULL OR char_length(accepted_by_email) BETWEEN 3 AND 320
  ),
  accepted_client_ip text CHECK (
    accepted_client_ip IS NULL OR char_length(accepted_client_ip) BETWEEN 1 AND 64
  ),
  accepted_user_agent text CHECK (
    accepted_user_agent IS NULL OR char_length(accepted_user_agent) BETWEEN 1 AND 500
  ),
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (expires_at > created_at),
  CHECK (updated_at >= created_at),
  CHECK ((license_snapshot->>'id') = license_id),
  CHECK ((license_snapshot->>'workspaceId') = workspace_id),
  CHECK ((license_snapshot->>'revisionNumber')::integer = license_revision_number),
  CHECK ((license_snapshot->>'status') = 'issued'),
  CHECK ((license_snapshot->>'buyerEmail') = buyer_email),
  CHECK (
    (status = 'accepted' AND acceptance_evidence_sha256 IS NOT NULL AND
      accepted_at IS NOT NULL AND accepted_at >= created_at AND
      accepted_at < expires_at AND accepted_by_name IS NOT NULL AND
      accepted_by_email = buyer_email AND accepted_client_ip IS NOT NULL AND
      accepted_user_agent IS NOT NULL) OR
    (status <> 'accepted' AND acceptance_evidence_sha256 IS NULL AND
      accepted_at IS NULL AND accepted_by_name IS NULL AND
      accepted_by_email IS NULL AND accepted_client_ip IS NULL AND
      accepted_user_agent IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS license_acceptance_sessions_active_idx
  ON license_acceptance_sessions (
    workspace_id, license_id, license_revision_number
  ) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS license_acceptance_sessions_license_created_idx
  ON license_acceptance_sessions (
    workspace_id, license_id, created_at DESC, id DESC
  );

ALTER TABLE license_acceptance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_acceptance_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY license_acceptance_sessions_workspace_isolation
  ON license_acceptance_sessions
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION enforce_license_acceptance_session_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.license_id IS DISTINCT FROM NEW.license_id OR
     OLD.license_revision_number IS DISTINCT FROM NEW.license_revision_number OR
     OLD.buyer_email IS DISTINCT FROM NEW.buyer_email OR
     OLD.token_hash IS DISTINCT FROM NEW.token_hash OR
     OLD.license_snapshot IS DISTINCT FROM NEW.license_snapshot OR
     OLD.license_snapshot_sha256 IS DISTINCT FROM NEW.license_snapshot_sha256 OR
     OLD.work_title IS DISTINCT FROM NEW.work_title OR
     OLD.consent_version IS DISTINCT FROM NEW.consent_version OR
     OLD.consent_text IS DISTINCT FROM NEW.consent_text OR
     OLD.signature_method IS DISTINCT FROM NEW.signature_method OR
     OLD.expires_at IS DISTINCT FROM NEW.expires_at OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'license acceptance session identity is immutable';
  END IF;
  IF OLD.status <> 'pending' AND OLD IS DISTINCT FROM NEW THEN
    RAISE EXCEPTION 'terminal license acceptance session is immutable';
  END IF;
  IF OLD.status = 'pending' AND NEW.status NOT IN ('accepted', 'cancelled', 'expired') THEN
    RAISE EXCEPTION 'license acceptance session transition is invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER license_acceptance_session_transition
BEFORE UPDATE ON license_acceptance_sessions
FOR EACH ROW EXECUTE FUNCTION enforce_license_acceptance_session_transition();
`;

export const MONITORING_PROVIDER_BILLING_CORRECTIONS_SQL = `
ALTER TABLE monitoring_provider_calls
  ADD COLUMN provider_request_id text,
  ADD CONSTRAINT monitoring_provider_calls_request_id_check CHECK (
    provider_request_id IS NULL OR
    char_length(provider_request_id) BETWEEN 1 AND 500
  );

CREATE INDEX monitoring_provider_calls_request_id_idx
  ON monitoring_provider_calls (
    workspace_id, provider, provider_request_id
  )
  WHERE provider_request_id IS NOT NULL;

ALTER TABLE monitoring_provider_billing_records
  ADD COLUMN revision_number integer,
  ADD COLUMN supersedes_billing_record_id text,
  ADD COLUMN correction_reason text,
  ADD COLUMN idempotency_key text;

UPDATE monitoring_provider_billing_records
SET revision_number = 1
WHERE revision_number IS NULL;

ALTER TABLE monitoring_provider_billing_records
  ALTER COLUMN revision_number SET NOT NULL,
  DROP CONSTRAINT IF EXISTS
    monitoring_provider_billing_records_workspace_id_monitoring_provider_call_id_key,
  DROP CONSTRAINT IF EXISTS
    monitoring_provider_billing_r_workspace_id_monitoring_provi_key,
  ADD CONSTRAINT monitoring_provider_billing_revision_check CHECK (
    revision_number >= 1
  ),
  ADD CONSTRAINT monitoring_provider_billing_correction_shape_check CHECK (
    (
      revision_number = 1 AND
      supersedes_billing_record_id IS NULL AND
      correction_reason IS NULL AND
      idempotency_key IS NULL
    ) OR (
      revision_number > 1 AND
      supersedes_billing_record_id IS NOT NULL AND
      correction_reason IS NOT NULL AND
      char_length(correction_reason) BETWEEN 1 AND 2000 AND
      idempotency_key IS NOT NULL AND
      char_length(idempotency_key) BETWEEN 1 AND 200
    )
  ),
  ADD CONSTRAINT monitoring_provider_billing_supersedes_fk
    FOREIGN KEY (workspace_id, supersedes_billing_record_id)
    REFERENCES monitoring_provider_billing_records (workspace_id, id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT monitoring_provider_billing_revision_unique UNIQUE (
    workspace_id, monitoring_provider_call_id, revision_number
  ),
  ADD CONSTRAINT monitoring_provider_billing_idempotency_unique UNIQUE (
    workspace_id, monitoring_provider_call_id, idempotency_key
  );

CREATE INDEX monitoring_provider_billing_latest_idx
  ON monitoring_provider_billing_records (
    workspace_id, monitoring_provider_call_id, revision_number DESC
  );

CREATE OR REPLACE FUNCTION enforce_monitoring_provider_billing_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  latest_id text;
  latest_revision integer;
BEGIN
  SELECT id, revision_number
  INTO latest_id, latest_revision
  FROM monitoring_provider_billing_records
  WHERE workspace_id = NEW.workspace_id
    AND monitoring_provider_call_id = NEW.monitoring_provider_call_id
  ORDER BY revision_number DESC
  LIMIT 1;

  IF NEW.revision_number = 1 THEN
    IF latest_id IS NOT NULL THEN
      RAISE EXCEPTION 'initial provider billing record already exists';
    END IF;
  ELSIF latest_id IS NULL OR
        NEW.supersedes_billing_record_id IS DISTINCT FROM latest_id OR
        NEW.revision_number <> latest_revision + 1 THEN
    RAISE EXCEPTION 'provider billing correction chain is invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER monitoring_provider_billing_insert_guard
BEFORE INSERT ON monitoring_provider_billing_records
FOR EACH ROW EXECUTE FUNCTION enforce_monitoring_provider_billing_insert();

CREATE OR REPLACE FUNCTION prevent_monitoring_provider_billing_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'provider billing records are immutable';
END;
$$;
CREATE TRIGGER monitoring_provider_billing_immutable
BEFORE UPDATE ON monitoring_provider_billing_records
FOR EACH ROW EXECUTE FUNCTION prevent_monitoring_provider_billing_update();
`;

export const CASE_CAPTURE_TYPES_SQL = `
ALTER TABLE case_captures
  ADD COLUMN capture_type text,
  ADD COLUMN browser_renderer text,
  ADD COLUMN screenshot_height integer,
  ADD COLUMN screenshot_width integer;

UPDATE case_captures
SET capture_type = 'http_snapshot'
WHERE capture_type IS NULL;

ALTER TABLE case_captures
  ALTER COLUMN capture_type SET NOT NULL,
  ADD CONSTRAINT case_captures_type_check CHECK (
    capture_type IN ('http_snapshot', 'browser_screenshot')
  ),
  ADD CONSTRAINT case_captures_browser_shape_check CHECK (
    (
      capture_type = 'http_snapshot' AND
      browser_renderer IS NULL AND
      screenshot_height IS NULL AND
      screenshot_width IS NULL
    ) OR (
      capture_type = 'browser_screenshot' AND
      (
        status = 'captured' AND
        content_type = 'image/png' AND
        browser_renderer IS NOT NULL AND
        char_length(browser_renderer) BETWEEN 1 AND 200 AND
        screenshot_height > 0 AND
        screenshot_width > 0
      )
    ) OR (
      capture_type = 'browser_screenshot' AND
      status IN ('requested', 'failed') AND
      browser_renderer IS NULL AND
      screenshot_height IS NULL AND
      screenshot_width IS NULL
    )
  );

CREATE INDEX case_captures_case_type_requested_idx
  ON case_captures (
    workspace_id, case_id, capture_type, requested_at DESC, id DESC
  );

CREATE OR REPLACE FUNCTION enforce_case_capture_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.case_id IS DISTINCT FROM NEW.case_id OR
     OLD.source_url IS DISTINCT FROM NEW.source_url OR
     OLD.capture_type IS DISTINCT FROM NEW.capture_type OR
     OLD.version_number IS DISTINCT FROM NEW.version_number OR
     OLD.requested_by_subject IS DISTINCT FROM NEW.requested_by_subject OR
     OLD.requested_at IS DISTINCT FROM NEW.requested_at THEN
    RAISE EXCEPTION 'case capture request metadata is immutable';
  END IF;

  IF OLD.status <> 'requested' OR NEW.status NOT IN ('captured', 'failed') THEN
    RAISE EXCEPTION 'case capture terminal record is immutable';
  END IF;

  RETURN NEW;
END;
$$;
`;

export const MONITORING_PROVIDER_BILLING_IMPORTS_SQL = `
CREATE TABLE monitoring_provider_billing_imports (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  source_reference text NOT NULL CHECK (
    char_length(source_reference) BETWEEN 1 AND 500
  ),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  normalized_sha256 text NOT NULL CHECK (
    normalized_sha256 ~ '^[a-f0-9]{64}$'
  ),
  period_started_at timestamptz NOT NULL,
  period_ended_at timestamptz NOT NULL,
  row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 1000),
  matched_row_count integer NOT NULL CHECK (matched_row_count >= 0),
  ambiguous_row_count integer NOT NULL CHECK (ambiguous_row_count >= 0),
  unmatched_row_count integer NOT NULL CHECK (unmatched_row_count >= 0),
  imported_by_subject text NOT NULL CHECK (
    char_length(imported_by_subject) BETWEEN 1 AND 500
  ),
  imported_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, provider, source_sha256),
  CONSTRAINT monitoring_provider_billing_import_period_check CHECK (
    period_started_at <= period_ended_at
  ),
  CONSTRAINT monitoring_provider_billing_import_counts_check CHECK (
    row_count = matched_row_count + ambiguous_row_count + unmatched_row_count
  )
);

CREATE TABLE monitoring_provider_billing_import_rows (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  import_id text NOT NULL,
  row_number integer NOT NULL CHECK (row_number BETWEEN 1 AND 1000),
  provider_request_id text CHECK (
    provider_request_id IS NULL OR
    char_length(provider_request_id) BETWEEN 1 AND 500
  ),
  provider_reference text NOT NULL CHECK (
    char_length(provider_reference) BETWEEN 1 AND 500
  ),
  billable_units integer NOT NULL CHECK (billable_units >= 0),
  amount_micros numeric(30, 0) NOT NULL CHECK (amount_micros >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  usage_started_at timestamptz,
  usage_ended_at timestamptz,
  match_status text NOT NULL CHECK (
    match_status IN ('matched', 'ambiguous', 'unmatched')
  ),
  match_reason text NOT NULL CHECK (
    match_reason IN (
      'exact_request_id',
      'duplicate_export_request_id',
      'missing_request_id',
      'no_matching_call',
      'multiple_matching_calls'
    )
  ),
  candidate_call_count integer NOT NULL CHECK (candidate_call_count >= 0),
  matched_call_id text,
  existing_billing_record_id text,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, import_id, row_number),
  FOREIGN KEY (workspace_id, import_id)
    REFERENCES monitoring_provider_billing_imports (workspace_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, matched_call_id)
    REFERENCES monitoring_provider_calls (workspace_id, id)
    ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, existing_billing_record_id)
    REFERENCES monitoring_provider_billing_records (workspace_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT monitoring_provider_billing_import_row_usage_check CHECK (
    (
      usage_started_at IS NULL AND usage_ended_at IS NULL
    ) OR (
      usage_started_at IS NOT NULL AND
      usage_ended_at IS NOT NULL AND
      usage_started_at <= usage_ended_at
    )
  ),
  CONSTRAINT monitoring_provider_billing_import_row_match_check CHECK (
    (
      match_status = 'matched' AND
      match_reason = 'exact_request_id' AND
      candidate_call_count = 1 AND
      matched_call_id IS NOT NULL
    ) OR (
      match_status = 'ambiguous' AND
      match_reason = 'duplicate_export_request_id' AND
      candidate_call_count >= 0 AND
      matched_call_id IS NULL AND
      existing_billing_record_id IS NULL
    ) OR (
      match_status = 'ambiguous' AND
      match_reason = 'multiple_matching_calls' AND
      candidate_call_count > 1 AND
      matched_call_id IS NULL AND
      existing_billing_record_id IS NULL
    ) OR (
      match_status = 'unmatched' AND
      match_reason IN ('missing_request_id', 'no_matching_call') AND
      candidate_call_count = 0 AND
      matched_call_id IS NULL AND
      existing_billing_record_id IS NULL
    )
  ),
  CONSTRAINT monitoring_provider_billing_import_row_request_id_check CHECK (
    (match_reason = 'missing_request_id' AND provider_request_id IS NULL) OR
    (match_reason <> 'missing_request_id' AND provider_request_id IS NOT NULL)
  )
);

CREATE INDEX monitoring_provider_billing_imports_recent_idx
  ON monitoring_provider_billing_imports (
    workspace_id, imported_at DESC, id DESC
  );
CREATE INDEX monitoring_provider_billing_import_rows_match_idx
  ON monitoring_provider_billing_import_rows (
    workspace_id, import_id, match_status, row_number
  );
CREATE INDEX monitoring_provider_billing_import_rows_request_idx
  ON monitoring_provider_billing_import_rows (
    workspace_id, provider_request_id
  )
  WHERE provider_request_id IS NOT NULL;

ALTER TABLE monitoring_provider_billing_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_billing_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_billing_imports_workspace_isolation
  ON monitoring_provider_billing_imports
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE monitoring_provider_billing_import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_billing_import_rows FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_billing_import_rows_workspace_isolation
  ON monitoring_provider_billing_import_rows
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE FUNCTION prevent_monitoring_provider_billing_import_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'provider billing imports are immutable';
END;
$$;
CREATE TRIGGER monitoring_provider_billing_imports_immutable
BEFORE UPDATE ON monitoring_provider_billing_imports
FOR EACH ROW EXECUTE FUNCTION prevent_monitoring_provider_billing_import_update();
CREATE TRIGGER monitoring_provider_billing_import_rows_immutable
BEFORE UPDATE ON monitoring_provider_billing_import_rows
FOR EACH ROW EXECUTE FUNCTION prevent_monitoring_provider_billing_import_update();

CREATE FUNCTION verify_monitoring_provider_billing_import_counts()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_workspace_id text;
  target_import_id text;
  expected_row_count integer;
  expected_matched_count integer;
  expected_ambiguous_count integer;
  expected_unmatched_count integer;
  actual_row_count integer;
  actual_matched_count integer;
  actual_ambiguous_count integer;
  actual_unmatched_count integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_workspace_id := OLD.workspace_id;
    target_import_id := OLD.import_id;
  ELSE
    target_workspace_id := NEW.workspace_id;
    target_import_id := CASE
      WHEN TG_TABLE_NAME = 'monitoring_provider_billing_imports'
        THEN NEW.id
      ELSE NEW.import_id
    END;
  END IF;

  SELECT row_count, matched_row_count, ambiguous_row_count, unmatched_row_count
  INTO expected_row_count, expected_matched_count,
       expected_ambiguous_count, expected_unmatched_count
  FROM monitoring_provider_billing_imports
  WHERE workspace_id = target_workspace_id AND id = target_import_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE match_status = 'matched')::integer,
    COUNT(*) FILTER (WHERE match_status = 'ambiguous')::integer,
    COUNT(*) FILTER (WHERE match_status = 'unmatched')::integer
  INTO actual_row_count, actual_matched_count,
       actual_ambiguous_count, actual_unmatched_count
  FROM monitoring_provider_billing_import_rows
  WHERE workspace_id = target_workspace_id AND import_id = target_import_id;

  IF expected_row_count IS DISTINCT FROM actual_row_count OR
     expected_matched_count IS DISTINCT FROM actual_matched_count OR
     expected_ambiguous_count IS DISTINCT FROM actual_ambiguous_count OR
     expected_unmatched_count IS DISTINCT FROM actual_unmatched_count THEN
    RAISE EXCEPTION 'provider billing import counts do not match rows';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER monitoring_provider_billing_import_counts_guard
AFTER INSERT ON monitoring_provider_billing_imports
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_monitoring_provider_billing_import_counts();
CREATE CONSTRAINT TRIGGER monitoring_provider_billing_import_row_counts_guard
AFTER INSERT OR DELETE ON monitoring_provider_billing_import_rows
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_monitoring_provider_billing_import_counts();
`;

export const WORKSPACE_DELETION_BILLING_SOURCES_SQL = `
ALTER TABLE monitoring_provider_billing_imports
  ADD CONSTRAINT monitoring_provider_billing_import_source_identity_unique
    UNIQUE (workspace_id, id, source_sha256);

CREATE TABLE monitoring_provider_billing_sources (
  workspace_id text NOT NULL,
  import_id text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  object_key text NOT NULL UNIQUE CHECK (
    char_length(object_key) BETWEEN 1 AND 2000
  ),
  content_type text NOT NULL CHECK (
    char_length(content_type) BETWEEN 1 AND 200
  ),
  size_bytes bigint NOT NULL CHECK (
    size_bytes BETWEEN 1 AND 104857600
  ),
  archived_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, import_id),
  FOREIGN KEY (workspace_id, import_id, sha256)
    REFERENCES monitoring_provider_billing_imports (
      workspace_id, id, source_sha256
    )
    ON DELETE CASCADE
);

ALTER TABLE monitoring_provider_billing_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_billing_sources FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_billing_sources_workspace_isolation
  ON monitoring_provider_billing_sources
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE FUNCTION prevent_monitoring_provider_billing_source_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'provider billing source records are immutable';
END;
$$;
CREATE TRIGGER monitoring_provider_billing_sources_immutable
BEFORE UPDATE ON monitoring_provider_billing_sources
FOR EACH ROW EXECUTE FUNCTION prevent_monitoring_provider_billing_source_update();

ALTER TABLE workspace_deletion_objects
  DROP CONSTRAINT workspace_deletion_objects_store_kind_check;
ALTER TABLE workspace_deletion_objects
  ADD CONSTRAINT workspace_deletion_objects_store_kind_check CHECK (
    store_kind IN (
      'vault_source',
      'vault_public',
      'case_capture',
      'case_evidence',
      'monitoring_billing_source'
    )
  );
`;

export const MONITORING_PROVIDER_BILLING_FETCH_TARGETS_SQL = `
CREATE TABLE monitoring_provider_billing_fetch_configurations (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  endpoint_url text NOT NULL CHECK (
    char_length(endpoint_url) BETWEEN 1 AND 2048
  ),
  auth_secret_reference text CHECK (
    auth_secret_reference IS NULL OR
    char_length(auth_secret_reference) BETWEEN 1 AND 500
  ),
  interval_ms bigint NOT NULL CHECK (
    interval_ms BETWEEN 60000 AND 2678400000
  ),
  lookback_ms bigint NOT NULL CHECK (
    lookback_ms BETWEEN 60000 AND 7776000000
  ),
  enabled boolean NOT NULL,
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  updated_by_subject text NOT NULL CHECK (
    char_length(updated_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, provider),
  FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
);

CREATE TABLE monitoring_provider_billing_fetch_runs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  configuration_id text NOT NULL,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  period_started_at timestamptz NOT NULL,
  period_ended_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  attempt_count integer NOT NULL CHECK (attempt_count > 0),
  billing_import_id text,
  error_code text CHECK (
    error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,100}$'
  ),
  last_failure_code text CHECK (
    last_failure_code IS NULL OR
    last_failure_code ~ '^[a-z0-9_]{1,100}$'
  ),
  last_failed_at timestamptz,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (
    workspace_id, configuration_id, period_started_at, period_ended_at
  ),
  FOREIGN KEY (workspace_id, configuration_id)
    REFERENCES monitoring_provider_billing_fetch_configurations (
      workspace_id, id
    )
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, billing_import_id)
    REFERENCES monitoring_provider_billing_imports (workspace_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT monitoring_provider_billing_fetch_run_period_check CHECK (
    period_started_at <= period_ended_at
  ),
  CONSTRAINT monitoring_provider_billing_fetch_run_failure_check CHECK (
    (last_failure_code IS NULL AND last_failed_at IS NULL) OR
    (last_failure_code IS NOT NULL AND last_failed_at IS NOT NULL)
  ),
  CONSTRAINT monitoring_provider_billing_fetch_run_status_check CHECK (
    (
      status = 'running' AND billing_import_id IS NULL AND
      error_code IS NULL AND finished_at IS NULL
    ) OR (
      status = 'succeeded' AND billing_import_id IS NOT NULL AND
      error_code IS NULL AND finished_at IS NOT NULL AND
      finished_at >= started_at
    ) OR (
      status = 'failed' AND billing_import_id IS NULL AND
      error_code IS NOT NULL AND finished_at IS NOT NULL AND
      finished_at >= started_at AND last_failure_code = error_code AND
      last_failed_at = finished_at
    )
  )
);

CREATE INDEX monitoring_provider_billing_fetch_configurations_enabled_idx
  ON monitoring_provider_billing_fetch_configurations (
    workspace_id, updated_at ASC, id ASC
  )
  WHERE enabled = true;
CREATE INDEX monitoring_provider_billing_fetch_runs_recent_idx
  ON monitoring_provider_billing_fetch_runs (
    workspace_id, started_at DESC, id DESC
  );

ALTER TABLE monitoring_provider_billing_fetch_configurations
  ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_billing_fetch_configurations
  FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_billing_fetch_configurations_isolation
  ON monitoring_provider_billing_fetch_configurations
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE monitoring_provider_billing_fetch_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_provider_billing_fetch_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY monitoring_provider_billing_fetch_runs_workspace_isolation
  ON monitoring_provider_billing_fetch_runs
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE FUNCTION protect_monitoring_provider_billing_fetch_configuration()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
     NEW.provider IS DISTINCT FROM OLD.provider OR
     NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'provider billing fetch configuration identity is immutable';
  END IF;
  IF NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'provider billing fetch configuration time cannot move backward';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER monitoring_provider_billing_fetch_configuration_guard
BEFORE UPDATE ON monitoring_provider_billing_fetch_configurations
FOR EACH ROW EXECUTE FUNCTION protect_monitoring_provider_billing_fetch_configuration();

CREATE FUNCTION protect_monitoring_provider_billing_fetch_run_identity()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
     NEW.configuration_id IS DISTINCT FROM OLD.configuration_id OR
     NEW.provider IS DISTINCT FROM OLD.provider OR
     NEW.period_started_at IS DISTINCT FROM OLD.period_started_at OR
     NEW.period_ended_at IS DISTINCT FROM OLD.period_ended_at THEN
    RAISE EXCEPTION 'provider billing fetch run identity is immutable';
  END IF;
  IF OLD.status = 'succeeded' THEN
    RAISE EXCEPTION 'provider billing fetch succeeded runs are immutable';
  END IF;
  IF (
    NEW.status = 'running' AND
    NEW.attempt_count = OLD.attempt_count + 1
  ) OR (
    OLD.status = 'running' AND
    NEW.status IN ('succeeded', 'failed') AND
    NEW.attempt_count = OLD.attempt_count
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'provider billing fetch run transition is invalid';
END;
$$;
CREATE TRIGGER monitoring_provider_billing_fetch_run_identity_guard
BEFORE UPDATE ON monitoring_provider_billing_fetch_runs
FOR EACH ROW EXECUTE FUNCTION protect_monitoring_provider_billing_fetch_run_identity();
`;

export const MONITORING_PROVIDER_BILLING_IMPORT_COUNT_GUARD_FIX_SQL = `
CREATE OR REPLACE FUNCTION verify_monitoring_provider_billing_import_counts()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_workspace_id text;
  target_import_id text;
  expected_row_count integer;
  expected_matched_count integer;
  expected_ambiguous_count integer;
  expected_unmatched_count integer;
  actual_row_count integer;
  actual_matched_count integer;
  actual_ambiguous_count integer;
  actual_unmatched_count integer;
BEGIN
  IF TG_TABLE_NAME = 'monitoring_provider_billing_imports' THEN
    IF TG_OP = 'DELETE' THEN
      target_workspace_id := OLD.workspace_id;
      target_import_id := OLD.id;
    ELSE
      target_workspace_id := NEW.workspace_id;
      target_import_id := NEW.id;
    END IF;
  ELSE
    IF TG_OP = 'DELETE' THEN
      target_workspace_id := OLD.workspace_id;
      target_import_id := OLD.import_id;
    ELSE
      target_workspace_id := NEW.workspace_id;
      target_import_id := NEW.import_id;
    END IF;
  END IF;

  SELECT row_count, matched_row_count, ambiguous_row_count, unmatched_row_count
  INTO expected_row_count, expected_matched_count,
       expected_ambiguous_count, expected_unmatched_count
  FROM monitoring_provider_billing_imports
  WHERE workspace_id = target_workspace_id AND id = target_import_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE match_status = 'matched')::integer,
    COUNT(*) FILTER (WHERE match_status = 'ambiguous')::integer,
    COUNT(*) FILTER (WHERE match_status = 'unmatched')::integer
  INTO actual_row_count, actual_matched_count,
       actual_ambiguous_count, actual_unmatched_count
  FROM monitoring_provider_billing_import_rows
  WHERE workspace_id = target_workspace_id AND import_id = target_import_id;

  IF expected_row_count IS DISTINCT FROM actual_row_count OR
     expected_matched_count IS DISTINCT FROM actual_matched_count OR
     expected_ambiguous_count IS DISTINCT FROM actual_ambiguous_count OR
     expected_unmatched_count IS DISTINCT FROM actual_unmatched_count THEN
    RAISE EXCEPTION 'provider billing import counts do not match rows';
  END IF;
  RETURN NULL;
END;
$$;
`;

export const LICENSE_SIGNATURE_ENVELOPES_SQL = `
ALTER TABLE license_documents
  ADD CONSTRAINT license_documents_signature_link_unique UNIQUE (
    workspace_id, id, license_id, license_revision_number
  );

CREATE TABLE license_signature_envelopes (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  license_id text NOT NULL,
  license_revision_number integer NOT NULL CHECK (
    license_revision_number > 0
  ),
  license_document_id text NOT NULL,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  provider_envelope_id text NOT NULL CHECK (
    char_length(provider_envelope_id) BETWEEN 1 AND 500
  ),
  signer_email text NOT NULL CHECK (
    char_length(signer_email) BETWEEN 3 AND 320 AND
    signer_email = lower(signer_email)
  ),
  signer_name text NOT NULL CHECK (
    char_length(signer_name) BETWEEN 1 AND 200
  ),
  status text NOT NULL CHECK (
    status IN ('pending', 'sent', 'completed', 'declined', 'voided', 'failed')
  ),
  sent_at timestamptz,
  completed_at timestamptz,
  completed_signer_email text CHECK (
    completed_signer_email IS NULL OR (
      char_length(completed_signer_email) BETWEEN 3 AND 320 AND
      completed_signer_email = lower(completed_signer_email)
    )
  ),
  completed_signer_name text CHECK (
    completed_signer_name IS NULL OR
    char_length(completed_signer_name) BETWEEN 1 AND 200
  ),
  completed_document_sha256 text CHECK (
    completed_document_sha256 IS NULL OR
    completed_document_sha256 ~ '^[a-f0-9]{64}$'
  ),
  completion_proof_id text CHECK (
    completion_proof_id IS NULL OR
    char_length(completion_proof_id) BETWEEN 1 AND 500
  ),
  declined_at timestamptz,
  decline_reason text CHECK (
    decline_reason IS NULL OR char_length(decline_reason) BETWEEN 1 AND 2000
  ),
  voided_at timestamptz,
  failed_at timestamptz,
  failure_code text CHECK (
    failure_code IS NULL OR failure_code ~ '^[a-z0-9_]{1,100}$'
  ),
  last_provider_event_id text CHECK (
    last_provider_event_id IS NULL OR
    char_length(last_provider_event_id) BETWEEN 1 AND 500
  ),
  last_provider_event_at timestamptz,
  created_by_subject text NOT NULL CHECK (
    char_length(created_by_subject) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
  CHECK (sent_at IS NULL OR sent_at >= created_at),
  CHECK (completed_at IS NULL OR completed_at >= created_at),
  CHECK (declined_at IS NULL OR declined_at >= created_at),
  CHECK (voided_at IS NULL OR voided_at >= created_at),
  CHECK (failed_at IS NULL OR failed_at >= created_at),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, license_id, license_revision_number),
  UNIQUE (provider, provider_envelope_id),
  FOREIGN KEY (workspace_id, license_id)
    REFERENCES licenses (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (
    workspace_id, license_document_id, license_id, license_revision_number
  ) REFERENCES license_documents (
    workspace_id, id, license_id, license_revision_number
  ) ON DELETE CASCADE,
  CONSTRAINT license_signature_envelope_last_event_check CHECK (
    (last_provider_event_id IS NULL AND last_provider_event_at IS NULL) OR
    (last_provider_event_id IS NOT NULL AND last_provider_event_at >= created_at)
  ),
  CONSTRAINT license_signature_envelope_status_shape_check CHECK (
    (
      status = 'pending' AND sent_at IS NULL AND completed_at IS NULL AND
      completed_signer_email IS NULL AND completed_signer_name IS NULL AND
      completed_document_sha256 IS NULL AND completion_proof_id IS NULL AND
      declined_at IS NULL AND decline_reason IS NULL AND voided_at IS NULL AND
      failed_at IS NULL AND failure_code IS NULL
    ) OR (
      status = 'sent' AND sent_at IS NOT NULL AND completed_at IS NULL AND
      completed_signer_email IS NULL AND completed_signer_name IS NULL AND
      completed_document_sha256 IS NULL AND completion_proof_id IS NULL AND
      declined_at IS NULL AND decline_reason IS NULL AND voided_at IS NULL AND
      failed_at IS NULL AND failure_code IS NULL
    ) OR (
      status = 'completed' AND completed_at IS NOT NULL AND
      completed_signer_email = signer_email AND
      completed_signer_name IS NOT NULL AND
      completed_document_sha256 IS NOT NULL AND completion_proof_id IS NOT NULL AND
      declined_at IS NULL AND decline_reason IS NULL AND voided_at IS NULL AND
      failed_at IS NULL AND failure_code IS NULL
    ) OR (
      status = 'declined' AND declined_at IS NOT NULL AND completed_at IS NULL AND
      completed_signer_email IS NULL AND completed_signer_name IS NULL AND
      completed_document_sha256 IS NULL AND completion_proof_id IS NULL AND
      voided_at IS NULL AND failed_at IS NULL AND failure_code IS NULL
    ) OR (
      status = 'voided' AND voided_at IS NOT NULL AND completed_at IS NULL AND
      completed_signer_email IS NULL AND completed_signer_name IS NULL AND
      completed_document_sha256 IS NULL AND completion_proof_id IS NULL AND
      declined_at IS NULL AND decline_reason IS NULL AND failed_at IS NULL AND
      failure_code IS NULL
    ) OR (
      status = 'failed' AND failed_at IS NOT NULL AND failure_code IS NOT NULL AND
      completed_at IS NULL AND completed_signer_email IS NULL AND
      completed_signer_name IS NULL AND completed_document_sha256 IS NULL AND
      completion_proof_id IS NULL AND declined_at IS NULL AND
      decline_reason IS NULL AND voided_at IS NULL
    )
  )
);

CREATE TABLE license_signature_envelope_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  envelope_id text NOT NULL,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  provider_event_id text NOT NULL CHECK (
    char_length(provider_event_id) BETWEEN 1 AND 500
  ),
  status text NOT NULL CHECK (
    status IN ('sent', 'completed', 'declined', 'voided', 'failed')
  ),
  applied boolean NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (provider, provider_event_id),
  FOREIGN KEY (workspace_id, envelope_id)
    REFERENCES license_signature_envelopes (workspace_id, id)
    ON DELETE CASCADE
);

CREATE INDEX license_signature_envelopes_license_idx
  ON license_signature_envelopes (
    workspace_id, license_id, license_revision_number DESC, created_at DESC
  );
CREATE INDEX license_signature_envelope_events_envelope_idx
  ON license_signature_envelope_events (
    workspace_id, envelope_id, received_at ASC, id ASC
  );

ALTER TABLE license_signature_envelopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_signature_envelopes FORCE ROW LEVEL SECURITY;
CREATE POLICY license_signature_envelopes_workspace_isolation
  ON license_signature_envelopes
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

ALTER TABLE license_signature_envelope_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE license_signature_envelope_events FORCE ROW LEVEL SECURITY;
CREATE POLICY license_signature_envelope_events_workspace_isolation
  ON license_signature_envelope_events
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  )
  WITH CHECK (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')
  );

CREATE FUNCTION protect_license_signature_envelope_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
     NEW.license_id IS DISTINCT FROM OLD.license_id OR
     NEW.license_revision_number IS DISTINCT FROM OLD.license_revision_number OR
     NEW.license_document_id IS DISTINCT FROM OLD.license_document_id OR
     NEW.provider IS DISTINCT FROM OLD.provider OR
     NEW.provider_envelope_id IS DISTINCT FROM OLD.provider_envelope_id OR
     NEW.signer_email IS DISTINCT FROM OLD.signer_email OR
     NEW.signer_name IS DISTINCT FROM OLD.signer_name OR
     NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'license signature envelope identity is immutable';
  END IF;
  IF OLD.status IN ('completed', 'declined', 'voided', 'failed') THEN
    RAISE EXCEPTION 'terminal license signature envelope is immutable';
  END IF;
  IF NOT (
    (OLD.status = 'pending' AND NEW.status IN (
      'sent', 'completed', 'declined', 'voided', 'failed'
    )) OR
    (OLD.status = 'sent' AND NEW.status IN (
      'completed', 'declined', 'voided', 'failed'
    ))
  ) THEN
    RAISE EXCEPTION 'license signature envelope transition is invalid';
  END IF;
  IF NEW.last_provider_event_id IS NULL OR
     NEW.last_provider_event_at IS NULL OR
     (OLD.last_provider_event_at IS NOT NULL AND
       NEW.last_provider_event_at < OLD.last_provider_event_at) OR
     NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'license signature envelope event audit is invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER license_signature_envelope_update_guard
BEFORE UPDATE ON license_signature_envelopes
FOR EACH ROW EXECUTE FUNCTION protect_license_signature_envelope_update();

CREATE FUNCTION prevent_license_signature_envelope_event_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'license signature envelope events are immutable';
END;
$$;
CREATE TRIGGER license_signature_envelope_events_immutable
BEFORE UPDATE ON license_signature_envelope_events
FOR EACH ROW EXECUTE FUNCTION prevent_license_signature_envelope_event_update();
`;
