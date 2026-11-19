#!/usr/bin/env bash
# deploy/upload-content.sh
# Safely verifies and uploads content.db to the Oracle VM / deployment server.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

CONTENT_DB="${REPO_ROOT}/server/data/content.db"
ACTIVE_VERSIONS="${REPO_ROOT}/server/data/active_versions.json"
REMOTE_HOST="${REMOTE_HOST:-mocktest-vm}"
REMOTE_DIR="${REMOTE_DIR:-/opt/mocktest/app/server/data}"

if [ ! -f "${CONTENT_DB}" ]; then
  echo "Error: content.db not found at ${CONTENT_DB}" >&2
  exit 1
fi

echo "==> Running local SQLite integrity check on content.db..."
INTEGRITY=$(sqlite3 "${CONTENT_DB}" "PRAGMA integrity_check;")
if [ "${INTEGRITY}" != "ok" ]; then
  echo "Error: content.db failed integrity check: ${INTEGRITY}" >&2
  exit 1
fi
echo "Integrity check passed."

echo "==> Exporting latest active versions..."
node "${REPO_ROOT}/server/src/cli/export-active-versions.js"

echo "==> Uploading content.db to ${REMOTE_HOST}:${REMOTE_DIR}/content.db.tmp..."
rsync -avz --progress "${CONTENT_DB}" "${REMOTE_HOST}:${REMOTE_DIR}/content.db.tmp"
rsync -avz --progress "${ACTIVE_VERSIONS}" "${REMOTE_HOST}:${REMOTE_DIR}/active_versions.json"

echo "==> Performing atomic swap on remote server..."
ssh "${REMOTE_HOST}" "sqlite3 ${REMOTE_DIR}/content.db.tmp 'PRAGMA integrity_check;' && mv -f ${REMOTE_DIR}/content.db.tmp ${REMOTE_DIR}/content.db && echo 'Remote content.db updated successfully.'"

echo "==> Upload complete!"
