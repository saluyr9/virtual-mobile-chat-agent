#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOCAL_AI=0
for arg in "$@";do case "$arg" in --local-ai)LOCAL_AI=1;;--help|-h)echo 'Usage: sudo bash deploy/complete-install.sh [--local-ai]';exit 0;;*)echo "Unknown option: $arg";exit 2;;esac;done
if [[ $EUID -ne 0 ]];then echo 'Run with sudo: sudo bash deploy/complete-install.sh [--local-ai]';exit 1;fi
if ! command -v node >/dev/null||[[ $(node -p 'Number(process.versions.node.split(".")[0])') -lt 22 ]];then echo 'Node.js 22+ is required. Install Node.js 22+ and rerun.';exit 1;fi
bash "$ROOT/deploy/install-redroid-host.sh"
if [[ ! -f "$ROOT/.env" ]];then cp "$ROOT/.env.example" "$ROOT/.env";fi
mkdir -p "$ROOT/data";chmod 700 "$ROOT/data"
# Keep the default provider real; simulator mode is reserved for demos and tests.
if ! grep -q '^PROVIDER=redroid$' "$ROOT/.env";then sed -i 's/^PROVIDER=.*/PROVIDER=redroid/' "$ROOT/.env";fi
if ! grep -q '^FREE_MODE=1$' "$ROOT/.env";then sed -i 's/^FREE_MODE=.*/FREE_MODE=1/' "$ROOT/.env";fi
if [[ $LOCAL_AI -eq 1 ]];then
  if ! command -v ollama >/dev/null;then curl -fsSL https://ollama.com/install.sh | sh;fi
  bash "$ROOT/deploy/setup-free-agent.sh"
  if grep -q '^LOCAL_AI_ENABLED=' "$ROOT/.env";then sed -i 's/^LOCAL_AI_ENABLED=.*/LOCAL_AI_ENABLED=1/' "$ROOT/.env";else echo 'LOCAL_AI_ENABLED=1' >> "$ROOT/.env";fi
  if grep -q '^AI_PROVIDER=' "$ROOT/.env";then sed -i 's/^AI_PROVIDER=.*/AI_PROVIDER=local/' "$ROOT/.env";else echo 'AI_PROVIDER=local' >> "$ROOT/.env";fi
fi
cd "$ROOT"
npm install --no-audit --no-fund
bash "$ROOT/deploy/install-hub-service.sh"
echo
cat <<MSG
Virtual Mobile Chat Agent installation steps finished.
Service: virtual-mobile-agent.service
Status: sudo systemctl status virtual-mobile-agent
Logs: sudo journalctl -u virtual-mobile-agent -f
Health: curl -fsS http://127.0.0.1:3000/healthz
Readiness: curl -fsS http://127.0.0.1:3000/readyz
Chat UI: http://127.0.0.1:3000 (keep it behind HTTPS for Internet access)
MSG
