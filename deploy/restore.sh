#!/usr/bin/env bash
# ==============================================================================
# deploy/restore.sh
# Production Database Restore Script for users.db
# Usage: ./restore.sh <backup_file.db.gz> [target_db_path]
# ==============================================================================

set -euo pipefail

if [ "$#" -lt 1 ]; then
    echo "Usage: $0 <path_to_backup_file.db.gz | --from-remote [remote_name]> [target_database_path]"
    echo "Examples:"
    echo "  $0 /var/backups/mocktest/daily/users_20261119.db.gz"
    echo "  $0 --from-remote mocktest-crypt:"
    exit 1
fi

TEMP_RESTORE_DIR=$(mktemp -d)
trap 'rm -rf "${TEMP_RESTORE_DIR}"' EXIT

BACKUP_ARG="$1"
TARGET_DB="${2:-${USERS_DB_PATH:-/var/www/mock-test/server/data/users.db}}"

# Handle --from-remote or remote source
if [ "${BACKUP_ARG}" == "--from-remote" ] || [[ "${BACKUP_ARG}" == *":"* ]]; then
    REMOTE_NAME="mocktest-crypt:"
    if [ "${BACKUP_ARG}" == "--from-remote" ] && [ "$#" -ge 2 ] && [[ "$2" == *":"* ]]; then
        REMOTE_NAME="$2"
        TARGET_DB="${3:-${USERS_DB_PATH:-/var/www/mock-test/server/data/users.db}}"
    elif [[ "${BACKUP_ARG}" == *":"* ]]; then
        REMOTE_NAME="${BACKUP_ARG}"
    fi

    echo "[INFO] Fetching latest backup from remote: ${REMOTE_NAME}..."
    if ! command -v rclone &> /dev/null; then
        echo "[ERROR] rclone command not found. Install rclone to restore from remote."
        exit 1
    fi

    LATEST_REMOTE_FILE=$(rclone lsf "${REMOTE_NAME}/daily/" --files-only 2>/dev/null | sort | tail -n 1 || true)
    if [ -z "${LATEST_REMOTE_FILE}" ]; then
        echo "[ERROR] No backup files found in ${REMOTE_NAME}/daily/"
        exit 1
    fi

    echo "[INFO] Found latest remote backup: ${LATEST_REMOTE_FILE}"
    LOCAL_FETCHED="${TEMP_RESTORE_DIR}/${LATEST_REMOTE_FILE}"
    rclone copy "${REMOTE_NAME}/daily/${LATEST_REMOTE_FILE}" "${TEMP_RESTORE_DIR}/"
    BACKUP_FILE="${LOCAL_FETCHED}"
else
    BACKUP_FILE="${BACKUP_ARG}"
fi

if [ ! -f "${BACKUP_FILE}" ]; then
    echo "[ERROR] Backup file not found: ${BACKUP_FILE}"
    exit 1
fi

TEMP_DB="${TEMP_RESTORE_DIR}/restored.db"

echo "[INFO] Extracting backup file: ${BACKUP_FILE}..."
if [[ "${BACKUP_FILE}" == *.gz ]]; then
    gzip -dc "${BACKUP_FILE}" > "${TEMP_DB}"
else
    cp "${BACKUP_FILE}" "${TEMP_DB}"
fi

echo "[INFO] Running PRAGMA integrity_check on extracted database..."
INTEGRITY=$(sqlite3 "${TEMP_DB}" "PRAGMA integrity_check;")
if [ "${INTEGRITY}" != "ok" ]; then
    echo "[FATAL] Integrity check failed: ${INTEGRITY}"
    exit 1
fi

echo "[INFO] Verifying table schemas and row counts..."
USER_COUNT=$(sqlite3 "${TEMP_DB}" "SELECT count(*) FROM users;")
ATTEMPT_COUNT=$(sqlite3 "${TEMP_DB}" "SELECT count(*) FROM attempts;")
RESPONSE_COUNT=$(sqlite3 "${TEMP_DB}" "SELECT count(*) FROM attempt_responses;")

echo "       - Users count:     ${USER_COUNT}"
echo "       - Attempts count:  ${ATTEMPT_COUNT}"
echo "       - Responses count: ${RESPONSE_COUNT}"

if [ "${USER_COUNT}" -eq 0 ]; then
    echo "[WARNING] Restored database contains 0 users. Proceed with caution."
fi

TARGET_DIR=$(dirname "${TARGET_DB}")
mkdir -p "${TARGET_DIR}"

if [ -f "${TARGET_DB}" ]; then
    TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
    BACKUP_OLD="${TARGET_DB}.${TIMESTAMP}.pre-restore.bak"
    echo "[INFO] Moving existing active database to backup: ${BACKUP_OLD}"
    mv "${TARGET_DB}" "${BACKUP_OLD}"
    rm -f "${TARGET_DB}-wal" "${TARGET_DB}-shm"
fi

echo "[INFO] Placing verified restored database at ${TARGET_DB}..."
cp "${TEMP_DB}" "${TARGET_DB}"
chmod 660 "${TARGET_DB}"

# Run one final sanity check on the restored live file
FINAL_CHECK=$(sqlite3 "${TARGET_DB}" "PRAGMA quick_check;")
if [ "${FINAL_CHECK}" == "ok" ]; then
    echo "[SUCCESS] Restore completed successfully! Database is healthy and ready."
else
    echo "[ERROR] Final check returned: ${FINAL_CHECK}"
    exit 1
fi
