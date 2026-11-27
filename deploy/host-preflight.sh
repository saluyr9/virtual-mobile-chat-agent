#!/usr/bin/env bash
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail=0; warn=0
pass(){ printf '\033[32m[PASS]\033[0m %s\n' "$*"; }
warning(){ printf '\033[33m[WARN]\033[0m %s\n' "$*"; warn=$((warn+1)); }
problem(){ printf '\033[31m[FAIL]\033[0m %s\n' "$*"; fail=$((fail+1)); }
check_cmd(){ command -v "$1" >/dev/null 2>&1 && pass "$1 found" || problem "$1 missing"; }
check_cmd node; check_cmd npm; check_cmd docker; check_cmd adb; check_cmd curl
if command -v node >/dev/null; then node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)' && pass 'Node.js 22+' || problem 'Node.js 22+ required'; fi
if [[ -r /proc/filesystems ]] && grep -Eq 'binder|binderfs' /proc/filesystems; then pass 'binder/binderfs kernel support detected'; else warning 'binder/binderfs not detected; Android container boot likely unavailable'; fi
if [[ -e /dev/binder ]] || [[ -d /dev/binderfs ]]; then pass 'binder device/binderfs path present'; else warning 'binder device path absent'; fi
if command -v docker >/dev/null; then docker info >/dev/null 2>&1 && pass 'Docker daemon reachable' || problem 'Docker daemon unavailable (install/start Docker and check permissions)'; fi
if command -v adb >/dev/null; then adb start-server >/dev/null 2>&1 || true; adb version >/dev/null 2>&1 && pass 'ADB client available' || problem 'ADB unavailable'; fi
if [[ -f "$ROOT/.env" ]]; then pass '.env exists'; else warning '.env missing (installer will create it)'; fi
if curl -fsS --max-time 2 http://127.0.0.1:2375/_ping >/dev/null 2>&1; then pass 'loopback Docker API bridge reachable'; else warning 'loopback Docker API bridge unavailable'; fi
if curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then pass 'Ollama endpoint reachable'; else warning 'Ollama endpoint unavailable (optional for built-in command mode)'; fi
if curl -fsS --max-time 2 http://127.0.0.1:3000/healthz >/dev/null 2>&1; then pass 'Hub health endpoint reachable'; else warning 'Hub not running yet'; fi
printf '\nPreflight totals: %s failure(s), %s warning(s).\n' "$fail" "$warn"
[[ "$fail" == 0 ]] || exit 1
