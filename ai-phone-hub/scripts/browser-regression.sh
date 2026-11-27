#!/bin/sh
# Starts a fresh server per check and runs every browser check. Needs Playwright (pip install playwright && playwright install chromium).
# usage: sh scripts/browser-regression.sh        (exit code != 0 if any check fails)
cd "$(dirname "$0")/.." || exit 1
fail=0; port=3600
run() { # name, script, args..., with optional server env passed through the environment
  name=$1; shift; port=$((port+1)); rm -f /tmp/brr-$port.db*
  PORT=$port DB_FILE=/tmp/brr-$port.db node server.mjs >/tmp/brr-$port.log 2>&1 & pid=$!
  sleep 1; out=$(timeout 200 python3 "$@" "http://localhost:$port" 2>&1 | tail -3); code=$?; kill $pid 2>/dev/null
  echo "== $name: $(echo "$out" | tail -1 | cut -c1-160)"
  case "$out" in *Traceback*) fail=1;; *"PROBLEMS: none"*) ;; *PROBLEMS*) fail=1;; esac
}
# lifecycle.py needs the emulator-fixture provider and runs in its own block below
for f in scripts/browser/*.py; do case "$f" in */lifecycle.py) continue;; esac; run "$(basename $f)" "$f"; done
run "layout (390-1280px)" scripts/layout-check.py
run "accessibility tree" scripts/a11y-tree-check.py
run "labels: development simulator" scripts/label-check.py sim
# real-provider labelling needs a provider that reports simulated=false (a test fixture; NOT Android)
port=$((port+1)); rm -f /tmp/brr-$port.db*; PROVIDER=labelfixture PROVIDER_MODULE=test-support/label-fixture.mjs PORT=$port DB_FILE=/tmp/brr-$port.db node server.mjs >/tmp/brr-$port.log 2>&1 & pid=$!
sleep 1; out=$(timeout 100 python3 scripts/label-check.py "http://localhost:$port" real 2>&1 | tail -2); kill $pid 2>/dev/null; echo "== labels: real provider (fixture): $(echo "$out" | tail -1)"
case "$out" in *OK*) ;; *) fail=1;; esac
# device lifecycle UI (starting/running/failed/stopped) against the REAL EmulatorProvider driving the FAKE toolchain (a fixture; NOT Android)
port=$((port+1)); rm -f /tmp/brr-$port.db* /tmp/emu-fail; PROVIDER=emufake PROVIDER_MODULE=test-support/emulator-fake-fixture.mjs EMU_FAKE_FAIL_FILE=/tmp/emu-fail PORT=$port DB_FILE=/tmp/brr-$port.db node server.mjs >/tmp/brr-$port.log 2>&1 & pid=$!
sleep 2; out=$(EMU_FAKE_FAIL_FILE=/tmp/emu-fail timeout 280 python3 scripts/browser/lifecycle.py "http://localhost:$port" 2>&1 | tail -2); kill $pid 2>/dev/null; echo "== lifecycle UI (fake toolchain): $(echo "$out" | tail -1 | cut -c1-160)"
case "$out" in *Traceback*) fail=1;; *"PROBLEMS: none"*) ;; *) fail=1;; esac
exit $fail
