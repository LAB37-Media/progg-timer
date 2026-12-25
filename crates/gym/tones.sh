#!/bin/sh
# Regenerate the three notification assets with FFmpeg and libmp3lame.
set -eu
cd "$(dirname "$0")"
mkdir -p cues
make_alert() {
  ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=$2:duration=$3:sample_rate=44100" \
    -af "afade=t=in:st=0:d=0.008,afade=t=out:st=0.015:d=$4,volume=3,apad=pad_dur=0.15" \
    -map_metadata -1 -codec:a libmp3lame -b:a 96k -ac 1 "cues/$1.mp3"
}
make_alert go 880 0.28 0.265
make_alert rest 440 0.28 0.265
make_alert finish 330 0.55 0.535
