#!/bin/sh
# Generates the probe's test speech with macOS `say`, as 16 kHz mono 16-bit WAV.
# Usage: sh tools/live-probe/make-clips.sh   (writes tools/live-probe/clips/*.wav)
set -eu
dir="$(cd "$(dirname "$0")" && pwd)/clips"
mkdir -p "$dir"
make() { # name voice text
  say -v "$2" -o "$dir/$1.aiff" "$3"
  afconvert -f WAVE -d LEI16@16000 -c 1 "$dir/$1.aiff" "$dir/$1.wav"
  rm "$dir/$1.aiff"
}
make en-short Samantha "Hey, did you finish the groceries? I bought milk and eggs this morning."
make zh-short Tingting "你好，今天晚上我们一起做饭吧。你想吃什么？"
make en-male "Reed (English (US))" "Sure, I can cook tonight. How about noodles with some vegetables?"
make zh-male "Reed (Chinese (China mainland))" "好啊，我下班以后去超市买菜，大概七点到家。"
make en-paragraph Samantha "So here is the plan for the weekend. On Saturday morning I want to clean the kitchen and the living room, because the floor is getting really dirty. After that, we could walk to the market near the station and buy fruit for the whole week. In the afternoon my friend from work is coming over, so please don't leave your shoes in the hallway. On Sunday I will probably sleep late, and then maybe we can watch a movie together in the evening."
make zh-paragraph Tingting "我跟你说一下这个周末的安排。星期六早上我要打扫厨房和客厅，因为地板真的有点脏了。打扫完以后，我们可以一起走到车站旁边的市场，买一个星期要吃的水果。下午我的同事要来家里玩，所以请你不要把鞋子放在走廊上。星期天我可能会睡懒觉，晚上我们也许可以一起看一部电影。"
ls -l "$dir"
bun "$(dirname "$0")/concat.ts" "$dir/conversation.wav" 1500 "$dir/en-short.wav" "$dir/zh-short.wav" "$dir/en-male.wav" "$dir/zh-male.wav"
bun "$(dirname "$0")/concat.ts" "$dir/long.wav" 1500 "$dir/en-paragraph.wav" "$dir/zh-paragraph.wav" "$dir/conversation.wav"
bun "$(dirname "$0")/concat.ts" "$dir/english.wav" 1500 "$dir/en-paragraph.wav" "$dir/en-short.wav" "$dir/en-male.wav"
bun "$(dirname "$0")/concat.ts" "$dir/turns.wav" 7000 "$dir/en-short.wav" "$dir/zh-short.wav" "$dir/en-male.wav" "$dir/zh-male.wav"
