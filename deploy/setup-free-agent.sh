#!/usr/bin/env bash
set -euo pipefail
if ! command -v ollama >/dev/null;then echo 'Install Ollama from https://ollama.com/download then rerun this script.';exit 1;fi
ollama pull qwen2.5:3b
cat <<'MSG'
Local model ready. Set LOCAL_AI_ENABLED=1, LOCAL_AI_URL=http://127.0.0.1:11434/api/chat and LOCAL_AI_MODEL=qwen2.5:3b in the Hub .env.
MSG
