#!/bin/sh
# Builds the probe from the module's Swift core (Modules/SpeakerId/ios/Core) and runs it here.
#   sh tools/speaker-probe/run.sh observe ascend | simulate ascend [-v] [key=value…] | bench | check-fbank
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$here/build"
swiftc -O -o "$here/build/speaker-probe" "$here/../../Modules/SpeakerId/ios/Core"/*.swift "$here/main.swift"
cd "$here" && PROBE_ROOT="$here" "$here/build/speaker-probe" "$@"
