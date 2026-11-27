#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — STOP ANDROID CONTAINER & AGENT
# ==============================================================================
set -euo pipefail

CONTAINER_NAME="virtual-master-redroid"

echo "Stopping Redroid container (${CONTAINER_NAME})..."
docker stop -t 10 "${CONTAINER_NAME}" 2>/dev/null || true

# Stop agent
pkill -f "node.*agent.js" 2>/dev/null || true

echo "Virtual Master Android and agent have been stopped."
