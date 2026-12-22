#!/bin/sh
# Refresh the same-origin NOAA NDBC observation file, retaining the last good copy on failure.
set -eu
dir=${1:?Supply the served weather directory}
mkdir -p "$dir"
tmp=$(mktemp "$dir/.ndbc.XXXXXX")
trap 'rm -f "$tmp"' EXIT
curl -fsS --connect-timeout 10 --max-time 45 https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt -o "$tmp"
grep -q '^#STN .*LAT .*LON' "$tmp"
test "$(wc -l < "$tmp")" -gt 2
chmod 644 "$tmp"
mv "$tmp" "$dir/ndbc.txt"
