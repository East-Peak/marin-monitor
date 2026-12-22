#!/bin/bash
# sync-runner.sh — Wrapper for launchd-scheduled sync jobs.
# Usage: sync-runner.sh <job>
#
# Residential jobs (coffee-index, cappuccino, wine-index,
# dog-walker) run here because their targets block datacenter IPs.
# They get the blob token from 1Password and nothing else, and never the
# scrape proxy: this machine is the residential egress.
#
# Logs to ~/Library/Logs/marin-monitor/

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
LOG_DIR="$HOME/Library/Logs/marin-monitor"
mkdir -p "$LOG_DIR"

JOB="${1:-}"
if [[ -z "$JOB" ]]; then
  echo "Usage: sync-runner.sh <job>" >&2
  exit 1
fi

LOGFILE="$LOG_DIR/sync-${JOB}.log"
TIMESTAMP="$(date '+%Y-%m-%d %H:%M:%S')"

# Keep log file from growing unbounded — truncate to last 500 lines before appending
if [[ -f "$LOGFILE" ]] && [[ "$(wc -l < "$LOGFILE")" -gt 1000 ]]; then
  tail -500 "$LOGFILE" > "$LOGFILE.tmp" && mv "$LOGFILE.tmp" "$LOGFILE"
fi

# launchd has no job timeout and never starts a second instance of a label, so
# a hung browser would block every later run. Kill the job after N seconds.
run_with_timeout() {
  local seconds="$1"
  shift
  "$@" &
  local pid=$!
  ( sleep "$seconds" && kill -TERM "$pid" 2>/dev/null && echo "killed after ${seconds}s" >&2 ) &
  local watchdog=$!
  local status=0
  wait "$pid" || status=$?
  kill "$watchdog" 2>/dev/null || true
  return "$status"
}

{
  echo "=== sync:${JOB} started at ${TIMESTAMP} ==="

  export PATH="/opt/homebrew/bin:$PATH"
  cd "$PROJECT_DIR"

  case "$JOB" in
    activity)
      node scripts/extract-activity-feeds.mjs
      ;;
    police)
      node scripts/extract-police-logs.mjs
      ;;
    grocery-basket | rivian-lease)
      # Stopped 2026-11-03 (COSTDATA Q1): their publishers' terms bar automated access.
      echo "sync:${JOB} is stopped (publisher terms); not run" >&2
      ;;
    ikon-pass)
      # Stopped 2026-11-13 (COSTDATA Q1): Alterra's web terms bar bots and scraping.
      echo "sync:${JOB} is stopped (publisher terms); not run" >&2
      ;;
    coffee-index | cappuccino | wine-index | dog-walker | usda-food-plans | pge-ev2 | range-rover-lease | redfin-cities | bls-food-at-home)
      unset SCRAPE_PROXY_URL SCRAPE_PROXY_SECRET
      BLOB_READ_WRITE_TOKEN="$("$HOME/.openclaw/workspace/scripts/with-keys" --env-file scripts/launchd/sync.env.op -- /usr/bin/printenv BLOB_READ_WRITE_TOKEN || true)"
      [[ -n "$BLOB_READ_WRITE_TOKEN" ]] || { echo "BLOB_READ_WRITE_TOKEN not supplied by 1Password" >&2; exit 1; }
      export BLOB_READ_WRITE_TOKEN
      # However the job ends from here, say so: /api/health/jobs names the ones that failed.
      trap 'status=$?; run_with_timeout 60 node scripts/record-job-run.mjs "$JOB" "$status" || true; exit "$status"' EXIT
      # Another project's Playwright install can prune the browser this repo pins
      # from the shared cache (broke both coffee syncs 2026-12-14). Repair it first.
      if grep -q playwright "scripts/sync-${JOB}.mjs"; then
        run_with_timeout 600 node scripts/ensure-playwright-browser.mjs
      fi
      run_with_timeout 1200 node scripts/sync-${JOB}.mjs
      ;;
    *)
      echo "Unknown job: $JOB" >&2
      exit 1
      ;;
  esac

  echo "=== sync:${JOB} finished at $(date '+%Y-%m-%d %H:%M:%S') ==="
  echo ""
} >> "$LOGFILE" 2>&1
