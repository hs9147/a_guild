#!/usr/bin/env bash
set -euo pipefail

: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL is required}"
: "${BACKUP_OUTPUT_PATH:?BACKUP_OUTPUT_PATH is required}"

if [[ "${BACKUP_OUTPUT_PATH}" != /* || "${BACKUP_OUTPUT_PATH}" != *.dump ]]; then
  echo "BACKUP_OUTPUT_PATH must be an absolute .dump path" >&2
  exit 2
fi
if [[ -e "${BACKUP_OUTPUT_PATH}" && "${ALLOW_BACKUP_OVERWRITE:-false}" != "true" ]]; then
  echo "backup target already exists; set ALLOW_BACKUP_OVERWRITE=true to replace it" >&2
  exit 2
fi

PG_DUMP_COMMAND="${PG_DUMP_BIN:-pg_dump}"
if ! command -v "${PG_DUMP_COMMAND}" >/dev/null 2>&1; then
  echo "pg_dump executable not found: ${PG_DUMP_COMMAND}" >&2
  exit 127
fi

umask 077
partial_path="${BACKUP_OUTPUT_PATH}.partial.$$"
checksum_path="${BACKUP_OUTPUT_PATH}.sha256"
partial_checksum_path="${checksum_path}.partial.$$"
cleanup() {
  rm -f -- "${partial_path}" "${partial_checksum_path}"
}
trap cleanup EXIT INT TERM

"${PG_DUMP_COMMAND}" \
  --dbname="${BACKUP_DATABASE_URL}" \
  --format=custom \
  --compress=9 \
  --no-owner \
  --no-privileges \
  > "${partial_path}"

if command -v shasum >/dev/null 2>&1; then
  checksum="$(shasum -a 256 "${partial_path}" | awk '{print $1}')"
elif command -v sha256sum >/dev/null 2>&1; then
  checksum="$(sha256sum "${partial_path}" | awk '{print $1}')"
else
  echo "SHA-256 command not found" >&2
  exit 127
fi

printf '%s  %s\n' "${checksum}" "$(basename "${BACKUP_OUTPUT_PATH}")" \
  > "${partial_checksum_path}"
mv -f -- "${partial_path}" "${BACKUP_OUTPUT_PATH}"
mv -f -- "${partial_checksum_path}" "${checksum_path}"
trap - EXIT INT TERM

printf '{"event":"postgres_backup_completed","path":"%s","sha256":"%s"}\n' \
  "${BACKUP_OUTPUT_PATH}" "${checksum}"
