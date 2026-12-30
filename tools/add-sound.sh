#!/bin/sh
# Prepares a recording for the game: cuts the silence before it, evens out the loudness and makes it small.
# sh tools/add-sound.sh plug recording.mp3
set -e
name=$1; from=$2; to="$(dirname "$0")/../src/sounds/$name.mp3"
cut="aformat=channel_layouts=mono,silenceremove=start_periods=1:start_threshold=-42dB"
peak=$(ffmpeg -hide_banner -i "$from" -af "$cut,volumedetect" -f null - 2>&1 | sed -n 's/.*max_volume: \(.*\) dB/\1/p' | tail -1)
ffmpeg -hide_banner -loglevel error -y -i "$from" -map_metadata -1 -af "$cut,volume=$(awk "BEGIN{print -3-($peak)}")dB,areverse,afade=t=in:d=0.03,areverse" -ar 44100 -b:a 80k "$to"
ls -l "$to" | awk '{print $5, $9}'
