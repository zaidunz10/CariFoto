#!/bin/sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
LIB=${LIB:-/c/Users/JONAS/lemo-opuscar}
export LIB
[ -f "$LIB/core/render/video.mjs" ] || { echo "set LIB to the Lemo-Opuscar library folder"; exit 1; }
cd "$LIB"
PY="$LIB/.venv/bin/python"

node core/render/events.mjs "$HERE"
node core/render/readcheck.mjs "$HERE" --size 1080x1920 --step 0.2
"$PY" "$HERE/sound.py"
node core/render/video.mjs "$HERE" --fps 30 --workers 6 --size 1080x1920 --out "$HERE/out/video30.mp4"
sh core/render/mux.sh "$HERE/out/video30.mp4" "$HERE/out/mix.wav" "$HERE/carifoto-reel.mp4" 30 0
node "$HERE/subs_export.mjs"
"$PY" core/render/srt.py "$HERE/out/subs.json" "$HERE/subtitles_id.srt"
node core/render/still.mjs "$HERE" 87.5 --size 1080x1920 --q nosubs=1 --prefix po_ --out "$HERE/out"
cp "$HERE/out/po_87.5.jpg" "$HERE/poster.jpg"
echo "built $HERE/carifoto-reel.mp4"
