#!/bin/sh
# Builds the tracker replay with the Swift core and runs it on one recorded probe run.
#   sh Modules/LiveInterpreter/tests/swift/tracker/run.sh <run.json> <clip.json> [--gap-ms 1000]
# TRACKER=<file> builds it with another UtteranceTracker.swift (to compare an earlier version).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
core="${CORE:-$here/../../../ios/Core}"
out="${TMPDIR:-/tmp}/liveinterpreter-tracker-replay"
if [ -n "${TRACKER:-}" ]; then
  sources="$(ls "$core"/*.swift | grep -v '/UtteranceTracker.swift$') $TRACKER"
else
  sources="$core/*.swift"
fi
# shellcheck disable=SC2086
swiftc -O -o "$out" $sources "$here/main.swift"
"$out" "$@"
