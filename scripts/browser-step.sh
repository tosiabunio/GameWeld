#!/usr/bin/env bash
# Only the foreground test command determines the result of this step.
set -e
node scripts/browser-timings.mjs --watch &
timer=$!
trap 'kill "$timer" 2>/dev/null || true' EXIT
source "$1"
