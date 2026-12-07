#!/bin/sh
# Builds the replay tool with the Swift core and runs it on one recorded probe run.
#   sh Modules/LiveInterpreter/tests/swift/replay/run.sh <run.json> <clip.json> [--gap-ms 1000] [--no-hold] [--no-repeats] [--chunks]
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="${TMPDIR:-/tmp}/liveinterpreter-replay"
swiftc -O -o "$out" "$here"/../../../ios/Core/*.swift "$here/main.swift"
"$out" "$@"
