#!/bin/bash
# One feed run on the boat. Keeps the previous manifest if the run fails.
set -euo pipefail
base="$(cd -- "$(dirname -- "$0")" && pwd -P)"
out="$HOME/.signalk/node_modules/anchor-watch-paloma/weather/openmeteo"
bbox="${PALOMA_WX_BBOX:--85,4,-70,17}"
step="${PALOMA_WX_STEP:-0.5}"
mkdir -p "$out"
exec 9>"$base/feed.lock"
flock -w 900 9
status=0
node "$base/feed.mjs" --bbox "$bbox" --step "$step" --days 5 --frame-hours 3 --max-frames 32 \
  --batch 50 --rate 480 --out "$out" || status=$?
if [ "$status" -eq 0 ]; then
  node "$base/validate.mjs" "$out" --contract "$base/weather-data.ts" --min-layers 4 --min-frames 8 || status=$?
fi
exit "$status"
