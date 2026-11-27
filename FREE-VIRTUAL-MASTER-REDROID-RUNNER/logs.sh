#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — SYSTEM, DOCKER & ANDROID LOGCAT VIEWER
# ==============================================================================
set -u

CONTAINER_NAME="virtual-master-redroid"
ADB_TARGET="127.0.0.1:5555"

echo "Select log stream to inspect:"
echo "  1) Docker Container Logs (boot, hardware init, surfaceflinger)"
echo "  2) Android Logcat (real-time Android OS & app logs)"
echo "  3) Outbound Agent Logs (WebSocket pairing & event dispatch)"
echo "  4) Show Last 50 lines of all logs"
read -r -p "Option [1-4] (default 1): " OPTION
OPTION=${OPTION:-1}

case $OPTION in
    1)
        echo "Streaming Docker container logs for ${CONTAINER_NAME} (Ctrl+C to stop)..."
        docker logs -f --tail 100 "${CONTAINER_NAME}"
        ;;
    2)
        echo "Streaming Android logcat via ADB (Ctrl+C to stop)..."
        adb -s "${ADB_TARGET}" logcat -v time
        ;;
    3)
        if [ -f "./logs/agent.log" ]; then
            tail -f "./logs/agent.log"
        else
            echo "Agent log not found in ./logs/agent.log"
        fi
        ;;
    4)
        echo "=== DOCKER LOGS ==="
        docker logs --tail 30 "${CONTAINER_NAME}"
        echo ""
        echo "=== AGENT LOGS ==="
        tail -n 30 ./logs/agent.log 2>/dev/null || echo "No agent log"
        ;;
    *)
        echo "Invalid option."
        ;;
esac
