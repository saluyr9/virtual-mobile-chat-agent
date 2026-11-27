#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — START ANDROID CONTAINER & AGENT
# ==============================================================================
set -euo pipefail

CONTAINER_NAME="virtual-master-redroid"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting Redroid container (${CONTAINER_NAME})..."
if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    docker start "${CONTAINER_NAME}"
    echo "Container started."
else
    echo "Container not found. Running deploy-redroid.sh..."
    sudo "${SCRIPT_DIR}/deploy-redroid.sh"
    exit 0
fi

# Connect local ADB
sleep 2
adb start-server >/dev/null 2>&1 || true
adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true

# Start agent if not running
if ! pgrep -f "node.*agent.js" >/dev/null 2>&1; then
    if command -v node >/dev/null 2>&1 && [ -f "${SCRIPT_DIR}/agent.js" ]; then
        echo "Starting secure agent..."
        nohup node "${SCRIPT_DIR}/agent.js" > "${SCRIPT_DIR}/logs/agent.log" 2>&1 &
    fi
fi

echo "Virtual Master Android is starting. Check status with: ./android-health-check.sh"
