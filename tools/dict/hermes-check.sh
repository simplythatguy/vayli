#!/usr/bin/env bash
# Usage: HERMES=/path/to/hermes bash tools/dict/hermes-check.sh <work-dir>
# Bundles tools/dict/hermes-check.ts, runs it from source and from bytecode
# (hermesc from node_modules/nitro-hermes-darwin-arm64, the compiler NitroUI uses).
set -euo pipefail
work="$1"
root="$(cd "$(dirname "$0")/../.." && pwd)"
hermesc="${HERMESC:-$(find "$root/node_modules" -path "*nitro-hermes-darwin-arm64/bin/hermesc" -not -path "*/.old_modules-*" | head -1)}"
mkdir -p "$work"
bun build "$root/tools/dict/hermes-check.ts" --target browser --format iife --outfile "$work/check.js" >/dev/null
"$hermesc" -O -emit-binary -out "$work/check.hbc" "$work/check.js"
echo "bundle: $(wc -c < "$work/check.js") bytes JS, $(wc -c < "$work/check.hbc") bytes bytecode"
echo "--- source"
/usr/bin/time -l "$HERMES" "$work/check.js" 2> "$work/time-src.txt"
grep -E "maximum resident" "$work/time-src.txt"
echo "--- bytecode"
/usr/bin/time -l "$HERMES" "$work/check.hbc" 2> "$work/time-hbc.txt"
grep -E "maximum resident" "$work/time-hbc.txt"
