#!/bin/sh
# Typechecks every iOS engine file (not only `Core`) against the iOS simulator SDK, without building the app: the
# Nitro bridge and its generated types are stubbed (stubs/NitroStubs.swift); HybridLiveInterpreter.swift, which only
# forwards to the engine, is left out. Needs Xcode.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
ios="$here/../../ios"
work="${TMPDIR:-/tmp}/liveinterpreter-typecheck"
mkdir -p "$work"
find "$work" -maxdepth 1 -name '*.swift' -delete
for file in "$ios"/*.swift; do
  name="$(basename "$file")"
  [ "$name" = "HybridLiveInterpreter.swift" ] && continue
  sed 's/^import NitroModules$//' "$file" > "$work/$name"
done
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
xcrun --sdk iphonesimulator swiftc -typecheck -sdk "$sdk" -target arm64-apple-ios16.0-simulator \
  "$work"/*.swift "$ios"/Core/*.swift "$here"/stubs/NitroStubs.swift
echo "typecheck ok"
