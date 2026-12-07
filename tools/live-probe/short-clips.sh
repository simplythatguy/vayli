#!/bin/sh
# Very short utterances, one per clip, for checking what the service makes of single words
# (a spoken "Yes." once came back as "ə."). Writes clips/short-*.wav.
#   sh tools/live-probe/short-clips.sh
#   GEMINI_API_KEY=… bun tools/live-probe/probe.ts --gap-ms 2500 tools/live-probe/clips/short-*.wav
set -eu
dir="$(cd "$(dirname "$0")" && pwd)/clips"
make() {
  say -v "$2" -o "$dir/$1.aiff" "$3"
  afconvert -f WAVE -d LEI16@16000 -c 1 "$dir/$1.aiff" "$dir/$1.wav"
  rm "$dir/$1.aiff"
}
make short-en-yes Samantha "Yes."
make short-en-no Samantha "No."
make short-en-okay Samantha "Okay."
make short-en-yeah Samantha "Yeah."
make short-en-sure Reed "Sure."
make short-en-thanks Reed "Thanks."
make short-zh-hao Tingting "好。"
make short-zh-dui Tingting "对。"
make short-zh-bushi Tingting "不是。"
make short-zh-xing Tingting "行。"
make short-zh-en Tingting "嗯。"
make short-zh-xiexie Tingting "谢谢。"
# The side check (Sides.ios.harness.ts): Chinese, English, a misheard male Mandarin voice, short words.
bun "$dir/../concat.ts" "$dir/sides.wav" 3000 "$dir/zh-short.wav" "$dir/en-short.wav" "$dir/zh-male.wav" "$dir/short-en-sure.wav" \
  "$dir/short-zh-hao.wav" "$dir/short-en-yes.wav" "$dir/en-male.wav" "$dir/short-zh-bushi.wav"
