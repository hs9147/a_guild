#!/usr/bin/env bash
set -euo pipefail

: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
: "${BACKUP_INPUT_PATH:?BACKUP_INPUT_PATH is required}"

if [[ "${BACKUP_INPUT_PATH}" != /* || "${BACKUP_INPUT_PATH}" != *.dump ]]; then
  echo "BACKUP_INPUT_PATH must be an absolute .dump path" >&2
  exit 2
fi
if [[ ! -f "${BACKUP_INPUT_PATH}" || ! -f "${BACKUP_INPUT_PATH}.sha256" ]]; then
  echo "backup dump and .sha256 sidecar are required" >&2
  exit 2
fi

PG_RESTORE_COMMAND="${PG_RESTORE_BIN:-pg_restore}"
PSQL_COMMAND="${PSQL_BIN:-psql}"
for executable in "${PG_RESTORE_COMMAND}" "${PSQL_COMMAND}"; do
  if ! command -v "${executable}" >/dev/null 2>&1; then
    echo "required executable not found: ${executable}" >&2
    exit 127
  fi
done

expected_checksum="$(awk 'NR == 1 {print $1}' "${BACKUP_INPUT_PATH}.sha256")"
if [[ ! "${expected_checksum}" =~ ^[0-9a-f]{64}$ ]]; then
  echo "backup checksum sidecar is invalid" >&2
  exit 2
fi
if command -v shasum >/dev/null 2>&1; then
  actual_checksum="$(shasum -a 256 "${BACKUP_INPUT_PATH}" | awk '{print $1}')"
elif command -v sha256sum >/dev/null 2>&1; then
  actual_checksum="$(sha256sum "${BACKUP_INPUT_PATH}" | awk '{print $1}')"
else
  echo "SHA-256 command not found" >&2
  exit 127
fi
if [[ "${actual_checksum}" != "${expected_checksum}" ]]; then
  echo "backup SHA-256 mismatch" >&2
  exit 3
fi

"${PG_RESTORE_COMMAND}" --list "${BACKUP_INPUT_PATH}" >/dev/null
existing_tables="$("${PSQL_COMMAND}" "${RESTORE_DATABASE_URL}" -X -A -t -v ON_ERROR_STOP=1 \
  -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p');")"
if [[ "${existing_tables}" != "0" ]]; then
  echo "restore target is not empty (${existing_tables} public tables)" >&2
  exit 4
fi

"${PG_RESTORE_COMMAND}" \
  --dbname="${RESTORE_DATABASE_URL}" \
  --exit-on-error \
  --no-owner \
  --no-privileges \
  "${BACKUP_INPUT_PATH}"

CI=true MIGRATION_DATABASE_URL="${RESTORE_DATABASE_URL}" \
  pnpm db:migrate

verification="$("${PSQL_COMMAND}" "${RESTORE_DATABASE_URL}" -X -A -t -F ':' \
  -v ON_ERROR_STOP=1 -c "
    SELECT
      (SELECT count(*) FROM schema_migrations),
      (SELECT max(id) FROM schema_migrations),
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname IN (
         'works','workspaces','outbox_events','consumer_event_receipts',
         'workspace_deletion_requests','workspace_deletion_backup_checks',
         'workspace_retention_expirations','license_signature_envelopes'
       ) AND c.relkind IN ('r','p')),
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname IN (
         'works','vault_files','licenses','detections',
         'rights_cases','evidence_packages','workspace_deletion_requests'
       ) AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity));")"

IFS=':' read -r migration_count latest_migration critical_table_count unsafe_rls_count \
  <<< "${verification}"
if [[ -z "${latest_migration}" || "${critical_table_count}" != "8" || "${unsafe_rls_count}" != "0" ]]; then
  echo "restored database verification failed: ${verification}" >&2
  exit 5
fi

printf '{"event":"postgres_restore_verified","migrationCount":%s,"latestMigration":"%s","sha256":"%s"}\n' \
  "${migration_count}" "${latest_migration}" "${actual_checksum}"
