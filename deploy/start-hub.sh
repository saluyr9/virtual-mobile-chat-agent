#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env ]]; then
  cp .env.example .env
  echo 'Created .env from the template. Review host/provider settings before exposing this service.'
fi
mkdir -p data
npm install
exec node --env-file=.env ai-phone-hub/server.mjs
