#!/bin/sh
# Re-encode coach mp3 clips to mono Opus-in-Ogg 24 kbps into a NEW folder (originals untouched).
# usage: tts/convert_opus.sh [outdir]   (default tts/out-opus24/<coach>/<lang>/*.opus, same layout as game/coach/audio)
cd "$(dirname "$0")/.." || exit 1
OUT=${1:-tts/out-opus24}
find game/coach/audio -name '*.mp3' | xargs -P "$(nproc)" -I{} sh -c '
  f="{}"; r=${f#game/coach/audio/}; o="'"$OUT"'/${r%.mp3}.opus"; mkdir -p "$(dirname "$o")"
  [ -s "$o" ] || ffmpeg -nostdin -v error -y -i "$f" -ac 1 -c:a libopus -b:a 24k -application voip "$o"'
