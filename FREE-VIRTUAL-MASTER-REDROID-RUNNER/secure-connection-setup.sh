#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — SECURE PAIRING & OUTBOUND AGENT SETUP
# Pairs this Linux server with your Google AI Studio Web Controller
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_FILE="${SCRIPT_DIR}/config/redroid.conf"

echo "===================================================================="
echo "  FREE VIRTUAL MASTER — SECURE AGENT PAIRING WIZARD"
echo "===================================================================="
echo ""
echo "This wizard sets up an encrypted outbound connection from this server"
echo "to your FREE VIRTUAL MASTER web controller."
echo ""
read -r -p "Enter your Web Controller URL (or press Enter for default): " INPUT_URL
DEFAULT_URL="https://ais-dev-d7elwvtatezzk6lv76ou7q-635343190507.asia-northeast1.run.app"
TARGET_URL=${INPUT_URL:-$DEFAULT_URL}

read -r -p "Enter your Pairing Token (or press Enter for default): " INPUT_TOKEN
DEFAULT_TOKEN="fvm-master-token-auto"
TARGET_TOKEN=${INPUT_TOKEN:-$DEFAULT_TOKEN}

read -r -p "Enter a custom Device Identifier (default: redroid-phone-1): " INPUT_DEV
TARGET_DEV=${INPUT_DEV:-redroid-phone-1}

# Save to config
sed -i "s|^WEB_CONTROLLER_URL=.*|WEB_CONTROLLER_URL=${TARGET_URL}|" "${CONFIG_FILE}" 2>/dev/null || true
sed -i "s|^PAIRING_TOKEN=.*|PAIRING_TOKEN=${TARGET_TOKEN}|" "${CONFIG_FILE}" 2>/dev/null || true

echo ""
echo "Installing Node.js dependencies for agent..."
if ! command -v node >/dev/null 2>&1; then
    apt-get update -qq && apt-get install -y -qq nodejs npm
fi

# Ensure ws is installed locally in runner if needed
if [ ! -d "${SCRIPT_DIR}/node_modules/ws" ]; then
    npm --prefix "${SCRIPT_DIR}" install ws --no-save >/dev/null 2>&1 || true
fi

echo "Restarting agent with new pairing configuration..."
pkill -f "node.*agent.js" 2>/dev/null || true
mkdir -p "${SCRIPT_DIR}/logs"
nohup node "${SCRIPT_DIR}/agent.js" > "${SCRIPT_DIR}/logs/agent.log" 2>&1 &

echo ""
echo "===================================================================="
echo "✓ Secure Outbound Agent is RUNNING (PID: $!)"
echo "  Paired to: ${TARGET_URL}"
echo "  Device ID: ${TARGET_DEV}"
echo "  Check agent logs: tail -f ${SCRIPT_DIR}/logs/agent.log"
echo "===================================================================="
