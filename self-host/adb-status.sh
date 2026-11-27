#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — ADB DAEMON & CONNECTIVITY STATUS
# ==============================================================================
set -u

echo "=== ADB DAEMON STATUS ==="
adb version 2>/dev/null || echo "ADB not installed"
echo ""

echo "=== ATTACHED DEVICES ==="
adb devices -l 2>/dev/null || echo "No devices found"
echo ""

echo "=== TCP LISTENING SOCKETS (PORT 5555) ==="
if command -v ss >/dev/null 2>&1; then
    ss -tlnp | grep ":5555" || echo "Port 5555 not actively listening"
elif command -v netstat >/dev/null 2>&1; then
    netstat -tlnp 2>/dev/null | grep ":5555" || echo "Port 5555 not actively listening"
fi
