#!/usr/bin/env bash
# Only the foreground test command determines the result of this step.
set -e
node scripts/browser-timings.mjs --watch &
timer=$!
trap 'kill "$timer" 2>/dev/null || true' EXIT
if [[ ${GITHUB_JOB:-} == visual || ${GITHUB_JOB:-} == e2e ]]; then
  case "${BROWSER_NAME:-}" in
    chromium) browser=Chromium ;;
    firefox) browser=Firefox ;;
    webkit) browser=WebKit ;;
    *) browser=Browser ;;
  esac
  # Include the browser processes in CPU time, without changing the test command.
  TIMEFORMAT="$browser $GITHUB_JOB timing (seconds) elapsed=%3R user=%3U system=%3S"
  time source "$1"
else
  source "$1"
fi
