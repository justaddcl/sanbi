#!/usr/bin/env bash
# Starts the managed app, proves every mapped feature, and always stops the app.
# Needs .env.e2e and a local Postgres, so it also runs outside CircleCI.
set -euo pipefail

ready_timeout_seconds="${READY_TIMEOUT_SECONDS:-300}"
# In CircleCI's Node image the app would listen for "localhost" on ::1 only,
# where the readiness check cannot reach it. Preferring IPv4 keeps both on one.
export NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first"
export SANBI_VERIFY_ARTIFACTS_DIR=".e2e-runs/public"
rm -rf "$SANBI_VERIFY_ARTIFACTS_DIR"
log="$(mktemp)"

# Shown as it happens, so that the reason is there if the app dies mid-check.
pnpm verify:sanbi start > >(tee "$log") 2>&1 &
start_pid=$!

cleanup() {
  local status=$?
  if kill -0 "$start_pid" 2>/dev/null; then
    # A failed journey keeps its own exit code. After a pass, a failed cleanup
    # must still fail the run.
    pnpm verify:sanbi stop || {
      echo "The app or its database was not cleaned up."
      [[ "$status" -ne 0 ]] || status=1
    }
    kill "$start_pid" 2>/dev/null || true
    wait "$start_pid" || true
  else
    # Only this script should stop the app, so an early exit fails the run even
    # if every journey passed. Running stop here could end a run that this
    # script did not start.
    wait "$start_pid" || true
    echo "The app stopped on its own. Its database may not be cleaned up."
    [[ "$status" -ne 0 ]] || status=1
  fi
  rm -f "$log"
  exit "$status"
}
trap cleanup EXIT

fail() {
  echo "$1"
  exit 1
}

deadline=$((SECONDS + ready_timeout_seconds))
until grep -q '^Ready: ' "$log"; do
  kill -0 "$start_pid" 2>/dev/null ||
    fail "The app exited before becoming ready."
  ((SECONDS < deadline)) ||
    fail "The app did not become ready within ${ready_timeout_seconds} seconds."
  sleep 1
done

pnpm verify:sanbi check --all
