#!/bin/sh
# Builds the source-placement attack with the Swift core and runs it.
#   sh Modules/LiveInterpreter/tests/swift/sourceattack/run.sh [--verbose]
# CORE=<dir> builds it with another copy of ios/Core (to compare an earlier version).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
core="${CORE:-$here/../../../ios/Core}"
out="${TMPDIR:-/tmp}/liveinterpreter-sourceattack"
swiftc -O -suppress-warnings -o "$out" "$core"/*.swift "$here/main.swift"
"$out" "$@"
