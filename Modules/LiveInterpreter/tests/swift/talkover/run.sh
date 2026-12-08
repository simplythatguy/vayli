#!/bin/sh
# Talk-over on the echo harness, offline: the engine's CaptureGate and TalkOverDetector on recorded audio.
#   sh Modules/LiveInterpreter/tests/swift/talkover/run.sh [false|replies]
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../../../.." && pwd)"
out="${TMPDIR:-/tmp}/liveinterpreter-talkover"
swiftc -O -o "$out" "$here"/../../../ios/Core/*.swift "$here/main.swift"
"$out" "$root" "$@"
