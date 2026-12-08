#!/bin/sh
# Builds the conversation replay with the Swift core and runs it on one conversations file.
#   sh Modules/LiveInterpreter/tests/swift/conversations/run.sh <file.tsv> [--all]
# TRACKER=<file> builds it with another UtteranceTracker.swift (to compare an earlier version).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
core="${CORE:-$here/../../../ios/Core}"
out="${TMPDIR:-/tmp}/liveinterpreter-conversations"
if [ -n "${TRACKER:-}" ]; then
  sources="$(ls "$core"/*.swift | grep -v '/UtteranceTracker.swift$') $TRACKER"
else
  sources="$core/*.swift"
fi
# shellcheck disable=SC2086
swiftc -O -suppress-warnings -o "$out" $sources "$here/../Conversations.swift" "$here/main.swift"
"$out" "$@"
