#!/usr/bin/env bash
# Downloads the dictionary sources into <dir> (keep it outside the repo).
#   bash tools/dict/fetch.sh <dir> && bun tools/dict/build.ts <dir>
set -euo pipefail
dir="$1"
mkdir -p "$dir"
cd "$dir"
curl -fsSL -o cedict.txt.gz https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz
gunzip -f cedict.txt.gz
curl -fsSL -o fw_zh_cn_full.txt https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/zh_cn/zh_cn_full.txt
curl -fsSL -o jieba_dict.txt https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt
for level in 1 2 3 4 5 6; do
  curl -fsSL -o "hsk_old_$level.json" "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/wordlists/exclusive/old/$level.min.json"
done
grep -m1 '^#! date=' cedict.txt
