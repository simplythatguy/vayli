#!/bin/sh
# Sustained hold of one TranslationVoice (macOS, offline rendering): memory while holding and draining.
#   sh Modules/LiveInterpreter/tests/swift/voice/run.sh <raw-translation-24k.wav> [minutes]
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="${TMPDIR:-/tmp}/liveinterpreter-voice-hold"
swiftc -O -o "$out" "$here"/../../../ios/Core/*.swift "$here/../../../ios/TranslationVoice.swift" "$here/main.swift"
"$out" "$@"
