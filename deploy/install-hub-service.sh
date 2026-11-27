#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ $EUID -ne 0 ]]; then echo "Run as root: sudo bash deploy/install-hub-service.sh"; exit 1; fi
if [[ ! -f "$ROOT/.env" ]]; then cp "$ROOT/.env.example" "$ROOT/.env"; fi
mkdir -p "$ROOT/data"
chmod 700 "$ROOT/data"
if ! grep -q '^HUB_SECRET_KEY=.' "$ROOT/.env"; then
  secret="$(openssl rand -hex 32)"
  sed -i "s/^HUB_SECRET_KEY=.*/HUB_SECRET_KEY=$secret/" "$ROOT/.env"
fi
if ! grep -q '^NODE_ENV=production' "$ROOT/.env"; then sed -i 's/^NODE_ENV=.*/NODE_ENV=production/' "$ROOT/.env"; fi
if ! grep -q '^FORCE_HTTPS=1' "$ROOT/.env"; then sed -i 's/^FORCE_HTTPS=.*/FORCE_HTTPS=1/' "$ROOT/.env"; fi
cd "$ROOT"
npm install
cat > /etc/systemd/system/virtual-mobile-agent.service <<UNIT
[Unit]
Description=Virtual Mobile Chat Agent Hub
After=network-online.target docker.service
Wants=network-online.target docker.service
[Service]
Type=simple
WorkingDirectory=$ROOT
EnvironmentFile=$ROOT/.env
ExecStart=/usr/bin/node --env-file=$ROOT/.env ai-phone-hub/server.mjs
Restart=always
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
LimitNOFILE=65536
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now virtual-mobile-agent.service
systemctl status virtual-mobile-agent.service --no-pager
cat <<MSG
Service installed and enabled.
Hub service: virtual-mobile-agent.service
Inspect: sudo journalctl -u virtual-mobile-agent.service -f
Health: curl -fsS http://127.0.0.1:3000/healthz
MSG
