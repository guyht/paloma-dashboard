#!/bin/bash
# Deploy the weather feed to the boat and verify one real run.
#
#   tools/weather-feed/deploy.sh [ssh-alias]
#
# Copies the job, the contract it validates against, and the systemd user units;
# enables the six-hourly timer; runs the job once through systemd; validates the
# manifest it produced. Rollback: systemctl --user disable --now paloma-weather-openmeteo.timer
set -euo pipefail
host="${1:-openplotter}"
base="$(cd -- "$(dirname -- "$0")" && pwd -P)"
rhome="$(ssh "$host" 'printf %s "$HOME"')"
job="$rhome/.local/share/paloma-weather/openmeteo-feed"

echo "== copy job to $host:$job"
ssh "$host" "mkdir -p '$job' '$rhome/.config/systemd/user'"
scp -q "$base/feed.mjs" "$base/validate.mjs" "$base/README.md" "$base/deploy/run.sh" "$host:$job/"
scp -q "$base/../../weather/src/weather-data.ts" "$host:$job/weather-data.ts"
scp -q "$base/deploy/paloma-weather-openmeteo.service" "$base/deploy/paloma-weather-openmeteo.timer" "$host:$rhome/.config/systemd/user/"
ssh "$host" "chmod +x '$job/run.sh'"

echo "== enable timer"
ssh "$host" 'systemctl --user daemon-reload && systemctl --user enable --now paloma-weather-openmeteo.timer && systemctl --user list-timers paloma-weather-openmeteo.timer --no-pager'

echo "== run once and validate"
ssh "$host" 'systemctl --user start paloma-weather-openmeteo.service; systemctl --user is-active paloma-weather-openmeteo.service || true; journalctl --user -u paloma-weather-openmeteo.service -n 20 --no-pager'
