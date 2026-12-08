#!/bin/bash
# One feed run on the boat. Keeps the previous manifest if the run fails.
#
# Contract: the app fetches <mount>/weather/manifest.json and resolves every
# frame URL relative to that manifest. So the manifest AND the layer
# directories it points at live in the package-root weather/ directory, which is
# served through the public/weather symlink. Writing anywhere else (the old
# weather/openmeteo/) 404s every forecast layer in the app.
set -euo pipefail
base="$(cd -- "$(dirname -- "$0")" && pwd -P)"
pkg="${PALOMA_WX_PKG:-$HOME/.signalk/node_modules/paloma-dashboard}"
out="$pkg/weather"
bbox="${PALOMA_WX_BBOX:--85,4,-70,17}"
step="${PALOMA_WX_STEP:-0.5}"
mkdir -p "$out"
# A release replaces public/ wholesale, so the served link is re-created here on
# every run: the manifest is reachable at <mount>/weather/manifest.json minutes
# after any package install, without touching the app.
ln -sfn ../weather "$pkg/public/weather"
exec 9>"$base/feed.lock"
flock -w 900 9
status=0
node "$base/feed.mjs" --bbox "$bbox" --step "$step" --days 5 --frame-hours 3 --max-frames 32 \
  --batch 50 --rate 480 --out "$out" || status=$?
if [ "$status" -eq 0 ]; then
  node "$base/validate.mjs" "$out" --contract "$base/weather-data.ts" --min-layers 4 --min-frames 8 || status=$?
fi
exit "$status"
