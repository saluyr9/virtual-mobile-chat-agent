#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — UNINSTALLATION SCRIPT
# Safely stops service, cleans container, and optionally removes user data
# ==============================================================================
set -euo pipefail

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
    echo "Please run with sudo or as root to uninstall:"
    echo "  sudo ./uninstall.sh"
    exit 1
fi

echo "=== FREE VIRTUAL MASTER: Uninstallation ==="

# 1. Stop and disable systemd service
if systemctl is-active --quiet fvm-agent.service 2>/dev/null; then
    echo "[1/4] Stopping fvm-agent service..."
    systemctl stop fvm-agent.service 2>/dev/null || true
    systemctl disable fvm-agent.service 2>/dev/null || true
    rm -f /etc/systemd/system/fvm-agent.service
    systemctl daemon-reload
fi

# 2. Stop running processes
echo "[2/4] Terminating running agent processes..."
pkill -f "node.*agent.js" 2>/dev/null || true

# 3. Stop Redroid container
echo "[3/4] Removing Redroid container..."
docker rm -f virtual-master-redroid 2>/dev/null || true

# 4. Optional data removal
echo "[4/4] Data cleanup..."
read -r -p "Do you want to delete persistent Android data in /var/data/virtual_master_android? [y/N]: " REMOVE_DATA
REMOVE_DATA=${REMOVE_DATA:-N}
if [[ "$REMOVE_DATA" =~ ^[Yy]$ ]]; then
    rm -rf /var/data/virtual_master_android
    echo "Deleted /var/data/virtual_master_android"
else
    echo "Kept /var/data/virtual_master_android for future installations."
fi

echo "✓ Uninstallation complete."
