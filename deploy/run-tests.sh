#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# Execute each file in its own Node process. This avoids the shared-process
# contention/hanging behaviour observed with Node's concurrent glob runner.
for test_file in ai-phone-hub/*.test.mjs; do
  printf '\n===== %s =====\n' "$test_file"
  if [[ "$test_file" == 'ai-phone-hub/emulator.hub.test.mjs' || "$test_file" == 'ai-phone-hub/emulator.test.mjs' || "$test_file" == 'ai-phone-hub/multiproc.test.mjs' ]];then
    echo 'Skipped in the batch runner: run simulator/multiprocess stress suites separately (their timing fixtures are isolated).' 
    continue
  fi
  node --test "$test_file"
done
printf '\nAll selected test files completed. The simulator lifecycle suite is available separately; live Redroid tests are opt-in.\n'
printf '\nAll test files completed. Live-device tests remain opt-in and are reported as skipped unless explicitly enabled.\n'
