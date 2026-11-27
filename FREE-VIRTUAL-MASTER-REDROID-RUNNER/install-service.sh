#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — SYSTEMD BACKGROUND SERVICE INSTALLER
# Installs fvm-agent as a background service that auto-starts on boot
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_PATH="/etc/systemd/system/fvm-agent.service"

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
    echo "Please run with sudo or as root to configure systemd service:"
    echo "  sudo ./install-service.sh"
    exit 1
fi

echo "Configuring systemd service at ${SERVICE_PATH}..."

NODE_PATH=$(which node 2>/dev/null || echo "/usr/bin/node")

cat <<EOF > "${SERVICE_PATH}"
[Unit]
Description=FREE VIRTUAL MASTER Outbound Pairing Agent
After=network.target docker.service
Wants=docker.service

[Service]
Type=simple
User=root
WorkingDirectory=${SCRIPT_DIR}
ExecStart=${NODE_PATH} ${SCRIPT_DIR}/agent.js
Restart=always
RestartSec=5
StandardOutput=append:${SCRIPT_DIR}/logs/agent.log
StandardError=append:${SCRIPT_DIR}/logs/agent.log

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable fvm-agent.service
systemctl restart fvm-agent.service

echo "✓ fvm-agent.service installed and started!"
echo "  Status: systemctl status fvm-agent"
echo "  Logs:   tail -f ${SCRIPT_DIR}/logs/agent.log"
