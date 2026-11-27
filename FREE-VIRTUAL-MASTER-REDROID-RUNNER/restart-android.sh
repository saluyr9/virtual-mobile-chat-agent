#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — RESTART ANDROID CONTAINER & AGENT
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Restarting FREE VIRTUAL MASTER Android..."
"${SCRIPT_DIR}/stop-android.sh" || true
sleep 2
"${SCRIPT_DIR}/start-android.sh"

echo "Waiting for Android boot..."
sleep 5
"${SCRIPT_DIR}/android-health-check.sh"
