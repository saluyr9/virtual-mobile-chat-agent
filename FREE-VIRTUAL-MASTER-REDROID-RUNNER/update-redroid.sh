#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — UPDATE REDROID CONTAINER & IMAGE
# Safely pulls newest image while preserving all user data in /data
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONTAINER_NAME="virtual-master-redroid"

echo "=== FREE VIRTUAL MASTER: Updating Redroid Image ==="
ARCH=$(uname -m)
IMAGE="redroid/redroid:13.0.0-latest"
if [ "${ARCH}" = "aarch64" ] || [ "${ARCH}" = "arm64" ]; then
    IMAGE="redroid/redroid:13.0.0-arm64"
fi

echo "Pulling latest ${IMAGE}..."
docker pull "${IMAGE}"

echo "Recreating container with preserved data..."
"${SCRIPT_DIR}/deploy-redroid.sh"
echo "✓ Redroid has been updated successfully!"
