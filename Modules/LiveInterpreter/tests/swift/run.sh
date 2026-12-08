#!/bin/sh
# Compiles the platform-independent Swift core with the test runner and runs it on macOS.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
core="$here/../../ios/Core"
out="${TMPDIR:-/tmp}/liveinterpreter-core-tests"
swiftc -O -o "$out" "$core"/*.swift "$here/MeterRoom.swift" "$here/Conversations.swift" "$here/main.swift"
"$out"
