#!/bin/zsh
# Records one cold launch of the installed app on a booted simulator and writes its luminance per frame.
# usage: record.sh <simulator udid> <dark|light> <out dir> <label>
#   -> <out>/<label>.mp4 and <out>/<label>.lum (frame, whole-frame mean, background-band mean; 0-255, 60 fps)
# The band (x 5-95 %, y 62-88 %) is plain page background on the first-run and Live screens.
set -u
U=$1; MODE=$2; D=$3; L=$4; mkdir -p $D
xcrun simctl terminate $U com.simplythatguy.vayli >/dev/null 2>&1
xcrun simctl ui $U appearance $MODE
sleep 1.5
xcrun simctl io $U recordVideo --codec h264 --force $D/$L.mp4 >/dev/null 2>&1 &
REC=$!
sleep 1.2
xcrun simctl launch $U com.simplythatguy.vayli >/dev/null
sleep 4.5
kill -INT $REC; wait $REC
for K in full band; do
  if [ $K = full ]; then C=""; else C="crop=iw*0.9:ih*0.26:iw*0.05:ih*0.62,"; fi
  ffmpeg -v error -i $D/$L.mp4 -vf "fps=60,scale=out_range=full,format=gray,${C}signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=$D/$L.$K" -f null -
done
paste <(grep -oE 'YAVG=[0-9.e+-]+' $D/$L.full | cut -d= -f2) <(grep -oE 'YAVG=[0-9.e+-]+' $D/$L.band | cut -d= -f2) |
  awk '{printf "%d\t%.1f\t%.1f\n", NR-1, $1, $2}' > $D/$L.lum
rm -f $D/$L.full $D/$L.band
