#!/usr/bin/env bash
# Comprehensive verification wrapper. This distinguishes software tests from live Android validation.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
FAIL=0
run(){ printf '\n== %s ==\n' "$1"; shift; if "$@"; then echo "PASS: $*"; else echo "FAIL: $*"; FAIL=1; fi; }
run 'Hub regression suite' npm run hub:test
run 'Multi-process scheduler reliability' timeout 60s node --test ai-phone-hub/multiproc.test.mjs
run 'Randomized multi-worker stress (two seeds)' timeout 60s env STRESS_SEEDS=2 node --test ai-phone-hub/stress.multi.test.mjs
run 'JavaScript syntax checks' bash -c 'find ai-phone-hub -maxdepth 1 -name "*.mjs" -print0 | xargs -0 -n1 node --check'
run 'Shell syntax checks' bash -c 'find deploy FREE-VIRTUAL-MASTER-REDROID-RUNNER self-host -type f -name "*.sh" -print0 | xargs -0 -n1 bash -n'
if [[ -x node_modules/.bin/vite ]]; then run 'Frontend production build' npm run build; else echo 'SKIP: frontend production build (Vite dependency missing; install npm dependencies first)'; fi
if [[ "${REDROID_REAL_TESTS:-0}" == 1 ]]; then run 'Live Redroid test suite' node --test ai-phone-hub/redroid.real.test.mjs; else echo 'SKIP: live Redroid tests (set REDROID_REAL_TESTS=1 on a compatible host)'; fi
if [[ "$FAIL" == 1 ]]; then echo '\nVerification failures occurred.' >&2; exit 1; fi
echo '\nVerification checks completed. Passing simulation/provider tests do not prove live Android operation.'
