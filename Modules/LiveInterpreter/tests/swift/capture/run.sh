#!/bin/sh
# Capture stress test: the real FloatRing, CaptureWorker and CaptureGenerations from ios/Core.
#   sh Modules/LiveInterpreter/tests/swift/capture/run.sh [seconds]
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="${TMPDIR:-/tmp}/liveinterpreter-capture-stress"
swiftc -O -o "$out" "$here"/../../../ios/Core/*.swift "$here/Adapter.swift" "$here/main.swift"
"$out" "$@"
