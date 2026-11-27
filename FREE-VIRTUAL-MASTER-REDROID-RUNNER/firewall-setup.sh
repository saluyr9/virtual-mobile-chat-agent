#!/usr/bin/env bash
# ==============================================================================
# FREE VIRTUAL MASTER — FIREWALL & NETWORKING SETUP
# ==============================================================================
set -euo pipefail

echo "===================================================================="
echo "  FREE VIRTUAL MASTER — FIREWALL & NETWORK SECURITY"
echo "===================================================================="
echo ""
echo "Select Connection Architecture:"
echo ""
echo "  [1] SECURE OUTBOUND AGENT (RECOMMENDED — ZERO OPEN INBOUND PORTS!)"
echo "      The agent connects OUTBOUND to your Web Controller."
echo "      Port 5555 remains bound to 127.0.0.1 (Localhost only)."
echo "      Safest against internet scanners, botnets, and unauthorized ADB access."
echo ""
echo "  [2] DIRECT ADB OVER IP (TRADITIONAL)"
echo "      Opens port 5555/tcp on your server's public/LAN firewall."
echo "      Requires entering your server's Public IP in the web app."
echo ""
read -r -p "Choose option [1 or 2] (default 1): " CHOICE
CHOICE=${CHOICE:-1}

if [ "$CHOICE" = "1" ]; then
    echo ""
    echo "✓ Keeping ADB bound strictly to localhost (127.0.0.1:5555)."
    echo "  No inbound firewall ports are opened."
    echo "  Run ./secure-connection-setup.sh to configure outbound agent."
else
    echo ""
    echo "Configuring firewall for ADB Port 5555/tcp..."
    if command -v ufw >/dev/null 2>&1; then
        ufw allow 5555/tcp
        echo "✓ UFW firewall updated: Allowed 5555/tcp"
    elif command -v iptables >/dev/null 2>&1; then
        iptables -A INPUT -p tcp --dport 5555 -j ACCEPT
        echo "✓ iptables rule added for port 5555"
    else
        echo "No standard firewall (ufw/iptables) detected."
    fi

    HOST_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "YOUR_SERVER_IP")
    echo ""
    echo "===================================================================="
    echo " Public ADB is now accessible at: ${HOST_IP}:5555"
    echo " In FREE VIRTUAL MASTER web app, enter: ${HOST_IP} and port 5555"
    echo "===================================================================="
fi
