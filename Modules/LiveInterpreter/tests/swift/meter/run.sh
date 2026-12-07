#!/bin/sh
# Builds the meter tool with the Swift core and prints the meter feed for a clip, as the engine
# would emit it (10 ms deliveries, voice detection per 40 ms chunk, about 30 events a second).
#   sh Modules/LiveInterpreter/tests/swift/meter/run.sh <clip.wav> [--gain-db 0] [--noise-db -65] [--rows] [--json out.json] [--muted-from-ms A --muted-to-ms B]
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="${TMPDIR:-/tmp}/liveinterpreter-meter"
swiftc -O -o "$out" "$here"/../../../ios/Core/*.swift "$here/../MeterRoom.swift" "$here/main.swift"
"$out" "$@"
