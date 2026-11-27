#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — BACKUP ANDROID PERSISTENT STORAGE
# Safely archives /var/data/virtual_master_android into a compressed tar.gz
# ==============================================================================
set -euo pipefail

DATA_DIR="/var/data/virtual_master_android"
BACKUP_DIR="./backups"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/fvm_android_backup_${TIMESTAMP}.tar.gz"

mkdir -p "${BACKUP_DIR}"

echo "=== FREE VIRTUAL MASTER: Backing up Android Data Partition ==="
if [ ! -d "${DATA_DIR}" ]; then
    echo "Error: Data directory ${DATA_DIR} does not exist!"
    exit 1
fi

echo "Stopping container temporarily for atomic snapshot..."
docker stop -t 5 virtual-master-redroid 2>/dev/null || true

echo "Creating compressed backup: ${BACKUP_FILE}..."
tar -czf "${BACKUP_FILE}" -C "$(dirname "${DATA_DIR}")" "$(basename "${DATA_DIR}")"

echo "Restarting container..."
docker start virtual-master-redroid 2>/dev/null || true

BACKUP_SIZE=$(du -h "${BACKUP_FILE}" | awk '{print $1}')
echo "✓ Backup created successfully!"
echo "  File: ${BACKUP_FILE} (${BACKUP_SIZE})"
