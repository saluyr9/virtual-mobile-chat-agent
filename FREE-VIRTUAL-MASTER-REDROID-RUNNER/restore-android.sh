#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — RESTORE ANDROID PERSISTENT STORAGE
# ==============================================================================
set -euo pipefail

DATA_DIR="/var/data/virtual_master_android"

if [ $# -lt 1 ]; then
    echo "Usage: sudo ./restore-android.sh <path_to_backup_file.tar.gz>"
    exit 1
fi

BACKUP_FILE="$1"
if [ ! -f "${BACKUP_FILE}" ]; then
    echo "Error: Backup file ${BACKUP_FILE} not found!"
    exit 1
fi

echo "=== FREE VIRTUAL MASTER: Restoring Android Data Partition ==="
echo "Stopping container..."
docker stop -t 5 virtual-master-redroid 2>/dev/null || true

echo "Restoring ${BACKUP_FILE} to ${DATA_DIR}..."
rm -rf "${DATA_DIR}"
tar -xzf "${BACKUP_FILE}" -C "$(dirname "${DATA_DIR}")"
chmod 777 "${DATA_DIR}"

echo "Starting container..."
docker start virtual-master-redroid 2>/dev/null || true

echo "✓ Restore complete. Android has been restarted with restored data."
