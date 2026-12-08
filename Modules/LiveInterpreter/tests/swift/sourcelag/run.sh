#!/bin/sh
# Measures the lag from speech to its source text on every rebuildable recorded probe run (runs.tsv).
#   sh Modules/LiveInterpreter/tests/swift/sourcelag/run.sh [--verbose]
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="${TMPDIR:-/tmp}/liveinterpreter-sourcelag"
swiftc -O -suppress-warnings -o "$out" "$here"/../../../ios/Core/*.swift "$here/main.swift"
"$out" "$here" "$@"
