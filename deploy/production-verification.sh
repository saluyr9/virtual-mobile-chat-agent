#!/usr/bin/env bash
# Verification harness for a deployed Virtual Mobile Chat Agent.
# Local checks do not claim to prove live Android operation.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
LIVE=0
for arg in "$@"; do
  case "$arg" in
    --live-redroid) LIVE=1;;
    --help|-h) echo 'Usage: bash deploy/production-verification.sh [--live-redroid]'; exit 0;;
    *) echo "Unknown option: $arg" >&2; exit 2;;
  esac
done
printf '\n== JavaScript syntax ==\n'
find ai-phone-hub -maxdepth 1 -name '*.mjs' -print0 | xargs -0 -n1 node --check
printf '\n== Shell syntax ==\n'
find deploy FREE-VIRTUAL-MASTER-REDROID-RUNNER self-host -type f -name '*.sh' -print0 | xargs -0 -n1 bash -n
printf '\n== Hub regression suite ==\n'
npm run hub:test
printf '\n== Frontend production build ==\n'
npm run build
if [[ "$LIVE" == 1 ]]; then
  printf '\n== Live Redroid tests ==\n'
  REDROID_REAL_TESTS=1 node --test ai-phone-hub/redroid.real.test.mjs
else
  echo 'Live Android tests not run. Add --live-redroid on a configured compatible host.'
fi
printf '\nVerification finished. A passing simulated/provider suite is not evidence of live Android operation.\n'
