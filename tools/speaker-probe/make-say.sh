#!/bin/sh
# Synthetic voices from macOS `say`: the same voice family in English (en_US) and Mandarin (zh_CN),
# several sentence lengths each. A weak proxy for real people (no room, no mumbling, identical
# delivery every time); it is here because it is the only source of "one voice, two languages" that
# needs no download.
#
#   sh tools/speaker-probe/make-say.sh
#
# Writes tools/speaker-probe/data/say/<voice>-<lang>-<n>.wav (16 kHz mono 16-bit) and index.json.
set -e
cd "$(dirname "$0")"
out=data/say
mkdir -p "$out"

en1="Yes."
en2="Did you eat yet?"
en3="I bought milk and eggs this morning."
en4="Can you take the trash out tonight, it is getting full."
en5="I think we should clean the kitchen together on Saturday morning before the guests come over."
en6="Tomorrow I have class until five, then I am going to the gym, so I will probably be home around seven thirty."
zh1="好。"
zh2="你吃饭了吗？"
zh3="我今天早上买了牛奶和鸡蛋。"
zh4="你今天晚上能把垃圾拿出去吗？快满了。"
zh5="我觉得我们周六早上应该一起打扫厨房，客人下午就要来了。"
zh6="明天我上课到五点，然后去健身房，所以大概七点半才到家，你们先吃吧。"

# Voice families that exist in both languages (male: Eddy, Grandpa, Reed, Rocko; female: Flo, Grandma, Sandy, Shelley),
# plus Tingting (Mandarin only) and Samantha (English only).
voices="Eddy:m Flo:f Grandma:f Grandpa:m Reed:m Rocko:m Sandy:f Shelley:f"
echo "[" > "$out/index.json"
first=1
emit() { # voice gender lang n file
  if [ $first -eq 0 ]; then echo "," >> "$out/index.json"; fi
  first=0
  printf '{"file":"%s","speaker":"%s","gender":"%s","language":"%s","n":%s}' "$5" "$1" "$2" "$3" "$4" >> "$out/index.json"
}
for entry in $voices; do
  v=${entry%%:*}; g=${entry##*:}
  for n in 1 2 3 4 5 6; do
    eval "t=\$en$n"; f="$v-en-$n.wav"
    say -v "$v (English (US))" --data-format=LEI16@16000 -o "$out/$f" "$t"; emit "$v" "$g" en $n "$f"
    eval "t=\$zh$n"; f="$v-zh-$n.wav"
    say -v "$v (Chinese (China mainland))" --data-format=LEI16@16000 -o "$out/$f" "$t"; emit "$v" "$g" zh $n "$f"
  done
done
for n in 1 2 3 4 5 6; do
  eval "t=\$zh$n"; f="Tingting-zh-$n.wav"; say -v Tingting --data-format=LEI16@16000 -o "$out/$f" "$t"; emit Tingting f zh $n "$f"
  eval "t=\$en$n"; f="Samantha-en-$n.wav"; say -v Samantha --data-format=LEI16@16000 -o "$out/$f" "$t"; emit Samantha f en $n "$f"
done
echo "]" >> "$out/index.json"
echo "wrote $(ls "$out"/*.wav | wc -l | tr -d ' ') clips to $out"
