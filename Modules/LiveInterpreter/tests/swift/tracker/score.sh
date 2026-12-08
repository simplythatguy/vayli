#!/bin/sh
# Scores the tracker on every recorded probe run that has clip timings and hand labels (runs.tsv, oracle/).
#   sh Modules/LiveInterpreter/tests/swift/tracker/score.sh [--verbose]
# TRACKER=<file> scores another UtteranceTracker.swift (to compare an earlier version).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
core="$here/../../../ios/Core"
probe="$here/../../../../../tools/live-probe"
out="${TMPDIR:-/tmp}/liveinterpreter-tracker-score"
if [ -n "${TRACKER:-}" ]; then
  sources="$(ls "$core"/*.swift | grep -v '/UtteranceTracker.swift$') $TRACKER"
else
  sources="$core/*.swift"
fi
# shellcheck disable=SC2086
swiftc -O -o "$out" $sources "$here/main.swift"
mode="--summary"
[ "${1:-}" = "--verbose" ] && mode=""
while IFS="$(printf '\t')" read -r run clip; do
  printf '%s: ' "$clip"
  # shellcheck disable=SC2086
  "$out" "$probe/results/$run.json" "$probe/clips/$clip.json" --oracle "$here/oracle/$clip.tsv" $mode
done < "$here/runs.tsv"
