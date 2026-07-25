export const CORE_SCHEMA_MIGRATION_ID = "001_core_rights_workflow";
export const TIMELINE_SEQUENCE_MIGRATION_ID =
  "002_case_timeline_sequence";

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
