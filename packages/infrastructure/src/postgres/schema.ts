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
export const LICENSE_SIGNATURE_ARTIFACT_ARCHIVE_MIGRATION_ID =
  "043_license_signature_artifact_archive";
export const WORKSPACE_DELETION_DUE_CLAIMS_MIGRATION_ID =
  "044_workspace_deletion_due_claims";
export const WORKSPACE_DELETION_BACKUP_PROOFS_MIGRATION_ID =
  "045_workspace_deletion_backup_proofs";
export const WORKSPACE_RETENTION_EXPIRATIONS_MIGRATION_ID =
  "046_workspace_retention_expirations";
export const POSTGRES_RUNTIME_ROLES_MIGRATION_ID =
  "047_postgres_runtime_roles";
export const AUDIT_EXPORTS_MIGRATION_ID = "048_audit_exports";
export const WORKSPACE_DATA_EXPORTS_MIGRATION_ID = "049_workspace_data_exports";
export const EVENT_OPERATIONS_MIGRATION_ID = "050_event_operations";
export const CASE_RESPONSE_DELIVERY_WEBHOOK_MIGRATION_ID =
  "051_case_response_delivery_webhook";
export const AUTHENTICATED_CASE_CAPTURES_MIGRATION_ID =
  "052_authenticated_case_captures";
export const WORKSPACE_EMAIL_INVITATIONS_MIGRATION_ID =
  "053_workspace_email_invitations";
export const WORKSPACE_SUPPORT_ACCESS_MIGRATION_ID =
  "054_workspace_support_access";
export const WORKSPACE_RETENTION_POLICIES_MIGRATION_ID = "055_workspace_retention_policies";
export const WORKS_KEYSET_MIGRATION_ID = "056_works_keyset";
export const CORE_LISTS_KEYSET_MIGRATION_ID = "057_core_lists_keyset";
export const CASE_DETAILS_MIGRATION_ID = "058_case_details";
export const DETECTION_NOTIFICATIONS_MIGRATION_ID =
  "059_detection_notifications";
export const WORK_AI_DISCLOSURE_MIGRATION_ID = "060_work_ai_disclosure";
export const VAULT_FILE_VISIBILITY_MIGRATION_ID = "061_vault_file_visibility";
export const WORK_MONITORING_CONFIGURATION_MIGRATION_ID =
  "062_work_monitoring_configuration";
export const SUBSCRIPTION_USAGE_MIGRATION_ID = "063_subscription_usage";
export const CASE_STATE_LEDGER_GUARD_MIGRATION_ID =
  "064_case_state_ledger_guard";
export const WORK_STATE_TRANSITION_GUARD_MIGRATION_ID =
  "065_work_state_transition_guard";
export const SUBSCRIPTION_REVISIONS_MIGRATION_ID =
  "066_subscription_revisions";
export const SUBSCRIPTION_OUTBOX_MIGRATION_ID =
  "067_subscription_outbox";
export const CASE_CAPTURE_ARTIFACTS_MIGRATION_ID =
  "068_case_capture_artifacts";
export const CASE_CAPTURE_ARTIFACT_GUARD_MIGRATION_ID =
  "069_case_capture_artifact_guard";
export const CASE_CAPTURE_OPERATIONS_MIGRATION_ID =
  "070_case_capture_operations";
export const CASE_CAPTURE_OPERATIONS_INDEXES_MIGRATION_ID =
  "071_case_capture_operations_indexes";
export const SUBJECT_ACTIVITY_DISCLOSURES_MIGRATION_ID =
  "072_subject_activity_disclosures";
export const EVIDENCE_ED25519_MIGRATION_ID =
  "073_evidence_ed25519";
export const CASE_RESPONSE_INBOUND_EMAIL_MIGRATION_ID =
  "074_case_response_inbound_email";
export const WORKSPACE_EMAIL_INVITATION_DELIVERIES_MIGRATION_ID =
  "075_workspace_email_invitation_deliveries";
export const EVIDENCE_KMS_ED25519_MIGRATION_ID =
  "076_evidence_kms_ed25519";
export const EVIDENCE_RFC3161_TIMESTAMP_MIGRATION_ID =
  "077_evidence_rfc3161_timestamp";
export const EVIDENCE_TSA_CERTIFICATE_STATUS_MIGRATION_ID =
  "078_evidence_tsa_certificate_status";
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
  ON detections (workspace_id, last_seen_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS detections_work_seen_idx
  ON detections (workspace_id, work_id, last_seen_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS detections_review_queue_idx
  ON detections (workspace_id, review_status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS rights_cases (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  work_id text NOT NULL,
  detection_id text NOT NULL,
  title text NOT NULL,
  subject_url text NOT NULL,
  counterparty_name text,
  counterparty_platform text,
  counterparty_email text,
  counterparty_contact_url text,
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
  resolution_reason text,
  resolution_outcome text,
  resolution_recorded_at timestamptz,
  resolution_recorded_by_subject text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, detection_id),
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, detection_id)
    REFERENCES detections (workspace_id, id)
    ON DELETE RESTRICT,
  CHECK (
    (counterparty_name IS NULL OR char_length(counterparty_name) BETWEEN 1 AND 200) AND
    (counterparty_platform IS NULL OR char_length(counterparty_platform) BETWEEN 1 AND 200) AND
    (counterparty_email IS NULL OR char_length(counterparty_email) BETWEEN 3 AND 320) AND
    (counterparty_contact_url IS NULL OR char_length(counterparty_contact_url) BETWEEN 1 AND 4096)
  ),
  CHECK (
    (
      resolution_reason IS NULL AND resolution_outcome IS NULL AND
      resolution_recorded_at IS NULL AND resolution_recorded_by_subject IS NULL
    ) OR (
      resolution_reason IS NOT NULL AND char_length(resolution_reason) BETWEEN 1 AND 500 AND
      resolution_outcome IS NOT NULL AND char_length(resolution_outcome) BETWEEN 1 AND 2000 AND
      resolution_recorded_at IS NOT NULL AND resolution_recorded_by_subject IS NOT NULL AND
      status IN ('resolved', 'closed_no_action')
    )
  )
);

CREATE INDEX IF NOT EXISTS rights_cases_workspace_updated_idx
  ON rights_cases (workspace_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS case_timeline_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  case_id text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN ('created', 'details_updated', 'status_changed')
  ),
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

-- **길드의 모든 주체는 파티다** (주관자 확정, 2026-08-27).
--
-- 작업공간은 별개의 주체가 아니라 **파티가 길드 안에서 갖는 손잡이**다. 계열의
-- 공리가 이미 그렇게 서 있다 - "개인 = 솔로 파티", "모든 에이전트는 party 대상"
-- (chofam blocking-decisions-answer 14.1). 길드만 다른 축으로 서 있었다.
--
-- **UNIQUE NOT NULL 이 공리 그 자체다.** 파티 아닌 작업공간이 생길 경로가
-- 문법으로 막히고, 한 파티가 작업공간 둘을 갖는 경로도 막힌다 - 주석으로
-- 적어 두는 것과 달리 어길 수가 없다.
--
-- **불투명 참조다.** society의 파티 id를 담고 길드는 그 너머를 모른다 -
-- society가 profileRef를 그렇게 다루는 것의 거울이다(ecosystem-position.md).
-- 외래키를 걸 수 없다: 그 표가 다른 저장소에 있다.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS party_ref text;

-- **한 파티에 작업공간 하나.** 이것이 없으면 같은 파티가 둘로 갈린다.
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_party_ref_key ON workspaces (party_ref);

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
  ON vault_files (workspace_id, work_id, version_number ASC, id ASC);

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
  detection_created_in_app boolean NOT NULL DEFAULT true,
  detection_created_email boolean NOT NULL DEFAULT false,
  license_expiry_in_app boolean NOT NULL DEFAULT true,
  license_expiry_email boolean NOT NULL DEFAULT false,
  license_expiry_lead_days integer NOT NULL DEFAULT 14 CHECK (
    license_expiry_lead_days BETWEEN 1 AND 90
  ),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, subject),
  CONSTRAINT notification_preferences_email_channel_check CHECK (
    NOT (license_expiry_email OR detection_created_email) OR email IS NOT NULL
  ),
  CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  recipient_subject text NOT NULL CHECK (
    char_length(recipient_subject) BETWEEN 1 AND 500
  ),
  type text NOT NULL CHECK (type IN ('detection_created', 'license_expiring')),
  license_id text,
  detection_id text,
  work_id text,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  dedupe_key text NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 700),
  valid_until timestamptz,
  occurred_at timestamptz NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, dedupe_key),
  FOREIGN KEY (workspace_id, license_id)
    REFERENCES licenses (workspace_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, detection_id)
    REFERENCES detections (workspace_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT notifications_content_shape_check CHECK (
    (
      type = 'license_expiring' AND license_id IS NOT NULL AND
      valid_until IS NOT NULL AND detection_id IS NULL AND work_id IS NULL
    ) OR (
      type = 'detection_created' AND detection_id IS NOT NULL AND
      work_id IS NOT NULL AND license_id IS NULL AND valid_until IS NULL
    )
  ),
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
CREATE INDEX IF NOT EXISTS notifications_detection_idx
  ON notifications (workspace_id, detection_id, recipient_subject);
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
     OLD.detection_id IS DISTINCT FROM NEW.detection_id OR
     OLD.work_id IS DISTINCT FROM NEW.work_id OR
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
DROP TRIGGER IF EXISTS case_capture_transition ON case_captures;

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

CREATE TRIGGER case_capture_transition
BEFORE UPDATE ON case_captures
FOR EACH ROW
EXECUTE FUNCTION enforce_case_capture_transition();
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

export const LICENSE_SIGNATURE_ARTIFACT_ARCHIVE_SQL = `
ALTER TABLE license_signature_envelopes
  ADD COLUMN source_document_object_key text,
  ADD COLUMN source_document_sha256 text,
  ADD COLUMN source_document_size_bytes bigint,
  ADD COLUMN source_document_archived_at timestamptz,
  ADD COLUMN completed_document_object_key text,
  ADD COLUMN completed_document_size_bytes bigint,
  ADD COLUMN completed_document_archived_at timestamptz,
  ADD COLUMN completion_certificate_object_key text,
  ADD COLUMN completion_certificate_sha256 text,
  ADD COLUMN completion_certificate_content_type text,
  ADD COLUMN completion_certificate_size_bytes bigint,
  ADD COLUMN completion_certificate_archived_at timestamptz;

ALTER TABLE license_documents
  ADD CONSTRAINT license_documents_signature_archive_link_unique UNIQUE (
    workspace_id, id, license_id, license_revision_number, document_sha256
  );

ALTER TABLE license_signature_envelopes
  ADD CONSTRAINT license_signature_source_document_hash_fk FOREIGN KEY (
    workspace_id, license_document_id, license_id,
    license_revision_number, source_document_sha256
  ) REFERENCES license_documents (
    workspace_id, id, license_id, license_revision_number, document_sha256
  ) ON DELETE CASCADE;

ALTER TABLE license_signature_envelopes
  ADD CONSTRAINT license_signature_source_archive_check CHECK (
    (
      source_document_object_key IS NULL AND
      source_document_sha256 IS NULL AND
      source_document_size_bytes IS NULL AND
      source_document_archived_at IS NULL
    ) OR (
      char_length(source_document_object_key) BETWEEN 1 AND 2000 AND
      source_document_sha256 ~ '^[a-f0-9]{64}$' AND
      source_document_size_bytes > 0 AND
      source_document_archived_at <= created_at
    )
  ),
  ADD CONSTRAINT license_signature_completion_archive_check CHECK (
    (
      completed_document_object_key IS NULL AND
      completed_document_size_bytes IS NULL AND
      completed_document_archived_at IS NULL AND
      completion_certificate_object_key IS NULL AND
      completion_certificate_sha256 IS NULL AND
      completion_certificate_content_type IS NULL AND
      completion_certificate_size_bytes IS NULL AND
      completion_certificate_archived_at IS NULL
    ) OR (
      status = 'completed' AND
      char_length(completed_document_object_key) BETWEEN 1 AND 2000 AND
      completed_document_size_bytes > 0 AND
      completed_document_archived_at >= created_at AND
      char_length(completion_certificate_object_key) BETWEEN 1 AND 2000 AND
      completion_certificate_sha256 ~ '^[a-f0-9]{64}$' AND
      completion_certificate_content_type ~
        '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$' AND
      completion_certificate_size_bytes > 0 AND
      completion_certificate_archived_at >= created_at
    )
  );

CREATE UNIQUE INDEX license_signature_source_object_key_unique
  ON license_signature_envelopes (source_document_object_key)
  WHERE source_document_object_key IS NOT NULL;
CREATE UNIQUE INDEX license_signature_completed_object_key_unique
  ON license_signature_envelopes (completed_document_object_key)
  WHERE completed_document_object_key IS NOT NULL;
CREATE UNIQUE INDEX license_signature_certificate_object_key_unique
  ON license_signature_envelopes (completion_certificate_object_key)
  WHERE completion_certificate_object_key IS NOT NULL;

CREATE OR REPLACE FUNCTION protect_license_signature_envelope_update()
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
     NEW.source_document_object_key IS DISTINCT FROM OLD.source_document_object_key OR
     NEW.source_document_sha256 IS DISTINCT FROM OLD.source_document_sha256 OR
     NEW.source_document_size_bytes IS DISTINCT FROM OLD.source_document_size_bytes OR
     NEW.source_document_archived_at IS DISTINCT FROM OLD.source_document_archived_at OR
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
`;

export const WORKSPACE_DELETION_DUE_CLAIMS_SQL = `
ALTER TABLE workspace_deletion_requests
  ADD COLUMN claimed_by text,
  ADD COLUMN claimed_until timestamptz,
  ADD CONSTRAINT workspace_deletion_claim_check CHECK (
    (claimed_by IS NULL AND claimed_until IS NULL) OR
    (
      char_length(claimed_by) BETWEEN 1 AND 200 AND
      claimed_until IS NOT NULL
    )
  );

ALTER TABLE workspace_deletion_objects
  DROP CONSTRAINT workspace_deletion_objects_store_kind_check;
ALTER TABLE workspace_deletion_objects
  ADD CONSTRAINT workspace_deletion_objects_store_kind_check CHECK (
    store_kind IN (
      'vault_source', 'vault_public', 'case_capture', 'case_evidence',
      'monitoring_billing_source', 'license_signature_artifact'
    )
  );

DROP INDEX workspace_deletion_due_idx;
CREATE INDEX workspace_deletion_due_idx
  ON workspace_deletion_requests (
    scheduled_for ASC, updated_at ASC, id ASC
  )
  WHERE status IN ('scheduled', 'executing', 'failed');
`;

export const WORKSPACE_DELETION_BACKUP_PROOFS_SQL = `
CREATE TABLE workspace_deletion_backup_proofs (
  workspace_id text NOT NULL,
  request_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'failed', 'verified')
  ),
  boundary_at timestamptz NOT NULL,
  provider_id text CHECK (
    provider_id IS NULL OR char_length(provider_id) BETWEEN 1 AND 200
  ),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  blocking_recovery_point_count integer NOT NULL DEFAULT 0 CHECK (
    blocking_recovery_point_count >= 0
  ),
  latest_blocking_recovery_point_created_at timestamptz,
  evidence_sha256 text CHECK (
    evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}$'
  ),
  last_checked_at timestamptz,
  verified_at timestamptz,
  last_error text CHECK (
    last_error IS NULL OR char_length(last_error) BETWEEN 1 AND 2000
  ),
  claimed_by text,
  claimed_until timestamptz,
  PRIMARY KEY (workspace_id, request_id),
  FOREIGN KEY (workspace_id, request_id)
    REFERENCES workspace_deletion_requests (workspace_id, id),
  CHECK (
    (claimed_by IS NULL AND claimed_until IS NULL) OR
    (char_length(claimed_by) BETWEEN 1 AND 200 AND claimed_until IS NOT NULL)
  ),
  CHECK (
    (status = 'pending' AND verified_at IS NULL AND last_error IS NULL AND (
      (attempts = 0 AND provider_id IS NULL AND last_checked_at IS NULL AND
        evidence_sha256 IS NULL AND blocking_recovery_point_count = 0) OR
      (attempts > 0 AND provider_id IS NOT NULL AND last_checked_at IS NOT NULL AND
        evidence_sha256 IS NOT NULL AND blocking_recovery_point_count > 0)
    )) OR
    (status = 'failed' AND attempts > 0 AND provider_id IS NOT NULL AND
      last_checked_at IS NOT NULL AND verified_at IS NULL AND
      evidence_sha256 IS NULL AND last_error IS NOT NULL) OR
    (status = 'verified' AND attempts > 0 AND provider_id IS NOT NULL AND
      last_checked_at IS NOT NULL AND verified_at IS NOT NULL AND
      evidence_sha256 IS NOT NULL AND blocking_recovery_point_count = 0 AND
      latest_blocking_recovery_point_created_at IS NULL AND last_error IS NULL)
  )
);

CREATE TABLE workspace_deletion_backup_checks (
  workspace_id text NOT NULL,
  request_id text NOT NULL,
  attempt integer NOT NULL CHECK (attempt > 0),
  provider_id text NOT NULL CHECK (char_length(provider_id) BETWEEN 1 AND 200),
  status text NOT NULL CHECK (status IN ('pending', 'failed', 'verified')),
  checked_at timestamptz NOT NULL,
  blocking_recovery_point_count integer NOT NULL CHECK (
    blocking_recovery_point_count >= 0
  ),
  latest_blocking_recovery_point_created_at timestamptz,
  evidence jsonb,
  evidence_sha256 text CHECK (
    evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}$'
  ),
  error text CHECK (error IS NULL OR char_length(error) BETWEEN 1 AND 2000),
  PRIMARY KEY (workspace_id, request_id, attempt),
  FOREIGN KEY (workspace_id, request_id)
    REFERENCES workspace_deletion_backup_proofs (workspace_id, request_id),
  CHECK (
    (status = 'failed' AND evidence IS NULL AND evidence_sha256 IS NULL AND
      error IS NOT NULL) OR
    (status IN ('pending', 'verified') AND jsonb_typeof(evidence) = 'object' AND
      evidence_sha256 IS NOT NULL AND error IS NULL)
  ),
  CHECK (
    (status = 'pending' AND blocking_recovery_point_count > 0) OR
    (status = 'failed') OR
    (status = 'verified' AND blocking_recovery_point_count = 0 AND
      latest_blocking_recovery_point_created_at IS NULL)
  )
);

INSERT INTO workspace_deletion_backup_proofs (
  workspace_id, request_id, boundary_at
)
SELECT workspace_id, id, completed_at
FROM workspace_deletion_requests
WHERE status = 'completed'
ON CONFLICT (workspace_id, request_id) DO NOTHING;

CREATE INDEX workspace_deletion_backup_proof_due_idx
  ON workspace_deletion_backup_proofs (
    last_checked_at ASC NULLS FIRST, boundary_at ASC, request_id ASC
  )
  WHERE status IN ('pending', 'failed');

ALTER TABLE workspace_deletion_backup_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_deletion_backup_proofs FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_deletion_backup_proofs_isolation
  ON workspace_deletion_backup_proofs
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE workspace_deletion_backup_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_deletion_backup_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_deletion_backup_checks_isolation
  ON workspace_deletion_backup_checks
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION reject_workspace_deletion_backup_check_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'workspace deletion backup checks are immutable';
END;
$$;

CREATE TRIGGER workspace_deletion_backup_checks_immutable
BEFORE UPDATE OR DELETE ON workspace_deletion_backup_checks
FOR EACH ROW EXECUTE FUNCTION reject_workspace_deletion_backup_check_mutation();
`;

export const WORKSPACE_RETENTION_EXPIRATIONS_SQL = `
CREATE TABLE workspace_retention_expirations (
  workspace_id text NOT NULL,
  request_id text NOT NULL,
  work_id text NOT NULL CHECK (char_length(work_id) BETWEEN 1 AND 200),
  status text NOT NULL CHECK (
    status IN ('pending', 'executing', 'failed', 'completed')
  ),
  policy_version text NOT NULL CHECK (char_length(policy_version) BETWEEN 1 AND 100),
  retention_deadlines jsonb NOT NULL CHECK (
    jsonb_typeof(retention_deadlines) = 'object'
  ),
  retained_until timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  last_error text CHECK (
    last_error IS NULL OR char_length(last_error) BETWEEN 1 AND 2000
  ),
  claimed_by text,
  claimed_until timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, request_id, work_id),
  FOREIGN KEY (workspace_id, request_id)
    REFERENCES workspace_deletion_requests (workspace_id, id),
  CHECK (updated_at >= created_at),
  CHECK (
    (claimed_by IS NULL AND claimed_until IS NULL) OR
    (char_length(claimed_by) BETWEEN 1 AND 200 AND claimed_until IS NOT NULL)
  ),
  CHECK (
    (status = 'pending' AND attempts = 0 AND started_at IS NULL AND
      completed_at IS NULL AND last_error IS NULL AND claimed_by IS NULL) OR
    (status = 'executing' AND attempts > 0 AND started_at IS NOT NULL AND
      completed_at IS NULL AND last_error IS NULL AND claimed_by IS NOT NULL) OR
    (status = 'failed' AND attempts > 0 AND started_at IS NOT NULL AND
      completed_at IS NULL AND last_error IS NOT NULL AND claimed_by IS NULL) OR
    (status = 'completed' AND attempts > 0 AND started_at IS NOT NULL AND
      completed_at IS NOT NULL AND last_error IS NULL AND claimed_by IS NULL)
  )
);

CREATE TABLE workspace_retention_expiration_objects (
  workspace_id text NOT NULL,
  request_id text NOT NULL,
  work_id text NOT NULL,
  store_kind text NOT NULL CHECK (
    store_kind IN (
      'vault_source', 'vault_public', 'case_capture', 'case_evidence',
      'license_signature_artifact'
    )
  ),
  object_key text NOT NULL CHECK (char_length(object_key) BETWEEN 1 AND 2000),
  status text NOT NULL CHECK (status IN ('pending', 'failed', 'deleted')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text CHECK (
    last_error IS NULL OR char_length(last_error) BETWEEN 1 AND 2000
  ),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, request_id, work_id, store_kind, object_key),
  FOREIGN KEY (workspace_id, request_id, work_id)
    REFERENCES workspace_retention_expirations (
      workspace_id, request_id, work_id
    ),
  CHECK (
    (status = 'pending' AND attempts = 0 AND last_error IS NULL) OR
    (status = 'failed' AND attempts > 0 AND last_error IS NOT NULL) OR
    (status = 'deleted' AND attempts > 0 AND last_error IS NULL)
  )
);

CREATE INDEX workspace_retention_expiration_due_idx
  ON workspace_retention_expirations (
    retained_until ASC, updated_at ASC, request_id, work_id
  ) WHERE status IN ('pending', 'executing', 'failed');

ALTER TABLE workspace_retention_expirations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_retention_expirations FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_retention_expirations_isolation
  ON workspace_retention_expirations
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

ALTER TABLE workspace_retention_expiration_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_retention_expiration_objects FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_retention_expiration_objects_isolation
  ON workspace_retention_expiration_objects
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION enforce_workspace_retention_expiration_ledger()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'workspace retention expiration ledger is immutable';
  END IF;
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.request_id IS DISTINCT FROM NEW.request_id OR
     OLD.work_id IS DISTINCT FROM NEW.work_id OR
     OLD.policy_version IS DISTINCT FROM NEW.policy_version OR
     OLD.retention_deadlines IS DISTINCT FROM NEW.retention_deadlines OR
     OLD.retained_until IS DISTINCT FROM NEW.retained_until OR
     OLD.created_at IS DISTINCT FROM NEW.created_at OR
     OLD.status = 'completed' THEN
    RAISE EXCEPTION 'workspace retention expiration ledger is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_retention_expiration_ledger_guard
BEFORE UPDATE OR DELETE ON workspace_retention_expirations
FOR EACH ROW EXECUTE FUNCTION enforce_workspace_retention_expiration_ledger();

CREATE OR REPLACE FUNCTION enforce_workspace_retention_object_ledger()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR
     OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.request_id IS DISTINCT FROM NEW.request_id OR
     OLD.work_id IS DISTINCT FROM NEW.work_id OR
     OLD.store_kind IS DISTINCT FROM NEW.store_kind OR
     OLD.object_key IS DISTINCT FROM NEW.object_key OR
     OLD.status = 'deleted' THEN
    RAISE EXCEPTION 'workspace retention expiration object ledger is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_retention_expiration_object_ledger_guard
BEFORE UPDATE OR DELETE ON workspace_retention_expiration_objects
FOR EACH ROW EXECUTE FUNCTION enforce_workspace_retention_object_ledger();
`;

export const POSTGRES_RUNTIME_ROLES_SQL = `
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY[
    'artist_guild_runtime',
    'artist_guild_api_runtime',
    'artist_guild_worker_runtime',
    'artist_guild_scheduler_runtime'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION',
        role_name
      );
    ELSE
      EXECUTE format(
        'ALTER ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION',
        role_name
      );
    END IF;
  END LOOP;
END;
$$;

GRANT artist_guild_runtime TO artist_guild_api_runtime;
GRANT artist_guild_runtime TO artist_guild_worker_runtime;
GRANT artist_guild_runtime TO artist_guild_scheduler_runtime;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM artist_guild_runtime;
REVOKE CREATE ON SCHEMA public FROM artist_guild_api_runtime;
REVOKE CREATE ON SCHEMA public FROM artist_guild_worker_runtime;
REVOKE CREATE ON SCHEMA public FROM artist_guild_scheduler_runtime;

GRANT USAGE ON SCHEMA public TO artist_guild_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
  TO artist_guild_runtime;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public
  TO artist_guild_runtime;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO artist_guild_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO artist_guild_runtime;

DO $$
BEGIN
  IF to_regclass('public.case_capture_artifacts') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON TABLE case_capture_artifacts
      FROM artist_guild_runtime;
  END IF;
  IF to_regclass('public.case_capture_cleanup_runs') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON TABLE case_capture_cleanup_runs
      FROM artist_guild_runtime;
  END IF;
  IF to_regclass('public.subject_activity_disclosures') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON TABLE subject_activity_disclosures
      FROM artist_guild_runtime;
  END IF;
  IF to_regclass('public.subject_activity_disclosure_revocations') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON TABLE subject_activity_disclosure_revocations
      FROM artist_guild_runtime;
  END IF;
END;
$$;
`;

export const AUDIT_EXPORTS_SQL = `
CREATE TABLE audit_exports (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  requested_by_subject_hash text NOT NULL CHECK (
    requested_by_subject_hash ~ '^[0-9a-f]{64}$'
  ),
  format text NOT NULL CHECK (format = 'ndjson'),
  range_from timestamptz NOT NULL,
  range_to timestamptz NOT NULL,
  event_count integer NOT NULL CHECK (event_count >= 0),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id),
  CHECK (range_from <= range_to)
);

CREATE INDEX audit_exports_workspace_created_idx
  ON audit_exports (workspace_id, created_at DESC, id DESC);

ALTER TABLE audit_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_exports_workspace_isolation
  ON audit_exports
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION reject_audit_export_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit export record is immutable';
END;
$$;
CREATE TRIGGER audit_exports_immutable
BEFORE UPDATE OR DELETE ON audit_exports
FOR EACH ROW EXECUTE FUNCTION reject_audit_export_mutation();

CREATE OR REPLACE FUNCTION protect_outbox_event_audit_fields()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.id IS DISTINCT FROM NEW.id OR
     OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.aggregate_type IS DISTINCT FROM NEW.aggregate_type OR
     OLD.aggregate_id IS DISTINCT FROM NEW.aggregate_id OR
     OLD.event_type IS DISTINCT FROM NEW.event_type OR
     OLD.version IS DISTINCT FROM NEW.version OR
     OLD.payload IS DISTINCT FROM NEW.payload OR
     OLD.occurred_at IS DISTINCT FROM NEW.occurred_at OR
     OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'outbox event audit fields are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER outbox_event_audit_fields_immutable
BEFORE UPDATE ON outbox_events
FOR EACH ROW EXECUTE FUNCTION protect_outbox_event_audit_fields();

ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'audit_export', 'work', 'detection', 'case', 'case_capture',
      'case_evidence_attachment', 'case_response', 'case_response_delivery',
      'vault_file', 'license', 'license_template', 'license_document',
      'license_signature_envelope', 'evidence_package', 'notification',
      'workspace_deletion'
    )
  );
`;

export const WORKSPACE_DATA_EXPORTS_SQL = `
CREATE TABLE workspace_data_exports (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  requested_by_subject_hash text NOT NULL CHECK (requested_by_subject_hash ~ '^[0-9a-f]{64}$'),
  format text NOT NULL CHECK (format = 'ndjson'),
  record_count integer NOT NULL CHECK (record_count >= 0),
  section_counts jsonb NOT NULL CHECK (jsonb_typeof(section_counts) = 'object'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, id)
);
CREATE INDEX workspace_data_exports_created_idx ON workspace_data_exports (workspace_id, created_at DESC, id DESC);
ALTER TABLE workspace_data_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_data_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_data_exports_isolation ON workspace_data_exports
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE OR REPLACE FUNCTION reject_workspace_data_export_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'workspace data export record is immutable'; END; $$;
CREATE TRIGGER workspace_data_exports_immutable BEFORE UPDATE OR DELETE ON workspace_data_exports
FOR EACH ROW EXECUTE FUNCTION reject_workspace_data_export_mutation();
ALTER TABLE outbox_events DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
  aggregate_type IN ('audit_export','workspace_data_export','work','detection','case','case_capture','case_evidence_attachment','case_response','case_response_delivery','vault_file','license','license_template','license_document','license_signature_envelope','evidence_package','notification','workspace_deletion')
);
`;

export const EVENT_OPERATIONS_SQL = `
CREATE INDEX IF NOT EXISTS outbox_published_retention_idx
  ON outbox_events (published_at ASC, id ASC)
  WHERE published_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS inbox_completed_retention_idx
  ON consumer_event_receipts (processed_at ASC, consumer_name, event_id)
  WHERE status = 'completed';

CREATE TABLE event_retention_runs (
  id text PRIMARY KEY,
  outbox_before timestamptz NOT NULL,
  inbox_before timestamptz NOT NULL,
  outbox_deleted integer NOT NULL CHECK (outbox_deleted >= 0),
  inbox_deleted integer NOT NULL CHECK (inbox_deleted >= 0),
  completed_at timestamptz NOT NULL
);
CREATE INDEX event_retention_runs_completed_idx ON event_retention_runs (completed_at DESC, id DESC);
CREATE OR REPLACE FUNCTION reject_event_retention_run_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'event retention run is immutable'; END; $$;
CREATE TRIGGER event_retention_runs_immutable BEFORE UPDATE OR DELETE ON event_retention_runs
FOR EACH ROW EXECUTE FUNCTION reject_event_retention_run_mutation();
`;

export const CASE_RESPONSE_DELIVERY_WEBHOOK_SQL = `
DROP TRIGGER IF EXISTS case_response_delivery_provider_event_immutable
  ON case_response_delivery_provider_events;
ALTER TABLE case_response_delivery_provider_events
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS payload_sha256 text;
UPDATE case_response_delivery_provider_events e
SET provider = d.provider
FROM case_response_deliveries d
WHERE e.workspace_id = d.workspace_id AND e.delivery_id = d.id
  AND e.provider IS NULL;
ALTER TABLE case_response_delivery_provider_events
  ALTER COLUMN provider SET NOT NULL,
  ADD CONSTRAINT case_response_provider_event_provider_check CHECK (char_length(provider) BETWEEN 1 AND 100),
  ADD CONSTRAINT case_response_provider_event_payload_hash_check CHECK (payload_sha256 IS NULL OR payload_sha256 ~ '^[0-9a-f]{64}$');
CREATE UNIQUE INDEX case_response_provider_event_workspace_idx
  ON case_response_delivery_provider_events (
    workspace_id, provider, provider_event_id
  );
CREATE OR REPLACE FUNCTION reject_case_response_provider_event_update()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'case response provider event is immutable'; END; $$;
CREATE TRIGGER case_response_provider_events_immutable BEFORE UPDATE ON case_response_delivery_provider_events
FOR EACH ROW EXECUTE FUNCTION reject_case_response_provider_event_update();
`;

export const AUTHENTICATED_CASE_CAPTURES_SQL = `
ALTER TABLE case_captures
  ADD COLUMN approval_consumed_at timestamptz,
  ADD COLUMN approval_expires_at timestamptz,
  ADD COLUMN approval_reason text,
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN approved_by_subject text,
  ADD COLUMN session_secret_reference text,
  ADD COLUMN session_secret_reference_hash text;

ALTER TABLE case_captures DROP CONSTRAINT case_captures_type_check;
ALTER TABLE case_captures ADD CONSTRAINT case_captures_type_check CHECK (
  capture_type IN ('http_snapshot', 'browser_screenshot', 'authenticated_browser_screenshot')
);
ALTER TABLE case_captures DROP CONSTRAINT case_captures_browser_shape_check;
ALTER TABLE case_captures ADD CONSTRAINT case_captures_browser_shape_check CHECK (
  (
    capture_type = 'http_snapshot' AND browser_renderer IS NULL AND
    screenshot_height IS NULL AND screenshot_width IS NULL
  ) OR (
    capture_type IN ('browser_screenshot', 'authenticated_browser_screenshot') AND
    status = 'captured' AND content_type = 'image/png' AND
    browser_renderer IS NOT NULL AND char_length(browser_renderer) BETWEEN 1 AND 200 AND
    screenshot_height > 0 AND screenshot_width > 0
  ) OR (
    capture_type IN ('browser_screenshot', 'authenticated_browser_screenshot') AND
    status IN ('requested', 'failed') AND browser_renderer IS NULL AND
    screenshot_height IS NULL AND screenshot_width IS NULL
  )
);
ALTER TABLE case_captures ADD CONSTRAINT case_captures_live_approval_shape_check CHECK (
  (
    capture_type <> 'authenticated_browser_screenshot' AND
    approved_at IS NULL AND approved_by_subject IS NULL AND approval_reason IS NULL AND
    approval_expires_at IS NULL AND approval_consumed_at IS NULL AND
    session_secret_reference IS NULL AND session_secret_reference_hash IS NULL
  ) OR (
    capture_type = 'authenticated_browser_screenshot' AND
    approved_at = requested_at AND approval_expires_at > approved_at AND
    char_length(approved_by_subject) BETWEEN 1 AND 500 AND
    char_length(approval_reason) BETWEEN 10 AND 1000 AND
    session_secret_reference_hash ~ '^[0-9a-f]{64}$' AND
    (
      (status = 'requested' AND session_secret_reference IS NOT NULL AND
       char_length(session_secret_reference) BETWEEN 1 AND 500 AND approval_consumed_at IS NULL) OR
      (status IN ('captured', 'failed') AND session_secret_reference IS NULL AND
       approval_consumed_at = completed_at)
    )
  )
);

CREATE OR REPLACE FUNCTION enforce_case_capture_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.case_id IS DISTINCT FROM NEW.case_id OR
     OLD.source_url IS DISTINCT FROM NEW.source_url OR
     OLD.capture_type IS DISTINCT FROM NEW.capture_type OR
     OLD.version_number IS DISTINCT FROM NEW.version_number OR
     OLD.requested_by_subject IS DISTINCT FROM NEW.requested_by_subject OR
     OLD.requested_at IS DISTINCT FROM NEW.requested_at OR
     OLD.approved_at IS DISTINCT FROM NEW.approved_at OR
     OLD.approved_by_subject IS DISTINCT FROM NEW.approved_by_subject OR
     OLD.approval_reason IS DISTINCT FROM NEW.approval_reason OR
     OLD.approval_expires_at IS DISTINCT FROM NEW.approval_expires_at OR
     OLD.session_secret_reference_hash IS DISTINCT FROM NEW.session_secret_reference_hash THEN
    RAISE EXCEPTION 'case capture request metadata is immutable';
  END IF;
  IF OLD.status <> 'requested' OR NEW.status NOT IN ('captured', 'failed') THEN
    RAISE EXCEPTION 'case capture terminal record is immutable';
  END IF;
  IF OLD.capture_type = 'authenticated_browser_screenshot' AND
     (NEW.session_secret_reference IS NOT NULL OR NEW.approval_consumed_at IS NULL) THEN
    RAISE EXCEPTION 'authenticated case capture approval must be consumed';
  END IF;
  RETURN NEW;
END;
$$;
`;

export const WORKSPACE_EMAIL_INVITATIONS_SQL = `
CREATE TABLE workspace_email_invitations (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 320),
  role text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer', 'support')),
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  created_by_subject text NOT NULL CHECK (char_length(created_by_subject) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  accepted_at timestamptz,
  accepted_by_subject text,
  accepted_by_email text,
  updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
  UNIQUE (workspace_id, id),
  CHECK (
    (status = 'pending' AND accepted_at IS NULL AND accepted_by_subject IS NULL AND accepted_by_email IS NULL) OR
    (status = 'accepted' AND accepted_at IS NOT NULL AND accepted_by_subject IS NOT NULL AND
      char_length(accepted_by_subject) BETWEEN 1 AND 500 AND accepted_by_email = email) OR
    (status IN ('cancelled', 'expired') AND accepted_at IS NULL AND accepted_by_subject IS NULL AND accepted_by_email IS NULL)
  )
);
CREATE INDEX workspace_email_invitations_workspace_created_idx
  ON workspace_email_invitations (workspace_id, created_at DESC, id DESC);
CREATE INDEX workspace_email_invitations_token_idx
  ON workspace_email_invitations (workspace_id, token_hash)
  WHERE status = 'pending';
ALTER TABLE workspace_email_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_email_invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_email_invitations_isolation ON workspace_email_invitations
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE OR REPLACE FUNCTION enforce_workspace_email_invitation_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'workspace email invitation records cannot be deleted';
  END IF;
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.email IS DISTINCT FROM NEW.email OR OLD.role IS DISTINCT FROM NEW.role OR
     OLD.token_hash IS DISTINCT FROM NEW.token_hash OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at OR OLD.expires_at IS DISTINCT FROM NEW.expires_at THEN
    RAISE EXCEPTION 'workspace email invitation request metadata is immutable';
  END IF;
  IF OLD.status <> 'pending' OR NEW.status NOT IN ('accepted', 'cancelled', 'expired') THEN
    RAISE EXCEPTION 'workspace email invitation terminal record is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_email_invitation_transition
BEFORE UPDATE OR DELETE ON workspace_email_invitations
FOR EACH ROW EXECUTE FUNCTION enforce_workspace_email_invitation_transition();
ALTER TABLE outbox_events DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
  aggregate_type IN ('audit_export','workspace_data_export','workspace_email_invitation','work','detection','case','case_capture','case_evidence_attachment','case_response','case_response_delivery','vault_file','license','license_template','license_document','license_signature_envelope','evidence_package','notification','workspace_deletion')
);
`;

export const WORKSPACE_SUPPORT_ACCESS_SQL = `
CREATE TABLE workspace_support_access_grants (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  support_subject text NOT NULL CHECK (char_length(support_subject) BETWEEN 1 AND 500),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 1000),
  status text NOT NULL CHECK (status IN ('active', 'revoked', 'expired')),
  created_by_subject text NOT NULL CHECK (char_length(created_by_subject) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  revoked_at timestamptz,
  revoked_by_subject text,
  updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
  UNIQUE (workspace_id, id),
  CHECK (
    (status = 'active' AND revoked_at IS NULL AND revoked_by_subject IS NULL) OR
    (status = 'revoked' AND revoked_at IS NOT NULL AND revoked_by_subject IS NOT NULL AND
      char_length(revoked_by_subject) BETWEEN 1 AND 500) OR
    (status = 'expired' AND revoked_at IS NULL AND revoked_by_subject IS NULL)
  )
);
CREATE INDEX workspace_support_access_active_idx
  ON workspace_support_access_grants (workspace_id, support_subject, expires_at DESC, id DESC)
  WHERE status = 'active';
CREATE INDEX workspace_support_access_workspace_created_idx
  ON workspace_support_access_grants (workspace_id, created_at DESC, id DESC);
ALTER TABLE workspace_support_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_support_access_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_support_access_grants_isolation ON workspace_support_access_grants
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE OR REPLACE FUNCTION enforce_workspace_support_access_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'workspace support access records cannot be deleted';
  END IF;
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.support_subject IS DISTINCT FROM NEW.support_subject OR
     OLD.reason IS DISTINCT FROM NEW.reason OR
     OLD.created_by_subject IS DISTINCT FROM NEW.created_by_subject OR
     OLD.created_at IS DISTINCT FROM NEW.created_at OR OLD.expires_at IS DISTINCT FROM NEW.expires_at THEN
    RAISE EXCEPTION 'workspace support access approval metadata is immutable';
  END IF;
  IF OLD.status <> 'active' OR NEW.status NOT IN ('revoked', 'expired') THEN
    RAISE EXCEPTION 'workspace support access terminal record is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_support_access_transition
BEFORE UPDATE OR DELETE ON workspace_support_access_grants
FOR EACH ROW EXECUTE FUNCTION enforce_workspace_support_access_transition();
ALTER TABLE outbox_events DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
  aggregate_type IN ('audit_export','workspace_data_export','workspace_email_invitation','workspace_support_access','work','detection','case','case_capture','case_evidence_attachment','case_response','case_response_delivery','vault_file','license','license_template','license_document','license_signature_envelope','evidence_package','notification','workspace_deletion')
);
`;

export const WORKSPACE_RETENTION_POLICIES_SQL = `
CREATE TABLE workspace_retention_policies (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 100),
  active_license_retention_days integer NOT NULL CHECK (active_license_retention_days BETWEEN 1 AND 36500),
  evidence_package_retention_days integer NOT NULL CHECK (evidence_package_retention_days BETWEEN 1 AND 36500),
  license_document_retention_days integer NOT NULL CHECK (license_document_retention_days BETWEEN 1 AND 36500),
  change_reason text NOT NULL CHECK (char_length(change_reason) BETWEEN 1 AND 1000),
  approved_by_subject text NOT NULL CHECK (char_length(approved_by_subject) BETWEEN 1 AND 500),
  approved_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, revision), UNIQUE (workspace_id, version)
);
ALTER TABLE workspace_retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_retention_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_retention_policies_isolation ON workspace_retention_policies
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE FUNCTION reject_workspace_retention_policy_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'workspace retention policies are immutable'; END; $$;
CREATE TRIGGER workspace_retention_policies_immutable BEFORE UPDATE OR DELETE ON workspace_retention_policies FOR EACH ROW EXECUTE FUNCTION reject_workspace_retention_policy_mutation();
ALTER TABLE outbox_events DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
 aggregate_type IN ('audit_export','workspace_data_export','workspace_email_invitation','workspace_support_access','workspace_retention_policy','work','detection','case','case_capture','case_evidence_attachment','case_response','case_response_delivery','vault_file','license','license_template','license_document','license_signature_envelope','evidence_package','notification','workspace_deletion')
);
`;
export const WORKS_KEYSET_SQL = `
DROP INDEX IF EXISTS works_workspace_updated_idx;
CREATE INDEX works_workspace_updated_idx ON works (workspace_id, updated_at DESC, id DESC);
`;
export const CORE_LISTS_KEYSET_SQL = `
DROP INDEX IF EXISTS detections_workspace_seen_idx;
CREATE INDEX detections_workspace_seen_idx
  ON detections (workspace_id, last_seen_at DESC, id DESC);

DROP INDEX IF EXISTS detections_work_seen_idx;
CREATE INDEX detections_work_seen_idx
  ON detections (workspace_id, work_id, last_seen_at DESC, id DESC);

DROP INDEX IF EXISTS rights_cases_workspace_updated_idx;
CREATE INDEX rights_cases_workspace_updated_idx
  ON rights_cases (workspace_id, updated_at DESC, id DESC);

DROP INDEX IF EXISTS vault_files_work_version_idx;
CREATE INDEX vault_files_work_version_idx
  ON vault_files (workspace_id, work_id, version_number ASC, id ASC);
`;
export const CASE_DETAILS_SQL = `
ALTER TABLE rights_cases
  ADD COLUMN IF NOT EXISTS counterparty_name text,
  ADD COLUMN IF NOT EXISTS counterparty_platform text,
  ADD COLUMN IF NOT EXISTS counterparty_email text,
  ADD COLUMN IF NOT EXISTS counterparty_contact_url text,
  ADD COLUMN IF NOT EXISTS resolution_reason text,
  ADD COLUMN IF NOT EXISTS resolution_outcome text,
  ADD COLUMN IF NOT EXISTS resolution_recorded_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolution_recorded_by_subject text;

ALTER TABLE rights_cases
  ADD CONSTRAINT rights_cases_counterparty_shape_check CHECK (
    (counterparty_name IS NULL OR char_length(counterparty_name) BETWEEN 1 AND 200) AND
    (counterparty_platform IS NULL OR char_length(counterparty_platform) BETWEEN 1 AND 200) AND
    (counterparty_email IS NULL OR char_length(counterparty_email) BETWEEN 3 AND 320) AND
    (counterparty_contact_url IS NULL OR char_length(counterparty_contact_url) BETWEEN 1 AND 4096)
  );

ALTER TABLE rights_cases
  ADD CONSTRAINT rights_cases_resolution_shape_check CHECK (
    (
      resolution_reason IS NULL AND resolution_outcome IS NULL AND
      resolution_recorded_at IS NULL AND resolution_recorded_by_subject IS NULL
    ) OR (
      resolution_reason IS NOT NULL AND char_length(resolution_reason) BETWEEN 1 AND 500 AND
      resolution_outcome IS NOT NULL AND char_length(resolution_outcome) BETWEEN 1 AND 2000 AND
      resolution_recorded_at IS NOT NULL AND resolution_recorded_by_subject IS NOT NULL AND
      status IN ('resolved', 'closed_no_action')
    )
  );

ALTER TABLE case_timeline_events
  DROP CONSTRAINT IF EXISTS case_timeline_events_event_type_check;
ALTER TABLE case_timeline_events
  ADD CONSTRAINT case_timeline_events_event_type_check CHECK (
    event_type IN ('created', 'details_updated', 'status_changed')
  );

CREATE OR REPLACE FUNCTION guard_rights_case_resolution()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.resolution_recorded_at IS NOT NULL AND (
    NEW.resolution_reason IS DISTINCT FROM OLD.resolution_reason OR
    NEW.resolution_outcome IS DISTINCT FROM OLD.resolution_outcome OR
    NEW.resolution_recorded_at IS DISTINCT FROM OLD.resolution_recorded_at OR
    NEW.resolution_recorded_by_subject IS DISTINCT FROM OLD.resolution_recorded_by_subject
  ) THEN
    RAISE EXCEPTION 'rights case resolution is immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rights_cases_resolution_immutable ON rights_cases;
CREATE TRIGGER rights_cases_resolution_immutable
BEFORE UPDATE ON rights_cases
FOR EACH ROW
EXECUTE FUNCTION guard_rights_case_resolution();
`;

export const DETECTION_NOTIFICATIONS_SQL = `
ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS detection_created_in_app boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS detection_created_email boolean NOT NULL DEFAULT false;

ALTER TABLE notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_email_channel_check,
  DROP CONSTRAINT IF EXISTS notification_preferences_check;
ALTER TABLE notification_preferences
  ADD CONSTRAINT notification_preferences_email_channel_check CHECK (
    NOT (license_expiry_email OR detection_created_email) OR email IS NOT NULL
  );

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS detection_id text,
  ADD COLUMN IF NOT EXISTS work_id text,
  ALTER COLUMN license_id DROP NOT NULL,
  ALTER COLUMN valid_until DROP NOT NULL;

ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check,
  DROP CONSTRAINT IF EXISTS notifications_content_shape_check,
  DROP CONSTRAINT IF EXISTS notifications_workspace_id_detection_id_fkey,
  DROP CONSTRAINT IF EXISTS notifications_workspace_id_work_id_fkey;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check CHECK (
    type IN ('detection_created', 'license_expiring')
  ),
  ADD CONSTRAINT notifications_content_shape_check CHECK (
    (
      type = 'license_expiring' AND license_id IS NOT NULL AND
      valid_until IS NOT NULL AND detection_id IS NULL AND work_id IS NULL
    ) OR (
      type = 'detection_created' AND detection_id IS NOT NULL AND
      work_id IS NOT NULL AND license_id IS NULL AND valid_until IS NULL
    )
  ),
  ADD CONSTRAINT notifications_workspace_id_detection_id_fkey
    FOREIGN KEY (workspace_id, detection_id)
    REFERENCES detections (workspace_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT notifications_workspace_id_work_id_fkey
    FOREIGN KEY (workspace_id, work_id)
    REFERENCES works (workspace_id, id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS notifications_detection_idx
  ON notifications (workspace_id, detection_id, recipient_subject);

CREATE OR REPLACE FUNCTION enforce_notification_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.recipient_subject IS DISTINCT FROM NEW.recipient_subject OR
     OLD.type IS DISTINCT FROM NEW.type OR
     OLD.license_id IS DISTINCT FROM NEW.license_id OR
     OLD.detection_id IS DISTINCT FROM NEW.detection_id OR
     OLD.work_id IS DISTINCT FROM NEW.work_id OR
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
`;

export const WORK_AI_DISCLOSURE_SQL = `
DROP TRIGGER IF EXISTS work_metadata_revision_immutable
  ON work_metadata_revisions;

ALTER TABLE works
  ADD COLUMN IF NOT EXISTS ai_classification text NOT NULL DEFAULT 'not_declared',
  ADD COLUMN IF NOT EXISTS ai_tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ai_process_note text,
  ADD COLUMN IF NOT EXISTS ai_declared_by_subject text,
  ADD COLUMN IF NOT EXISTS ai_declared_at timestamptz;
UPDATE works SET
  ai_declared_by_subject = COALESCE(ai_declared_by_subject, created_by_subject),
  ai_declared_at = COALESCE(ai_declared_at, created_at)
WHERE ai_declared_by_subject IS NULL OR ai_declared_at IS NULL;
ALTER TABLE works
  ALTER COLUMN ai_declared_by_subject SET NOT NULL,
  ALTER COLUMN ai_declared_at SET NOT NULL,
  ADD CONSTRAINT works_ai_disclosure_check CHECK (
    ai_classification IN ('human','ai_assisted','ai_generated','mixed','not_declared') AND
    jsonb_typeof(ai_tools) = 'array' AND jsonb_array_length(ai_tools) <= 20 AND
    (ai_process_note IS NULL OR char_length(ai_process_note) BETWEEN 1 AND 2000) AND
    char_length(ai_declared_by_subject) BETWEEN 1 AND 500 AND
    ai_declared_at <= updated_at
  );

ALTER TABLE work_metadata_revisions
  ADD COLUMN IF NOT EXISTS ai_classification text NOT NULL DEFAULT 'not_declared',
  ADD COLUMN IF NOT EXISTS ai_tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ai_process_note text,
  ADD COLUMN IF NOT EXISTS ai_declared_by_subject text,
  ADD COLUMN IF NOT EXISTS ai_declared_at timestamptz;
UPDATE work_metadata_revisions SET
  ai_declared_by_subject = COALESCE(ai_declared_by_subject, changed_by_subject),
  ai_declared_at = COALESCE(ai_declared_at, changed_at)
WHERE ai_declared_by_subject IS NULL OR ai_declared_at IS NULL;
ALTER TABLE work_metadata_revisions
  ALTER COLUMN ai_declared_by_subject SET NOT NULL,
  ALTER COLUMN ai_declared_at SET NOT NULL,
  ADD CONSTRAINT work_metadata_revisions_ai_disclosure_check CHECK (
    ai_classification IN ('human','ai_assisted','ai_generated','mixed','not_declared') AND
    jsonb_typeof(ai_tools) = 'array' AND jsonb_array_length(ai_tools) <= 20 AND
    (ai_process_note IS NULL OR char_length(ai_process_note) BETWEEN 1 AND 2000) AND
    char_length(ai_declared_by_subject) BETWEEN 1 AND 500 AND
    ai_declared_at <= changed_at
  );

CREATE OR REPLACE FUNCTION enforce_work_provenance_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE metadata_changed boolean;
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
    OLD.publication_urls IS DISTINCT FROM NEW.publication_urls OR
    OLD.ai_classification IS DISTINCT FROM NEW.ai_classification OR
    OLD.ai_tools IS DISTINCT FROM NEW.ai_tools OR
    OLD.ai_process_note IS DISTINCT FROM NEW.ai_process_note OR
    OLD.ai_declared_by_subject IS DISTINCT FROM NEW.ai_declared_by_subject OR
    OLD.ai_declared_at IS DISTINCT FROM NEW.ai_declared_at;
  IF metadata_changed AND NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
    RAISE EXCEPTION 'work metadata change requires the next revision';
  END IF;
  IF NOT metadata_changed AND NEW.current_revision_number <> OLD.current_revision_number THEN
    RAISE EXCEPTION 'work revision cannot advance without metadata changes';
  END IF;
  IF metadata_changed AND NOT EXISTS (
    SELECT 1 FROM work_metadata_revisions revision
    WHERE revision.workspace_id = NEW.workspace_id
      AND revision.work_id = NEW.id
      AND revision.revision_number = NEW.current_revision_number
      AND revision.title IS NOT DISTINCT FROM NEW.title
      AND revision.description IS NOT DISTINCT FROM NEW.description
      AND revision.authored_at IS NOT DISTINCT FROM NEW.authored_at
      AND revision.first_published_at IS NOT DISTINCT FROM NEW.first_published_at
      AND revision.publication_urls IS NOT DISTINCT FROM NEW.publication_urls
      AND revision.ai_classification IS NOT DISTINCT FROM NEW.ai_classification
      AND revision.ai_tools IS NOT DISTINCT FROM NEW.ai_tools
      AND revision.ai_process_note IS NOT DISTINCT FROM NEW.ai_process_note
      AND revision.ai_declared_by_subject IS NOT DISTINCT FROM NEW.ai_declared_by_subject
      AND revision.ai_declared_at IS NOT DISTINCT FROM NEW.ai_declared_at
  ) THEN
    RAISE EXCEPTION 'work metadata revision snapshot is missing';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER work_metadata_revision_immutable
BEFORE UPDATE ON work_metadata_revisions
FOR EACH ROW
EXECUTE FUNCTION prevent_work_metadata_revision_update();
`;

export const VAULT_FILE_VISIBILITY_SQL = `
ALTER TABLE vault_files
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'monitoring',
  ADD COLUMN IF NOT EXISTS visibility_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS visibility_changed_by_subject text;

UPDATE vault_files SET
  visibility_changed_at = COALESCE(visibility_changed_at, created_at),
  visibility_changed_by_subject = COALESCE(
    visibility_changed_by_subject,
    'legacy-migration'
  )
WHERE visibility_changed_at IS NULL OR visibility_changed_by_subject IS NULL;

ALTER TABLE vault_files
  ALTER COLUMN visibility_changed_at SET NOT NULL,
  ALTER COLUMN visibility_changed_by_subject SET NOT NULL,
  ADD CONSTRAINT vault_files_visibility_check CHECK (
    visibility IN ('private', 'monitoring', 'public') AND
    char_length(visibility_changed_by_subject) BETWEEN 1 AND 500 AND
    visibility_changed_at >= created_at AND
    visibility_changed_at <= updated_at
  );

CREATE INDEX IF NOT EXISTS vault_files_monitoring_visibility_idx
  ON vault_files (workspace_id, work_id, version_number DESC, id DESC)
  WHERE status = 'available' AND visibility IN ('monitoring', 'public');

CREATE OR REPLACE FUNCTION enforce_vault_file_visibility_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.visibility IS NOT DISTINCT FROM NEW.visibility AND (
    OLD.visibility_changed_at IS DISTINCT FROM NEW.visibility_changed_at OR
    OLD.visibility_changed_by_subject IS DISTINCT FROM
      NEW.visibility_changed_by_subject
  ) THEN
    RAISE EXCEPTION 'vault file visibility audit cannot change without visibility';
  END IF;
  IF OLD.visibility IS DISTINCT FROM NEW.visibility AND (
    NEW.visibility_changed_at < OLD.visibility_changed_at OR
    NEW.updated_at < NEW.visibility_changed_at OR
    char_length(NEW.visibility_changed_by_subject) NOT BETWEEN 1 AND 500
  ) THEN
    RAISE EXCEPTION 'vault file visibility transition is invalid';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vault_file_visibility_transition ON vault_files;
CREATE TRIGGER vault_file_visibility_transition
BEFORE UPDATE ON vault_files
FOR EACH ROW EXECUTE FUNCTION enforce_vault_file_visibility_transition();
`;

export const WORK_MONITORING_CONFIGURATION_SQL = `
ALTER TABLE works
  ADD COLUMN IF NOT EXISTS monitoring_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS monitoring_interval_minutes integer NOT NULL DEFAULT 1440,
  ADD COLUMN IF NOT EXISTS monitoring_configuration_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS monitoring_configuration_changed_by_subject text;

UPDATE works SET
  monitoring_configuration_changed_at = COALESCE(
    monitoring_configuration_changed_at,
    created_at
  ),
  monitoring_configuration_changed_by_subject = COALESCE(
    monitoring_configuration_changed_by_subject,
    created_by_subject,
    'legacy-migration'
  )
WHERE monitoring_configuration_changed_at IS NULL
   OR monitoring_configuration_changed_by_subject IS NULL;

ALTER TABLE works
  ALTER COLUMN monitoring_configuration_changed_at SET NOT NULL,
  ALTER COLUMN monitoring_configuration_changed_by_subject SET NOT NULL,
  ADD CONSTRAINT works_monitoring_configuration_check CHECK (
    monitoring_interval_minutes BETWEEN 60 AND 43200 AND
    char_length(monitoring_configuration_changed_by_subject)
      BETWEEN 1 AND 500 AND
    monitoring_configuration_changed_at >= created_at AND
    monitoring_configuration_changed_at <= updated_at
  );

CREATE INDEX IF NOT EXISTS works_monitoring_schedule_idx
  ON works (monitoring_interval_minutes, updated_at, id)
  WHERE status = 'active' AND monitoring_enabled;

CREATE OR REPLACE FUNCTION enforce_work_monitoring_configuration_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.monitoring_enabled IS NOT DISTINCT FROM NEW.monitoring_enabled AND
     OLD.monitoring_interval_minutes IS NOT DISTINCT FROM
       NEW.monitoring_interval_minutes AND (
       OLD.monitoring_configuration_changed_at IS DISTINCT FROM
         NEW.monitoring_configuration_changed_at OR
       OLD.monitoring_configuration_changed_by_subject IS DISTINCT FROM
         NEW.monitoring_configuration_changed_by_subject
     ) THEN
    RAISE EXCEPTION 'work monitoring audit cannot change without configuration';
  END IF;
  IF (
    OLD.monitoring_enabled IS DISTINCT FROM NEW.monitoring_enabled OR
    OLD.monitoring_interval_minutes IS DISTINCT FROM
      NEW.monitoring_interval_minutes
  ) AND (
    NEW.monitoring_configuration_changed_at <
      OLD.monitoring_configuration_changed_at OR
    NEW.monitoring_configuration_changed_at > NEW.updated_at OR
    char_length(NEW.monitoring_configuration_changed_by_subject)
      NOT BETWEEN 1 AND 500
  ) THEN
    RAISE EXCEPTION 'work monitoring configuration transition is invalid';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS work_monitoring_configuration_transition ON works;
CREATE TRIGGER work_monitoring_configuration_transition
BEFORE UPDATE ON works
FOR EACH ROW EXECUTE FUNCTION enforce_work_monitoring_configuration_transition();
`;

export const SUBSCRIPTION_USAGE_SQL = `
CREATE TABLE workspace_subscriptions (
  workspace_id text PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('free','creator','pro','studio','custom')),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','canceled')),
  max_works integer CHECK (max_works IS NULL OR max_works > 0),
  max_storage_bytes bigint CHECK (max_storage_bytes IS NULL OR max_storage_bytes > 0),
  max_monthly_monitoring_runs integer CHECK (
    max_monthly_monitoring_runs IS NULL OR max_monthly_monitoring_runs >= 0
  ),
  minimum_monitoring_interval_minutes integer NOT NULL CHECK (
    minimum_monitoring_interval_minutes BETWEEN 60 AND 43200
  ),
  provider_customer_id text,
  provider_subscription_id text,
  effective_at timestamptz NOT NULL,
  changed_by_subject text NOT NULL CHECK (
    char_length(changed_by_subject) BETWEEN 1 AND 500
  ),
  updated_at timestamptz NOT NULL CHECK (updated_at >= effective_at),
  CHECK (
    (provider_subscription_id IS NULL) OR (provider_customer_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX workspace_subscriptions_provider_subscription_idx
  ON workspace_subscriptions(provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;

ALTER TABLE workspace_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_subscriptions_workspace_isolation
  ON workspace_subscriptions
  USING (workspace_id = current_setting('app.workspace_id', true))
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true));

CREATE OR REPLACE FUNCTION enforce_subscription_work_limit()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE subscription workspace_subscriptions%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('subscription:' || NEW.workspace_id, 0));
  SELECT * INTO subscription FROM workspace_subscriptions
    WHERE workspace_id = NEW.workspace_id;
  IF FOUND THEN
    IF subscription.status NOT IN ('active','trialing') THEN
      RAISE EXCEPTION 'active subscription required for work creation';
    END IF;
    IF subscription.max_works IS NOT NULL AND
       (SELECT count(*) FROM works WHERE workspace_id = NEW.workspace_id) >=
         subscription.max_works THEN
      RAISE EXCEPTION 'subscription work limit exceeded';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_work_limit
BEFORE INSERT ON works
FOR EACH ROW EXECUTE FUNCTION enforce_subscription_work_limit();

CREATE OR REPLACE FUNCTION enforce_subscription_monitoring_interval()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE subscription workspace_subscriptions%ROWTYPE;
BEGIN
  SELECT * INTO subscription FROM workspace_subscriptions
    WHERE workspace_id = NEW.workspace_id;
  IF FOUND AND NEW.monitoring_enabled AND (
    subscription.status NOT IN ('active','trialing') OR
    NEW.monitoring_interval_minutes <
      subscription.minimum_monitoring_interval_minutes
  ) THEN
    RAISE EXCEPTION 'subscription monitoring entitlement exceeded';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_monitoring_interval
BEFORE INSERT OR UPDATE OF monitoring_enabled, monitoring_interval_minutes
ON works FOR EACH ROW EXECUTE FUNCTION enforce_subscription_monitoring_interval();

CREATE OR REPLACE FUNCTION enforce_subscription_storage_limit()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE subscription workspace_subscriptions%ROWTYPE;
DECLARE used_bytes bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('subscription:' || NEW.workspace_id, 0));
  SELECT * INTO subscription FROM workspace_subscriptions
    WHERE workspace_id = NEW.workspace_id;
  IF FOUND AND subscription.max_storage_bytes IS NOT NULL THEN
    SELECT COALESCE(sum(COALESCE(actual_size_bytes, expected_size_bytes)), 0)
      INTO used_bytes FROM vault_files WHERE workspace_id = NEW.workspace_id;
    IF used_bytes + NEW.expected_size_bytes > subscription.max_storage_bytes THEN
      RAISE EXCEPTION 'subscription storage limit exceeded';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_storage_limit
BEFORE INSERT ON vault_files
FOR EACH ROW EXECUTE FUNCTION enforce_subscription_storage_limit();
`;

export const CASE_STATE_LEDGER_GUARD_SQL = `
ALTER TABLE case_timeline_events
  ADD CONSTRAINT case_timeline_events_from_status_check CHECK (
    from_status IS NULL OR from_status IN (
      'new',
      'reviewing',
      'contact_prepared',
      'sent',
      'waiting',
      'resolved',
      'closed_no_action'
    )
  ),
  ADD CONSTRAINT case_timeline_events_to_status_check CHECK (
    to_status IN (
      'new',
      'reviewing',
      'contact_prepared',
      'sent',
      'waiting',
      'resolved',
      'closed_no_action'
    )
  ),
  ADD CONSTRAINT case_timeline_events_shape_check CHECK (
    (
      event_type = 'created' AND
      sequence_number = 1 AND
      from_status IS NULL AND
      to_status = 'new'
    ) OR (
      event_type = 'details_updated' AND
      sequence_number > 1 AND
      from_status IS NULL
    ) OR (
      event_type = 'status_changed' AND
      sequence_number > 1 AND
      from_status IS NOT NULL AND
      from_status <> to_status AND (
        (from_status = 'new' AND to_status IN ('reviewing', 'closed_no_action')) OR
        (from_status = 'reviewing' AND to_status IN (
          'contact_prepared', 'resolved', 'closed_no_action'
        )) OR
        (from_status = 'contact_prepared' AND to_status IN (
          'reviewing', 'sent', 'closed_no_action'
        )) OR
        (from_status = 'sent' AND to_status IN ('waiting', 'resolved')) OR
        (from_status = 'waiting' AND to_status IN ('contact_prepared', 'resolved'))
      )
    )
  );

CREATE OR REPLACE FUNCTION assert_rights_case_timeline_consistency(
  target_workspace_id text,
  target_case_id text
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  current_status text;
  current_updated_at timestamptz;
  event_count integer;
  first_sequence integer;
  last_sequence integer;
  invalid_event_count integer;
  latest_status text;
  latest_occurred_at timestamptz;
BEGIN
  SELECT status, updated_at
    INTO current_status, current_updated_at
  FROM rights_cases
  WHERE workspace_id = target_workspace_id AND id = target_case_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  WITH ordered_events AS (
    SELECT
      event_type,
      from_status,
      to_status,
      occurred_at,
      sequence_number,
      lag(to_status) OVER (ORDER BY sequence_number) AS previous_status
    FROM case_timeline_events
    WHERE workspace_id = target_workspace_id AND case_id = target_case_id
  )
  SELECT
    count(*)::integer,
    min(sequence_number),
    max(sequence_number),
    count(*) FILTER (WHERE NOT (
      (
        sequence_number = 1 AND
        event_type = 'created' AND
        previous_status IS NULL AND
        from_status IS NULL AND
        to_status = 'new'
      ) OR (
        sequence_number > 1 AND
        event_type = 'details_updated' AND
        from_status IS NULL AND
        to_status = previous_status
      ) OR (
        sequence_number > 1 AND
        event_type = 'status_changed' AND
        from_status = previous_status
      )
    ))::integer,
    (array_agg(to_status ORDER BY sequence_number DESC))[1],
    (array_agg(occurred_at ORDER BY sequence_number DESC))[1]
  INTO
    event_count,
    first_sequence,
    last_sequence,
    invalid_event_count,
    latest_status,
    latest_occurred_at
  FROM ordered_events;

  IF event_count = 0 OR
     first_sequence <> 1 OR
     last_sequence <> event_count OR
     invalid_event_count <> 0 OR
     latest_status IS DISTINCT FROM current_status OR
     latest_occurred_at IS DISTINCT FROM current_updated_at THEN
    RAISE EXCEPTION 'rights case timeline is inconsistent for workspace %, case %',
      target_workspace_id, target_case_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_rights_case_timeline_consistency()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM assert_rights_case_timeline_consistency(
    COALESCE(NEW.workspace_id, OLD.workspace_id),
    COALESCE(NEW.id, OLD.id)
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION enforce_case_timeline_consistency()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM assert_rights_case_timeline_consistency(
    COALESCE(NEW.workspace_id, OLD.workspace_id),
    COALESCE(NEW.case_id, OLD.case_id)
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION prevent_case_timeline_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM rights_cases
    WHERE workspace_id = OLD.workspace_id AND id = OLD.case_id
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'case timeline events are immutable';
END;
$$;

DROP TRIGGER IF EXISTS rights_case_timeline_consistency ON rights_cases;
CREATE CONSTRAINT TRIGGER rights_case_timeline_consistency
AFTER INSERT OR UPDATE ON rights_cases
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_rights_case_timeline_consistency();

DROP TRIGGER IF EXISTS case_timeline_consistency ON case_timeline_events;
CREATE CONSTRAINT TRIGGER case_timeline_consistency
AFTER INSERT OR DELETE ON case_timeline_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_case_timeline_consistency();

DROP TRIGGER IF EXISTS case_timeline_immutable ON case_timeline_events;
CREATE TRIGGER case_timeline_immutable
BEFORE UPDATE OR DELETE ON case_timeline_events
FOR EACH ROW EXECUTE FUNCTION prevent_case_timeline_mutation();

DO $$
DECLARE target record;
BEGIN
  FOR target IN SELECT workspace_id, id FROM rights_cases LOOP
    PERFORM assert_rights_case_timeline_consistency(
      target.workspace_id,
      target.id
    );
  END LOOP;
END;
$$;
`;

export const WORK_STATE_TRANSITION_GUARD_SQL = `
CREATE OR REPLACE FUNCTION enforce_work_status_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD.status = 'draft' AND NEW.status IN ('active', 'archived')) OR
    (OLD.status = 'active' AND NEW.status = 'archived') OR
    (OLD.status = 'archived' AND NEW.status = 'active')
  ) THEN
    RAISE EXCEPTION 'work status transition from % to % is invalid',
      OLD.status, NEW.status;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS work_status_transition_guard ON works;
CREATE TRIGGER work_status_transition_guard
BEFORE UPDATE OF status ON works
FOR EACH ROW EXECUTE FUNCTION enforce_work_status_transition();
`;

export const SUBSCRIPTION_REVISIONS_SQL = `
ALTER TABLE workspace_subscriptions
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS current_revision_number integer NOT NULL DEFAULT 1;

ALTER TABLE workspace_subscriptions
  ADD CONSTRAINT workspace_subscriptions_current_revision_check CHECK (
    current_revision_number > 0
  ),
  ADD CONSTRAINT workspace_subscriptions_provider_shape_check CHECK (
    (
      provider IS NULL AND provider_customer_id IS NULL AND
      provider_subscription_id IS NULL
    ) OR (
      provider IS NOT NULL AND char_length(provider) BETWEEN 1 AND 100 AND
      provider_customer_id IS NOT NULL AND
      char_length(provider_customer_id) BETWEEN 1 AND 500 AND
      provider_subscription_id IS NOT NULL AND
      char_length(provider_subscription_id) BETWEEN 1 AND 500
    )
  );

DROP INDEX IF EXISTS workspace_subscriptions_provider_subscription_idx;
CREATE UNIQUE INDEX workspace_subscriptions_provider_subscription_idx
  ON workspace_subscriptions(provider, provider_subscription_id)
  WHERE provider IS NOT NULL AND provider_subscription_id IS NOT NULL;

CREATE TABLE workspace_subscription_revisions (
  workspace_id text NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  source text NOT NULL CHECK (
    source IN ('free_default','migration_backfill','provider_webhook')
  ),
  provider text,
  provider_event_id text,
  plan text NOT NULL CHECK (plan IN ('free','creator','pro','studio','custom')),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','canceled')),
  max_works integer CHECK (max_works IS NULL OR max_works > 0),
  max_storage_bytes bigint CHECK (max_storage_bytes IS NULL OR max_storage_bytes > 0),
  max_monthly_monitoring_runs integer CHECK (
    max_monthly_monitoring_runs IS NULL OR max_monthly_monitoring_runs >= 0
  ),
  minimum_monitoring_interval_minutes integer NOT NULL CHECK (
    minimum_monitoring_interval_minutes BETWEEN 60 AND 43200
  ),
  provider_customer_id text,
  provider_subscription_id text,
  effective_at timestamptz NOT NULL,
  changed_by_subject text NOT NULL CHECK (
    char_length(changed_by_subject) BETWEEN 1 AND 500
  ),
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, revision_number),
  FOREIGN KEY (workspace_id) REFERENCES workspace_subscriptions(workspace_id)
    ON DELETE CASCADE,
  CHECK (
    (
      source = 'free_default' AND revision_number = 1 AND
      provider IS NULL AND provider_event_id IS NULL AND
      provider_customer_id IS NULL AND provider_subscription_id IS NULL
    ) OR source = 'migration_backfill' OR (
      source = 'provider_webhook' AND
      provider IS NOT NULL AND char_length(provider) BETWEEN 1 AND 100 AND
      provider_event_id IS NOT NULL AND
      char_length(provider_event_id) BETWEEN 1 AND 500 AND
      provider_customer_id IS NOT NULL AND
      char_length(provider_customer_id) BETWEEN 1 AND 500 AND
      provider_subscription_id IS NOT NULL AND
      char_length(provider_subscription_id) BETWEEN 1 AND 500
    )
  )
);

INSERT INTO workspace_subscription_revisions (
  workspace_id, revision_number, source, provider, provider_event_id,
  plan, status, max_works, max_storage_bytes, max_monthly_monitoring_runs,
  minimum_monitoring_interval_minutes, provider_customer_id,
  provider_subscription_id, effective_at, changed_by_subject, recorded_at
)
SELECT
  workspace_id,
  current_revision_number,
  CASE
    WHEN plan = 'free' AND provider_customer_id IS NULL AND
      provider_subscription_id IS NULL THEN 'free_default'
    ELSE 'migration_backfill'
  END,
  provider,
  NULL,
  plan,
  status,
  max_works,
  max_storage_bytes,
  max_monthly_monitoring_runs,
  minimum_monitoring_interval_minutes,
  provider_customer_id,
  provider_subscription_id,
  effective_at,
  changed_by_subject,
  updated_at
FROM workspace_subscriptions
ON CONFLICT (workspace_id, revision_number) DO NOTHING;

CREATE TABLE subscription_provider_events (
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  provider_event_id text NOT NULL CHECK (
    char_length(provider_event_id) BETWEEN 1 AND 500
  ),
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider_customer_id text NOT NULL CHECK (
    char_length(provider_customer_id) BETWEEN 1 AND 500
  ),
  provider_subscription_id text NOT NULL CHECK (
    char_length(provider_subscription_id) BETWEEN 1 AND 500
  ),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  applied boolean NOT NULL,
  ignored_reason text CHECK (ignored_reason IN ('stale')),
  applied_revision_number integer,
  PRIMARY KEY (provider, provider_event_id),
  FOREIGN KEY (workspace_id, applied_revision_number)
    REFERENCES workspace_subscription_revisions(workspace_id, revision_number)
    ON DELETE RESTRICT,
  CHECK (
    (applied AND ignored_reason IS NULL AND applied_revision_number IS NOT NULL) OR
    (NOT applied AND ignored_reason IS NOT NULL AND applied_revision_number IS NULL)
  )
);

CREATE INDEX subscription_provider_events_workspace_time_idx
  ON subscription_provider_events(workspace_id, occurred_at DESC, provider_event_id DESC);

ALTER TABLE workspace_subscription_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_subscription_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_subscription_revisions_workspace_isolation
  ON workspace_subscription_revisions
  USING (workspace_id = current_setting('app.workspace_id', true))
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true));

ALTER TABLE subscription_provider_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_provider_events FORCE ROW LEVEL SECURITY;
CREATE POLICY subscription_provider_events_workspace_isolation
  ON subscription_provider_events
  USING (workspace_id = current_setting('app.workspace_id', true))
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true));

CREATE OR REPLACE FUNCTION prevent_subscription_revision_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'subscription revisions are immutable';
END;
$$;

CREATE TRIGGER subscription_revision_immutable
BEFORE UPDATE OR DELETE ON workspace_subscription_revisions
FOR EACH ROW EXECUTE FUNCTION prevent_subscription_revision_mutation();

CREATE OR REPLACE FUNCTION prevent_subscription_provider_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'subscription provider events are immutable';
END;
$$;

CREATE TRIGGER subscription_provider_event_immutable
BEFORE UPDATE OR DELETE ON subscription_provider_events
FOR EACH ROW EXECUTE FUNCTION prevent_subscription_provider_event_mutation();

CREATE OR REPLACE FUNCTION enforce_subscription_current_revision()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'subscription workspace identity is immutable';
  END IF;
  IF NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
    RAISE EXCEPTION 'subscription revision must advance by one';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM workspace_subscription_revisions revision
    WHERE revision.workspace_id = NEW.workspace_id
      AND revision.revision_number = NEW.current_revision_number
      AND revision.plan = NEW.plan
      AND revision.status = NEW.status
      AND revision.max_works IS NOT DISTINCT FROM NEW.max_works
      AND revision.max_storage_bytes IS NOT DISTINCT FROM NEW.max_storage_bytes
      AND revision.max_monthly_monitoring_runs IS NOT DISTINCT FROM
        NEW.max_monthly_monitoring_runs
      AND revision.minimum_monitoring_interval_minutes =
        NEW.minimum_monitoring_interval_minutes
      AND revision.provider IS NOT DISTINCT FROM NEW.provider
      AND revision.provider_customer_id IS NOT DISTINCT FROM
        NEW.provider_customer_id
      AND revision.provider_subscription_id IS NOT DISTINCT FROM
        NEW.provider_subscription_id
      AND revision.effective_at = NEW.effective_at
      AND revision.changed_by_subject = NEW.changed_by_subject
      AND revision.recorded_at = NEW.updated_at
  ) THEN
    RAISE EXCEPTION 'subscription revision snapshot is missing';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER subscription_current_revision_guard
BEFORE UPDATE ON workspace_subscriptions
FOR EACH ROW EXECUTE FUNCTION enforce_subscription_current_revision();
`;

export const SUBSCRIPTION_OUTBOX_SQL = `
ALTER TABLE outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (
    aggregate_type IN (
      'audit_export',
      'workspace_data_export',
      'workspace_email_invitation',
      'workspace_support_access',
      'workspace_retention_policy',
      'work',
      'detection',
      'case',
      'case_capture',
      'case_evidence_attachment',
      'case_response',
      'case_response_delivery',
      'vault_file',
      'license',
      'license_template',
      'license_document',
      'license_signature_envelope',
      'evidence_package',
      'notification',
      'workspace_deletion',
      'subscription'
    )
  );
`;

export const CASE_CAPTURE_ARTIFACTS_SQL = `
CREATE TABLE case_capture_artifacts (
  workspace_id text NOT NULL,
  capture_id text NOT NULL,
  artifact_kind text NOT NULL CHECK (
    artifact_kind IN ('snapshot','screenshot','dom','response_headers','pdf')
  ),
  content_type text NOT NULL CHECK (
    content_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
  ),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  object_key text NOT NULL CHECK (char_length(object_key) BETWEEN 1 AND 2000),
  captured_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, capture_id, artifact_kind),
  UNIQUE (object_key),
  FOREIGN KEY (workspace_id, capture_id)
    REFERENCES case_captures(workspace_id, id) ON DELETE CASCADE,
  CHECK (
    (artifact_kind = 'screenshot' AND content_type = 'image/png') OR
    (artifact_kind = 'dom' AND content_type IN ('text/html','application/xhtml+xml')) OR
    (artifact_kind = 'response_headers' AND content_type = 'application/json') OR
    (artifact_kind = 'pdf' AND content_type = 'application/pdf') OR
    artifact_kind = 'snapshot'
  )
);

INSERT INTO case_capture_artifacts (
  workspace_id, capture_id, artifact_kind, content_type, size_bytes,
  sha256, object_key, captured_at
)
SELECT
  workspace_id,
  id,
  CASE WHEN capture_type = 'http_snapshot' THEN 'snapshot' ELSE 'screenshot' END,
  content_type,
  size_bytes,
  sha256,
  object_key,
  captured_at
FROM case_captures
WHERE status = 'captured'
ON CONFLICT (workspace_id, capture_id, artifact_kind) DO NOTHING;

ALTER TABLE case_capture_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_capture_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY case_capture_artifacts_workspace_isolation
  ON case_capture_artifacts
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));

CREATE OR REPLACE FUNCTION prevent_case_capture_artifact_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'case capture artifacts are immutable';
END;
$$;

CREATE TRIGGER case_capture_artifact_immutable
BEFORE UPDATE ON case_capture_artifacts
FOR EACH ROW EXECUTE FUNCTION prevent_case_capture_artifact_update();

CREATE OR REPLACE FUNCTION enforce_case_capture_artifact_set()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  capture_record case_captures%ROWTYPE;
  artifact_count integer;
  required_count integer;
  primary_kind text;
BEGIN
  SELECT * INTO capture_record
  FROM case_captures
  WHERE workspace_id = NEW.workspace_id AND id = NEW.capture_id;
  IF NOT FOUND OR capture_record.status <> 'captured' THEN
    RAISE EXCEPTION 'case capture artifacts require a captured parent';
  END IF;

  primary_kind := CASE
    WHEN capture_record.capture_type = 'http_snapshot' THEN 'snapshot'
    ELSE 'screenshot'
  END;
  required_count := CASE
    WHEN capture_record.capture_type = 'authenticated_browser_screenshot' THEN 4
    ELSE 1
  END;
  SELECT count(*)::integer INTO artifact_count
  FROM case_capture_artifacts
  WHERE workspace_id = NEW.workspace_id AND capture_id = NEW.capture_id;

  IF artifact_count <> required_count OR NOT EXISTS (
    SELECT 1 FROM case_capture_artifacts artifact
    WHERE artifact.workspace_id = NEW.workspace_id
      AND artifact.capture_id = NEW.capture_id
      AND artifact.artifact_kind = primary_kind
      AND artifact.content_type = capture_record.content_type
      AND artifact.size_bytes = capture_record.size_bytes
      AND artifact.sha256 = capture_record.sha256
      AND artifact.object_key = capture_record.object_key
      AND artifact.captured_at = capture_record.captured_at
  ) THEN
    RAISE EXCEPTION 'case capture primary artifact does not match capture ledger';
  END IF;

  IF capture_record.capture_type = 'authenticated_browser_screenshot' AND EXISTS (
    SELECT required.kind
    FROM (VALUES ('screenshot'), ('dom'), ('response_headers'), ('pdf')) AS required(kind)
    WHERE NOT EXISTS (
      SELECT 1 FROM case_capture_artifacts artifact
      WHERE artifact.workspace_id = NEW.workspace_id
        AND artifact.capture_id = NEW.capture_id
        AND artifact.artifact_kind = required.kind
    )
  ) THEN
    RAISE EXCEPTION 'authenticated case capture artifact set is incomplete';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER case_capture_artifact_set_guard
AFTER INSERT ON case_capture_artifacts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_case_capture_artifact_set();

CREATE OR REPLACE FUNCTION enforce_case_capture_artifact_set_from_capture()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  artifact_count integer;
  required_count integer;
  primary_kind text;
BEGIN
  IF NEW.status <> 'captured' THEN
    RETURN NEW;
  END IF;
  primary_kind := CASE
    WHEN NEW.capture_type = 'http_snapshot' THEN 'snapshot'
    ELSE 'screenshot'
  END;
  required_count := CASE
    WHEN NEW.capture_type = 'authenticated_browser_screenshot' THEN 4
    ELSE 1
  END;
  SELECT count(*)::integer INTO artifact_count
  FROM case_capture_artifacts
  WHERE workspace_id = NEW.workspace_id AND capture_id = NEW.id;
  IF artifact_count <> required_count OR NOT EXISTS (
    SELECT 1 FROM case_capture_artifacts artifact
    WHERE artifact.workspace_id = NEW.workspace_id
      AND artifact.capture_id = NEW.id
      AND artifact.artifact_kind = primary_kind
      AND artifact.content_type = NEW.content_type
      AND artifact.size_bytes = NEW.size_bytes
      AND artifact.sha256 = NEW.sha256
      AND artifact.object_key = NEW.object_key
      AND artifact.captured_at = NEW.captured_at
  ) THEN
    RAISE EXCEPTION 'case capture artifact ledger is incomplete';
  END IF;
  IF NEW.capture_type = 'authenticated_browser_screenshot' AND EXISTS (
    SELECT required.kind
    FROM (VALUES ('screenshot'), ('dom'), ('response_headers'), ('pdf')) AS required(kind)
    WHERE NOT EXISTS (
      SELECT 1 FROM case_capture_artifacts artifact
      WHERE artifact.workspace_id = NEW.workspace_id
        AND artifact.capture_id = NEW.id
        AND artifact.artifact_kind = required.kind
    )
  ) THEN
    RAISE EXCEPTION 'authenticated case capture artifact set is incomplete';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER case_capture_artifact_parent_guard
AFTER UPDATE OF status ON case_captures
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_case_capture_artifact_set_from_capture();
`;

export const CASE_CAPTURE_ARTIFACT_GUARD_SQL = `
CREATE OR REPLACE FUNCTION enforce_case_capture_artifact_set_from_capture()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  artifact_count integer;
  required_count integer;
  primary_kind text;
BEGIN
  IF NEW.status <> 'captured' THEN
    RETURN NEW;
  END IF;
  primary_kind := CASE
    WHEN NEW.capture_type = 'http_snapshot' THEN 'snapshot'
    ELSE 'screenshot'
  END;
  required_count := CASE
    WHEN NEW.capture_type = 'authenticated_browser_screenshot' THEN 4
    ELSE 1
  END;
  SELECT count(*)::integer INTO artifact_count
  FROM case_capture_artifacts
  WHERE workspace_id = NEW.workspace_id AND capture_id = NEW.id;
  IF artifact_count <> required_count OR NOT EXISTS (
    SELECT 1 FROM case_capture_artifacts artifact
    WHERE artifact.workspace_id = NEW.workspace_id
      AND artifact.capture_id = NEW.id
      AND artifact.artifact_kind = primary_kind
      AND artifact.content_type = NEW.content_type
      AND artifact.size_bytes = NEW.size_bytes
      AND artifact.sha256 = NEW.sha256
      AND artifact.object_key = NEW.object_key
      AND artifact.captured_at = NEW.captured_at
  ) THEN
    RAISE EXCEPTION 'case capture artifact ledger is incomplete';
  END IF;
  IF NEW.capture_type = 'authenticated_browser_screenshot' AND EXISTS (
    SELECT required.kind
    FROM (VALUES ('screenshot'), ('dom'), ('response_headers'), ('pdf')) AS required(kind)
    WHERE NOT EXISTS (
      SELECT 1 FROM case_capture_artifacts artifact
      WHERE artifact.workspace_id = NEW.workspace_id
        AND artifact.capture_id = NEW.id
        AND artifact.artifact_kind = required.kind
    )
  ) THEN
    RAISE EXCEPTION 'authenticated case capture artifact set is incomplete';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS case_capture_artifact_parent_guard ON case_captures;
CREATE CONSTRAINT TRIGGER case_capture_artifact_parent_guard
AFTER UPDATE OF status ON case_captures
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_case_capture_artifact_set_from_capture();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_runtime') THEN
    REVOKE UPDATE, DELETE ON TABLE case_capture_artifacts
      FROM artist_guild_runtime;
  END IF;
END;
$$;
`;

export const CASE_CAPTURE_OPERATIONS_SQL = `
CREATE TABLE case_capture_cleanup_runs (
  id text PRIMARY KEY,
  cutoff_at timestamptz NOT NULL,
  started_at timestamptz NOT NULL,
  completed_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('completed', 'failed')),
  scan_cursor text,
  next_cursor text,
  scanned_count integer NOT NULL CHECK (scanned_count >= 0),
  referenced_count integer NOT NULL CHECK (referenced_count >= 0),
  deleted_count integer NOT NULL CHECK (deleted_count >= 0),
  skipped_count integer NOT NULL CHECK (skipped_count >= 0),
  error_code text,
  error_message text,
  CHECK (started_at <= completed_at),
  CHECK (referenced_count + deleted_count + skipped_count = scanned_count),
  CHECK (
    (status = 'completed' AND error_code IS NULL AND error_message IS NULL) OR
    (status = 'failed' AND error_code IS NOT NULL AND error_message IS NOT NULL)
  )
);
CREATE INDEX case_capture_cleanup_runs_completed_idx
  ON case_capture_cleanup_runs (completed_at DESC, id DESC);
CREATE OR REPLACE FUNCTION reject_case_capture_cleanup_run_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'case capture cleanup run is immutable';
END;
$$;
CREATE TRIGGER case_capture_cleanup_runs_immutable
BEFORE UPDATE OR DELETE ON case_capture_cleanup_runs
FOR EACH ROW EXECUTE FUNCTION reject_case_capture_cleanup_run_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_runtime') THEN
    REVOKE UPDATE, DELETE ON TABLE case_capture_cleanup_runs
      FROM artist_guild_runtime;
  END IF;
END;
$$;
`;

export const CASE_CAPTURE_OPERATIONS_INDEXES_SQL = `
CREATE INDEX case_captures_workspace_requested_operations_idx
  ON case_captures (workspace_id, requested_at ASC, id ASC)
  WHERE status = 'requested';
CREATE INDEX case_captures_workspace_completed_operations_idx
  ON case_captures (workspace_id, completed_at DESC, id DESC)
  WHERE status IN ('captured', 'failed');
`;

export const SUBJECT_ACTIVITY_DISCLOSURES_SQL = `
CREATE TABLE subject_activity_disclosures (
  id text PRIMARY KEY,
  applicant_issuer text NOT NULL CHECK (char_length(applicant_issuer) BETWEEN 1 AND 500),
  applicant_subject text NOT NULL CHECK (char_length(applicant_subject) BETWEEN 1 AND 500),
  reviewer_issuer text NOT NULL CHECK (char_length(reviewer_issuer) BETWEEN 1 AND 500),
  reviewer_subject text NOT NULL CHECK (char_length(reviewer_subject) BETWEEN 1 AND 500),
  purpose text NOT NULL CHECK (purpose = 'ans_certification'),
  consent_version text NOT NULL CHECK (
    consent_version = 'artist-guild-ans-activity-disclosure-v1'
  ),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  disclosure_snapshot jsonb NOT NULL CHECK (jsonb_typeof(disclosure_snapshot) = 'object'),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
  CHECK ((disclosure_snapshot->>'schemaVersion')::integer = 1),
  CHECK ((disclosure_snapshot->>'id') = id),
  CHECK ((disclosure_snapshot->>'purpose') = purpose),
  CHECK ((disclosure_snapshot->>'issuedAt')::timestamptz = issued_at),
  CHECK ((disclosure_snapshot->>'expiresAt')::timestamptz = expires_at),
  CHECK ((disclosure_snapshot#>>'{applicant,issuer}') = applicant_issuer),
  CHECK ((disclosure_snapshot#>>'{applicant,subject}') = applicant_subject),
  CHECK ((disclosure_snapshot#>>'{reviewer,issuer}') = reviewer_issuer),
  CHECK ((disclosure_snapshot#>>'{reviewer,subject}') = reviewer_subject),
  CHECK ((disclosure_snapshot#>>'{consent,version}') = consent_version),
  CHECK ((disclosure_snapshot->>'legalMeaning') = 'server_recorded_activity_not_rights_ownership'),
  CHECK (
    disclosure_snapshot::text !~
      '"(authoredAt|firstPublishedAt|publicationUrls)"[[:space:]]*:'
  )
);

CREATE TABLE subject_activity_disclosure_revocations (
  disclosure_id text PRIMARY KEY REFERENCES subject_activity_disclosures(id) ON DELETE RESTRICT,
  revoked_by_issuer text NOT NULL CHECK (char_length(revoked_by_issuer) BETWEEN 1 AND 500),
  revoked_by_subject text NOT NULL CHECK (char_length(revoked_by_subject) BETWEEN 1 AND 500),
  revoked_at timestamptz NOT NULL
);

CREATE INDEX subject_activity_disclosures_applicant_idx
  ON subject_activity_disclosures (
    applicant_issuer, applicant_subject, issued_at DESC, id DESC
  );
CREATE INDEX subject_activity_disclosures_reviewer_active_idx
  ON subject_activity_disclosures (
    reviewer_issuer, reviewer_subject, expires_at DESC, id DESC
  );

CREATE OR REPLACE FUNCTION reject_subject_activity_disclosure_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'subject activity disclosure ledger is immutable';
END;
$$;
CREATE TRIGGER subject_activity_disclosures_immutable
BEFORE UPDATE OR DELETE ON subject_activity_disclosures
FOR EACH ROW EXECUTE FUNCTION reject_subject_activity_disclosure_mutation();
CREATE TRIGGER subject_activity_disclosure_revocations_immutable
BEFORE UPDATE OR DELETE ON subject_activity_disclosure_revocations
FOR EACH ROW EXECUTE FUNCTION reject_subject_activity_disclosure_mutation();

CREATE OR REPLACE FUNCTION enforce_subject_activity_disclosure_revocation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  owner_issuer text;
  owner_subject text;
  disclosure_issued_at timestamptz;
BEGIN
  SELECT applicant_issuer, applicant_subject, issued_at
  INTO owner_issuer, owner_subject, disclosure_issued_at
  FROM subject_activity_disclosures
  WHERE id = NEW.disclosure_id;
  IF owner_issuer IS DISTINCT FROM NEW.revoked_by_issuer OR
     owner_subject IS DISTINCT FROM NEW.revoked_by_subject OR
     NEW.revoked_at < disclosure_issued_at THEN
    RAISE EXCEPTION 'subject activity disclosure revocation identity is invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subject_activity_disclosure_revocation_guard
BEFORE INSERT ON subject_activity_disclosure_revocations
FOR EACH ROW EXECUTE FUNCTION enforce_subject_activity_disclosure_revocation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_runtime') THEN
    REVOKE UPDATE, DELETE ON TABLE subject_activity_disclosures,
      subject_activity_disclosure_revocations FROM artist_guild_runtime;
  END IF;
END;
$$;
`;

export const EVIDENCE_ED25519_SQL = `
ALTER TABLE evidence_packages
  DROP CONSTRAINT IF EXISTS evidence_packages_signature_algorithm_check;
ALTER TABLE evidence_packages
  DROP CONSTRAINT IF EXISTS evidence_packages_signature_check;

ALTER TABLE evidence_packages
  ADD CONSTRAINT evidence_packages_signature_algorithm_check CHECK (
    signature_algorithm IN ('hmac-sha256', 'ed25519')
  );
ALTER TABLE evidence_packages
  ADD CONSTRAINT evidence_packages_signature_check CHECK (
    (signature_algorithm = 'hmac-sha256' AND signature ~ '^[0-9a-f]{64}$') OR
    (signature_algorithm = 'ed25519' AND signature ~ '^[A-Za-z0-9_-]{86}$')
  );
`;

export const EVIDENCE_KMS_ED25519_SQL = `
ALTER TABLE evidence_packages
  DROP CONSTRAINT IF EXISTS evidence_packages_signature_algorithm_check;
ALTER TABLE evidence_packages
  DROP CONSTRAINT IF EXISTS evidence_packages_signature_check;

ALTER TABLE evidence_packages
  ADD CONSTRAINT evidence_packages_signature_algorithm_check CHECK (
    signature_algorithm IN (
      'hmac-sha256',
      'ed25519',
      'ed25519-sha256'
    )
  );
ALTER TABLE evidence_packages
  ADD CONSTRAINT evidence_packages_signature_check CHECK (
    (signature_algorithm = 'hmac-sha256' AND signature ~ '^[0-9a-f]{64}$') OR
    (signature_algorithm IN ('ed25519', 'ed25519-sha256') AND
      signature ~ '^[A-Za-z0-9_-]{86}$')
  );
`;

export const EVIDENCE_RFC3161_TIMESTAMP_SQL = `
ALTER TABLE evidence_packages
  ADD COLUMN timestamp_authority text,
  ADD COLUMN timestamp_commitment_sha256 text,
  ADD COLUMN timestamp_generated_at timestamptz,
  ADD COLUMN timestamp_policy_oid text,
  ADD COLUMN timestamp_serial_number text,
  ADD COLUMN timestamp_request bytea,
  ADD COLUMN timestamp_request_sha256 text,
  ADD COLUMN timestamp_response bytea,
  ADD COLUMN timestamp_response_sha256 text,
  ADD COLUMN timestamp_verified_at timestamptz;

ALTER TABLE evidence_packages
  ADD CONSTRAINT evidence_packages_timestamp_shape_check CHECK (
    (timestamp_authority IS NULL AND
      timestamp_commitment_sha256 IS NULL AND
      timestamp_generated_at IS NULL AND
      timestamp_policy_oid IS NULL AND
      timestamp_serial_number IS NULL AND
      timestamp_request IS NULL AND
      timestamp_request_sha256 IS NULL AND
      timestamp_response IS NULL AND
      timestamp_response_sha256 IS NULL AND
      timestamp_verified_at IS NULL) OR
    (timestamp_authority IS NOT NULL AND
      timestamp_commitment_sha256 IS NOT NULL AND
      timestamp_generated_at IS NOT NULL AND
      timestamp_policy_oid IS NOT NULL AND
      timestamp_serial_number IS NOT NULL AND
      timestamp_request IS NOT NULL AND
      timestamp_request_sha256 IS NOT NULL AND
      timestamp_response IS NOT NULL AND
      timestamp_response_sha256 IS NOT NULL AND
      timestamp_verified_at IS NOT NULL AND
      char_length(timestamp_authority) BETWEEN 1 AND 100 AND
      timestamp_commitment_sha256 ~ '^[0-9a-f]{64}$' AND
      timestamp_policy_oid ~ '^[0-9]+([.][0-9]+)+$' AND
      char_length(timestamp_policy_oid) <= 200 AND
      timestamp_serial_number ~ '^(0x)?[A-Fa-f0-9]{1,40}$' AND
      octet_length(timestamp_request) BETWEEN 1 AND 65536 AND
      timestamp_request_sha256 ~ '^[0-9a-f]{64}$' AND
      octet_length(timestamp_response) BETWEEN 1 AND 1048576 AND
      timestamp_response_sha256 ~ '^[0-9a-f]{64}$' AND
      timestamp_verified_at >= timestamp_generated_at)
  );
`;

export const EVIDENCE_TSA_CERTIFICATE_STATUS_SQL = `
ALTER TABLE evidence_packages
  ADD COLUMN timestamp_certificate_status jsonb;

ALTER TABLE evidence_packages
  ADD CONSTRAINT evidence_packages_timestamp_certificate_status_check CHECK (
    timestamp_certificate_status IS NULL OR
    (timestamp_authority IS NOT NULL AND
      jsonb_typeof(timestamp_certificate_status) = 'object' AND
      timestamp_certificate_status->>'method' IN ('crl', 'ocsp') AND
      timestamp_certificate_status->>'status' = 'good' AND
      timestamp_certificate_status ? 'checkedAt' AND
      timestamp_certificate_status ? 'signerCertificateBase64' AND
      timestamp_certificate_status ? 'signerCertificateSha256' AND
      timestamp_certificate_status ? 'issuerCertificateBase64' AND
      timestamp_certificate_status ? 'issuerCertificateSha256' AND
      octet_length(timestamp_certificate_status::text) BETWEEN 1 AND 8388608)
  );
`;

export const CASE_RESPONSE_INBOUND_EMAIL_SQL = `
ALTER TABLE case_response_inbound_responses
  ADD COLUMN source text NOT NULL DEFAULT 'user_recorded',
  ADD COLUMN attachment_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN provider text,
  ADD COLUMN provider_event_id text,
  ADD COLUMN payload_sha256 text,
  ADD COLUMN original_message_sha256 text,
  ADD COLUMN original_message_size_bytes bigint,
  ADD COLUMN original_message_content_type text,
  ADD COLUMN original_message_object_key text,
  ADD COLUMN original_message_stored_at timestamptz,
  ADD COLUMN body_source text,
  ADD COLUMN body_truncated boolean NOT NULL DEFAULT false;

ALTER TABLE case_response_inbound_responses
  ADD CONSTRAINT case_response_inbound_source_check CHECK (
    (source = 'user_recorded' AND jsonb_array_length(attachment_ids) = 0 AND
      provider IS NULL AND
      provider_event_id IS NULL AND payload_sha256 IS NULL AND
      original_message_sha256 IS NULL AND
      original_message_size_bytes IS NULL AND
      original_message_content_type IS NULL AND
      original_message_object_key IS NULL AND
      original_message_stored_at IS NULL AND body_source IS NULL AND
      body_truncated = false) OR
    (source = 'provider_webhook' AND channel = 'email' AND
      char_length(provider) BETWEEN 1 AND 100 AND
      char_length(provider_event_id) BETWEEN 1 AND 500 AND
      payload_sha256 ~ '^[0-9a-f]{64}$' AND
      original_message_sha256 ~ '^[0-9a-f]{64}$' AND
      original_message_size_bytes > 0 AND
      original_message_content_type = 'message/rfc822' AND
      original_message_object_key LIKE 'case-response-inbound-events/%' AND
      char_length(original_message_object_key) BETWEEN 1 AND 2000 AND
      original_message_stored_at IS NOT NULL AND
      body_source IN ('empty', 'html_sanitized', 'text_plain'))
  ),
  ADD CONSTRAINT case_response_inbound_attachment_ids_check CHECK (
    jsonb_typeof(attachment_ids) = 'array' AND
    jsonb_array_length(attachment_ids) <= 10
  );

CREATE UNIQUE INDEX case_response_inbound_provider_event_unique
  ON case_response_inbound_responses (
    workspace_id, provider, provider_event_id
  ) WHERE source = 'provider_webhook';

ALTER TABLE case_evidence_attachments
  ADD COLUMN origin text NOT NULL DEFAULT 'user_submitted',
  ADD COLUMN inbound_response_id text;
ALTER TABLE case_evidence_attachments
  ADD CONSTRAINT case_evidence_attachment_origin_check CHECK (
    (origin = 'user_submitted' AND inbound_response_id IS NULL) OR
    (origin = 'provider_inbound' AND inbound_response_id IS NOT NULL)
  ),
  ADD CONSTRAINT case_evidence_attachment_inbound_fk FOREIGN KEY (
    workspace_id, inbound_response_id
  ) REFERENCES case_response_inbound_responses (workspace_id, id)
    ON DELETE CASCADE;
CREATE INDEX case_evidence_attachment_inbound_idx
  ON case_evidence_attachments (
    workspace_id, inbound_response_id, version_number ASC, id ASC
  ) WHERE inbound_response_id IS NOT NULL;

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
     OLD.origin IS DISTINCT FROM NEW.origin OR
     OLD.inbound_response_id IS DISTINCT FROM NEW.inbound_response_id OR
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
`;

export const WORKSPACE_EMAIL_INVITATION_DELIVERIES_SQL = `
CREATE TABLE workspace_email_invitation_deliveries (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  invitation_id text NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
  status text NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  provider_message_id text,
  failure_code text,
  failure_message text,
  attempted_at timestamptz NOT NULL,
  sent_at timestamptz,
  updated_at timestamptz NOT NULL CHECK (updated_at >= attempted_at),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, invitation_id, attempt_number),
  FOREIGN KEY (workspace_id, invitation_id)
    REFERENCES workspace_email_invitations (workspace_id, id)
    ON DELETE CASCADE,
  CHECK (
    (status = 'sending' AND provider_message_id IS NULL AND
      failure_code IS NULL AND failure_message IS NULL AND sent_at IS NULL) OR
    (status = 'sent' AND char_length(provider_message_id) BETWEEN 1 AND 500 AND
      failure_code IS NULL AND failure_message IS NULL AND
      sent_at IS NOT NULL AND sent_at >= attempted_at AND updated_at = sent_at) OR
    (status = 'failed' AND provider_message_id IS NULL AND sent_at IS NULL AND
      char_length(failure_code) BETWEEN 1 AND 100 AND
      char_length(failure_message) BETWEEN 1 AND 2000)
  )
);
CREATE INDEX workspace_email_invitation_deliveries_history_idx
  ON workspace_email_invitation_deliveries (
    workspace_id, invitation_id, attempt_number ASC
  );
CREATE UNIQUE INDEX workspace_email_invitation_deliveries_sending_idx
  ON workspace_email_invitation_deliveries (workspace_id, invitation_id)
  WHERE status = 'sending';
ALTER TABLE workspace_email_invitation_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_email_invitation_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_email_invitation_deliveries_isolation
  ON workspace_email_invitation_deliveries
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), ''));
CREATE OR REPLACE FUNCTION enforce_workspace_email_invitation_delivery_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'workspace email invitation delivery records cannot be deleted';
  END IF;
  IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id OR
     OLD.invitation_id IS DISTINCT FROM NEW.invitation_id OR
     OLD.attempt_number IS DISTINCT FROM NEW.attempt_number OR
     OLD.provider IS DISTINCT FROM NEW.provider OR
     OLD.attempted_at IS DISTINCT FROM NEW.attempted_at THEN
    RAISE EXCEPTION 'workspace email invitation delivery metadata is immutable';
  END IF;
  IF OLD.status <> 'sending' OR NEW.status NOT IN ('sent', 'failed') THEN
    RAISE EXCEPTION 'workspace email invitation delivery terminal record is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workspace_email_invitation_delivery_transition
BEFORE UPDATE OR DELETE ON workspace_email_invitation_deliveries
FOR EACH ROW EXECUTE FUNCTION enforce_workspace_email_invitation_delivery_transition();
GRANT SELECT, INSERT, UPDATE ON workspace_email_invitation_deliveries
  TO artist_guild_api_runtime;
`;

export const WORKSPACE_PARTY_REF_MIGRATION_ID = "079_workspace_party_ref";

/**
 * **`party_ref`를 기존 DB에도 세운다.**
 *
 * `IDENTITY_WORKSPACE_SQL`(= `005_identity_workspace`)에 칸을 더한 것이
 * **빈 DB에만 닿았다.** 러너는 원장(`schema_migrations`)에 이미 있는 id를
 * 건너뛰므로, `005`가 적용된 DB에서는 그 `ALTER`가 **한 번도 돌지 않는다** —
 * 그리고 `postgres-workspace-repository`가 `party_ref`를 무조건 SELECT 하므로
 * 그런 DB에서는 작업공간 조회가 통째로 죽는다(A2A 표면도 함께).
 *
 * **이 저장소의 관례가 이중 기입이다.** `CREATE TABLE` 쪽은 최종 모양을 한 번에
 * 내고(빈 DB), 같은 변경을 `ALTER`로 한 번 더 적는다(기존 DB) — `009`~`012`,
 * `036`, `040`, `059` 가 전부 그 모양이다. **`party_ref`만 뒤쪽을 빠뜨렸다.**
 * 그래서 `005` 본문은 그대로 두고 여기에 짝을 채운다.
 *
 * **`NOT NULL`을 세어 보고 붙였다.** 붙이려면 기존 행에 넣을 파티 id가 있어야
 * 하는데 **그것은 길드가 지어낼 수 없다**(불투명 참조이고 그 표는 society에 있다).
 * 그래서 먼저 셌다 — 배포 DB의 작업공간은 하나이고 `party_ref IS NULL`은
 * **0개다**(2026-08-31 실측). 빈 DB에서는 표가 비어 있으니 어느 쪽이든 통과한다.
 *
 * **그리고 배포 DB에는 이미 이 제약이 서 있었다.** 손으로 넣은 것이라
 * 코드에는 없었고, 그래서 **새로 세우면 운영보다 느슨한 스키마가 나왔다** —
 * 드리프트가 반대 방향으로도 나 있었다는 뜻이다. 이 줄이 그 둘을 맞춘다.
 *
 * NULL이 있는 DB에서는 이 마이그레이션이 실패하고 앱이 안 뜬다. **그것이 맞다** —
 * 조용히 건너뛰면 공리가 깨진 채로 도는데 아무도 모른다.
 */
export const WORKSPACE_PARTY_REF_SQL = `
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS party_ref text;

-- **한 파티에 작업공간 하나.** 이것이 없으면 같은 파티가 둘로 갈린다.
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_party_ref_key ON workspaces (party_ref);

-- **파티 아닌 작업공간이 생길 경로를 문법으로 막는다.**
--
-- 유니크 인덱스만으로는 안 된다 — Postgres는 NULL을 서로 다른 값으로 보므로
-- 파티 없는 작업공간은 얼마든지 설 수 있었다. 그리고 그런 행은 A2A 표면의
-- 필터(partyRef === party)에 절대 안 걸려 **파티 방에서 영영 안 보인다.**
--
-- 역따옴표를 쓰지 않는다 - 이 본문은 템플릿 리터럴 안이라 문자열이 거기서 끊긴다.
ALTER TABLE workspaces ALTER COLUMN party_ref SET NOT NULL;
`;
