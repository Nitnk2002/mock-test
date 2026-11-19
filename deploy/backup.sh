#!/usr/bin/env bash
# ==============================================================================
# deploy/backup.sh
# Production SQLite Online Backup Script for users.db
# Retention: 14 Daily Backups + 8 Weekly Backups
# ==============================================================================

set -euo pipefail

DB_PATH="${USERS_DB_PATH:-/var/www/mock-test/server/data/users.db}"
BACKUP_ROOT="${BACKUP_DIR:-/var/backups/mocktest}"
DAILY_DIR="${BACKUP_ROOT}/daily"
WEEKLY_DIR="${BACKUP_ROOT}/weekly"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
DAY_OF_WEEK=$(date +%u) # 1 = Monday, 7 = Sunday

mkdir -p "${DAILY_DIR}" "${WEEKLY_DIR}"

if [ ! -f "${DB_PATH}" ]; then
    echo "[ERROR] Database file not found at ${DB_PATH}"
    exit 1
fi

TEMP_BACKUP="${DAILY_DIR}/users_${TIMESTAMP}.tmp.db"
TARGET_BACKUP="${DAILY_DIR}/users_${TIMESTAMP}.db.gz"

echo "[INFO] Starting SQLite online atomic backup of ${DB_PATH}..."

# Perform non-blocking online backup (WAL mode safe)
# Uses sqlite3 .backup or VACUUM INTO
sqlite3 "${DB_PATH}" ".backup '${TEMP_BACKUP}'"

# Verify database integrity on the backup file
echo "[INFO] Running PRAGMA integrity_check on backup copy..."
INTEGRITY=$(sqlite3 "${TEMP_BACKUP}" "PRAGMA integrity_check;")

if [ "${INTEGRITY}" != "ok" ]; then
    echo "[CRITICAL] Backup failed integrity check: ${INTEGRITY}"
    rm -f "${TEMP_BACKUP}"
    exit 1
fi

# Gzip compress the verified backup
gzip -c "${TEMP_BACKUP}" > "${TARGET_BACKUP}"
rm -f "${TEMP_BACKUP}"
echo "[SUCCESS] Verified daily backup created: ${TARGET_BACKUP}"

# Weekly snapshot on Sundays
if [ "${DAY_OF_WEEK}" -eq 7 ]; then
    WEEKLY_TARGET="${WEEKLY_DIR}/users_week_${TIMESTAMP}.db.gz"
    cp "${TARGET_BACKUP}" "${WEEKLY_TARGET}"
    echo "[INFO] Archived weekly backup snapshot: ${WEEKLY_TARGET}"
fi

# Retention Cleanup: Keep last 14 daily backups
find "${DAILY_DIR}" -name "users_*.db.gz" -type f -mtime +14 -delete
echo "[INFO] Rotated daily backups (retained last 14 days)."

# Retention Cleanup: Keep last 8 weekly backups
find "${WEEKLY_DIR}" -name "users_week_*.db.gz" -type f -mtime +56 -delete
echo "[INFO] Rotated weekly backups (retained last 8 weeks)."

# Optional Off-Box Replication via rclone (Encrypted Off-Box Backups)
# Prioritizes encrypted crypt remote "mocktest-crypt:" for end-to-end client-side encryption.
if command -v rclone &> /dev/null; then
    if rclone listremotes | grep -q "^mocktest-crypt:"; then
        echo "[INFO] Syncing backups off-box via encrypted rclone remote (mocktest-crypt:)..."
        rclone copy "${BACKUP_ROOT}" mocktest-crypt:/ --fast-list
        echo "[SUCCESS] Encrypted off-box backup sync completed."
    elif rclone listremotes | grep -q "^remote-backup:"; then
        echo "[INFO] Syncing backups off-box via rclone remote (remote-backup:mocktest-backups/)..."
        rclone copy "${BACKUP_ROOT}" remote-backup:mocktest-backups/ --fast-list
        echo "[SUCCESS] Off-box backup sync completed."
    fi
fi

echo "[DONE] Backup routine completed successfully at $(date)."
