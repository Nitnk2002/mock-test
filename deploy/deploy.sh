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

# 1. Directory and Environment Readiness
echo "[STEP 1/6] Verifying directory structure and environment..."
mkdir -p "${SERVER_DIR}/data" "${SERVER_DIR}/data/media" /var/backups/mocktest/daily /var/backups/mocktest/weekly /etc/mocktest

if [ ! -f "/etc/mocktest/mocktest.env" ]; then
    if [ -f "${APP_DIR}/deploy/mocktest.env.example" ]; then
        echo "[INFO] Creating /etc/mocktest/mocktest.env from template..."
        cp "${APP_DIR}/deploy/mocktest.env.example" /etc/mocktest/mocktest.env
        chmod 640 /etc/mocktest/mocktest.env
        echo "[IMPORTANT] Edit /etc/mocktest/mocktest.env with your real SESSION_SECRET and ADMIN_PASSWORD!"
    fi
fi

# Pre-Deployment Safety Backup of live users.db if present
if [ -f "${BACKUP_SCRIPT}" ] && [ -f "${SERVER_DIR}/data/users.db" ]; then
    echo "           Performing pre-deployment backup of active users.db..."
    bash "${BACKUP_SCRIPT}" || {
        echo "[WARNING] Pre-deployment backup script returned warnings, continuing..."
    }
fi

# 2. Install production server dependencies (compile native modules: argon2, better-sqlite3)
echo "[STEP 2/6] Installing server production dependencies..."
cd "${SERVER_DIR}"
npm ci --omit=dev --no-audit --no-fund

# 3. Client Bundle (Support prebuilt upload or in-VM build)
if [ -f "${CLIENT_DIR}/dist/index.html" ] && [ "${BUILD_CLIENT:-false}" != "true" ]; then
    echo "[STEP 3/6] Prebuilt client assets found in client/dist/. Skipping in-VM build to conserve RAM."
else
    echo "[STEP 3/6] Building client bundle on VM..."
    cd "${CLIENT_DIR}"
    npm ci --no-audit --no-fund
    npm run build
fi

# 4. Enforce strict permissions
echo "[STEP 4/6] Setting ownership and permissions..."
chown -R mocktest:mocktest "${APP_DIR}" /var/backups/mocktest
chmod -R 750 "${APP_DIR}"
chmod 640 /etc/mocktest/mocktest.env 2>/dev/null || true

# content.db is read-only
if [ -f "${SERVER_DIR}/data/content.db" ]; then
    chmod 440 "${SERVER_DIR}/data/content.db"
else
    echo "[WARNING] content.db not found at ${SERVER_DIR}/data/content.db!"
    echo "          Upload content.db via scp before starting production tests."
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
