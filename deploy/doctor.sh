#!/usr/bin/env bash
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail=0
check(){ printf '\n[%s] %s\n' "$1" "$2"; }
check INFO "Project: $ROOT"
check INFO "Node: $(node --version 2>/dev/null || echo missing)"
check INFO "npm: $(npm --version 2>/dev/null || echo missing)"
check INFO "ADB: $(adb version 2>/dev/null | head -1 || echo missing)"
check INFO "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo unavailable)"
check INFO "Binder support: $(grep -E 'binder|binderfs' /proc/filesystems 2>/dev/null || echo unavailable)"
check INFO "Docker API bridge: $(curl -fsS --max-time 2 http://127.0.0.1:2375/_ping 2>/dev/null || echo unavailable)"
check INFO "Ollama: $(curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags 2>/dev/null | head -c 200 || echo unavailable)"
check INFO "Hub health: $(curl -fsS --max-time 2 http://127.0.0.1:3000/healthz 2>/dev/null || echo unavailable)"
check INFO "Environment file: $(test -f "$ROOT/.env" && echo present || echo missing)"
check INFO "This diagnostic does not boot a real Android phone. Run live-device tests after deployment."
