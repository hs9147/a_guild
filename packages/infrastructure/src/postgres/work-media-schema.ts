export const WORK_MEDIA_MIGRATION_ID = "080_work_media_credits";

export const WORK_MEDIA_SQL = `
CREATE FUNCTION valid_work_contributors(items jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE item jsonb;
BEGIN
  IF items IS NULL OR jsonb_typeof(items) <> 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(items) > 50 THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
    IF jsonb_typeof(item) <> 'object' THEN RETURN false; END IF;
    IF NOT (item ? 'displayName' AND item ? 'role') OR
       item - 'displayName' - 'role' <> '{}'::jsonb OR
       jsonb_typeof(item->'displayName') <> 'string' OR
       jsonb_typeof(item->'role') <> 'string' OR
       char_length(btrim(item->>'displayName')) NOT BETWEEN 1 AND 200 OR
       char_length(btrim(item->>'role')) NOT BETWEEN 1 AND 100
    THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;

ALTER TABLE works
  ADD COLUMN medium text NOT NULL DEFAULT 'unspecified'
    CHECK (medium IN ('unspecified','design','illustration','photography','music','video','mixed','other')),
  ADD COLUMN contributors jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (valid_work_contributors(contributors));
ALTER TABLE works ALTER COLUMN monitoring_enabled SET DEFAULT false;

-- Additive defaults preserve unknown historical metadata without fabricating credits.
ALTER TABLE work_metadata_revisions
  ADD COLUMN medium text NOT NULL DEFAULT 'unspecified'
    CHECK (medium IN ('unspecified','design','illustration','photography','music','video','mixed','other')),
  ADD COLUMN contributors jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (valid_work_contributors(contributors));

-- Retain the creation/AI guards and include media/credits in the same revision boundary.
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
    OLD.ai_declared_at IS DISTINCT FROM NEW.ai_declared_at OR
    OLD.medium IS DISTINCT FROM NEW.medium OR
    OLD.contributors IS DISTINCT FROM NEW.contributors;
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
      AND revision.medium IS NOT DISTINCT FROM NEW.medium
      AND revision.contributors IS NOT DISTINCT FROM NEW.contributors
  ) THEN
    RAISE EXCEPTION 'work metadata revision snapshot is missing';
  END IF;
  RETURN NEW;
END;
$$;
`;
