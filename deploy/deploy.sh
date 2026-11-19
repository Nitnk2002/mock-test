#!/usr/bin/env bash
# ==============================================================================
# deploy/deploy.sh
# Idempotent Deployment and Update Script for SSC Mock-Test Platform
# Usage: sudo ./deploy/deploy.sh
# ==============================================================================

set -euo pipefail

APP_DIR="/var/www/mock-test"
SERVER_DIR="${APP_DIR}/server"
CLIENT_DIR="${APP_DIR}/client"
BACKUP_SCRIPT="${APP_DIR}/deploy/backup.sh"
SERVICE_NAME="mocktest.service"
HEALTH_URL="http://127.0.0.1:3000/healthz"

echo "=========================================================="
echo " Starting SSC Mock-Test Deployment: $(date)"
echo "=========================================================="

# 1. Pre-Deployment Safety Backup of live users.db
if [ -f "${BACKUP_SCRIPT}" ] && [ -f "${SERVER_DIR}/data/users.db" ]; then
    echo "[STEP 1/6] Performing pre-deployment backup of users.db..."
    bash "${BACKUP_SCRIPT}" || {
        echo "[WARNING] Pre-deployment backup script had warnings, continuing..."
    }
else
    echo "[STEP 1/6] No existing users.db found; skipping pre-backup."
fi

# 2. Install production server dependencies (compile native modules if needed)
echo "[STEP 2/6] Installing server production dependencies..."
cd "${SERVER_DIR}"
npm ci --omit=dev --no-audit --no-fund

# 3. Build front-end production assets
echo "[STEP 3/6] Building client bundle..."
cd "${CLIENT_DIR}"
npm ci --no-audit --no-fund
npm run build

# 4. Enforce strict permissions
echo "[STEP 4/6] Setting ownership and permissions..."
chown -R mocktest:mocktest "${APP_DIR}"
chmod -R 750 "${APP_DIR}"
chmod 640 /etc/mocktest/mocktest.env 2>/dev/null || true

# content.db is read-only
if [ -f "${SERVER_DIR}/data/content.db" ]; then
    chmod 440 "${SERVER_DIR}/data/content.db"
fi

# 5. Restart application service
echo "[STEP 5/6] Restarting ${SERVICE_NAME}..."
systemctl restart "${SERVICE_NAME}"

# 6. Post-deployment Smoke Check
echo "[STEP 6/6] Verifying application health..."
HEALTHY=false
for i in {1..15}; do
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${HEALTH_URL}" || true)
    if [ "${STATUS}" -eq 200 ]; then
        HEALTHY=true
        break
    fi
    echo "       Waiting for app to start (attempt $i/15, status: ${STATUS})..."
    sleep 2
done

if [ "${HEALTHY}" = true ]; then
    echo "=========================================================="
    echo " [SUCCESS] Deployment completed successfully!"
    echo " Application is healthy at $(date)."
    echo " Response from ${HEALTH_URL}:"
    curl -s "${HEALTH_URL}"
    echo ""
    echo "=========================================================="
else
    echo "=========================================================="
    echo " [FAILURE] Health check failed with status ${STATUS}!"
    echo " Inspect service logs with: journalctl -u ${SERVICE_NAME} -n 50 --no-pager"
    echo " Rollback: ./deploy/restore.sh <pre-deploy-backup.db.gz>"
    echo "=========================================================="
    exit 1
fi
