#!/bin/sh
# Scores the tracker on every recorded probe run that has clip timings and hand labels (runs.tsv, oracle/).
#   sh Modules/LiveInterpreter/tests/swift/tracker/score.sh [--verbose] [--parts]
# Lines come from the engine's voice activity over the clip's audio; `--parts` makes them the clip's parts (round 5).
# TRACKER=<file> scores another UtteranceTracker.swift (to compare an earlier version).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
core="${CORE:-$here/../../../ios/Core}"
probe="$here/../../../../../tools/live-probe"
out="${TMPDIR:-/tmp}/liveinterpreter-tracker-score"
if [ -n "${TRACKER:-}" ]; then
  sources="$(ls "$core"/*.swift | grep -v '/UtteranceTracker.swift$') $TRACKER"
else
  sources="$core/*.swift"
fi
# shellcheck disable=SC2086
swiftc -O -suppress-warnings -o "$out" $sources "$here/main.swift"
mode="--summary"
parts=""
for argument in "$@"; do
  [ "$argument" = "--verbose" ] && mode=""
  [ "$argument" = "--parts" ] && parts="--parts"
done
while IFS="$(printf '\t')" read -r run clip; do
  printf '%s: ' "$clip"
  # shellcheck disable=SC2086
  "$out" "$probe/results/$run.json" "$probe/clips/$clip.json" --oracle "$here/oracle/$clip.tsv" $mode $parts
done < "$here/runs.tsv"
