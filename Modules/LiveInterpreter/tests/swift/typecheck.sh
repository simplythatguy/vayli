#!/bin/sh
# Typechecks the iOS engine files on macOS without Xcode: everything in ios/ except the files that need
# UIKit or AVAudioSession (stubbed in stubs/IOSStubs.swift) and the Nitro bridge (stubs/NitroStubs.swift).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../../ios"
work="${TMPDIR:-/tmp}/liveinterpreter-typecheck"
mkdir -p "$work"
for name in AudioGraph DebugAudioRecorder EngineEvents FileAudioInput HeadphoneMotionObserver ListenerSet LiveEngine StageSet TranslateSession TranslationVoice; do
  sed 's/^import NitroModules$//' "$ios/$name.swift" > "$work/$name.swift"
done
swiftc -typecheck "$work"/*.swift "$ios"/Core/*.swift "$here"/stubs/*.swift
echo "typecheck ok"
