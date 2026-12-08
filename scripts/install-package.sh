#!/usr/bin/env bash
# install-package.sh — the only supported way to put a paloma-dashboard release
# on a vessel.
#
# Two things this enforces, because a release once carried the repo's nulled
# boat.json over Paloma's real bindings and left the helm showing
# "Dashboard startup failed":
#
#   1. boat.json is vessel property. It is not in the package, it is never
#      overwritten, and its hash is verified unchanged by the install. Passing
#      --replace-boat-json is the only way to move it, and it keeps a backup.
#   2. One install at a time. A lock beside the package directory makes a
#      concurrent install fail loudly instead of producing a hybrid tree.
#
# Usage:
#   scripts/install-package.sh [--package DIR] [--replace-boat-json] [--dry-run] TARBALL
#
# Exit codes: 0 installed, 2 refused (would change boat.json), 3 locked.
set -euo pipefail

package_dir="${HOME}/.signalk/node_modules/paloma-dashboard"
replace_boat_json=0
dry_run=0
tarball=""

while [ $# -gt 0 ]; do
  case "$1" in
    --package) package_dir="${2:?--package needs a directory}"; shift 2 ;;
    --replace-boat-json) replace_boat_json=1; shift ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help) sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "unknown option: $1" >&2; exit 64 ;;
    *) tarball="$1"; shift ;;
  esac
done

[ -n "$tarball" ] || { echo "usage: $0 [--package DIR] [--replace-boat-json] [--dry-run] TARBALL" >&2; exit 64; }
[ -f "$tarball" ] || { echo "no such tarball: $tarball" >&2; exit 66; }
tarball="$(cd "$(dirname "$tarball")" && pwd)/$(basename "$tarball")"

parent="$(dirname "$package_dir")"
mkdir -p "$parent"
lock="$parent/.paloma-dashboard-install.lock"
if ! mkdir "$lock" 2>/dev/null; then
  echo "another paloma-dashboard install is in progress (lock: $lock)" >&2
  exit 3
fi
staging="$(mktemp -d "${TMPDIR:-/tmp}/paloma-install.XXXXXX")"
hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}
cleanup() { rm -rf "$staging"; rmdir "$lock" 2>/dev/null || true; }
trap cleanup EXIT

tar -xzf "$tarball" -C "$staging" --strip-components=1
[ -f "$staging/public/index.html" ] || { echo "not a paloma-dashboard archive: no public/index.html" >&2; exit 65; }

boat="$package_dir/public/boat.json"
boat_before=""
if [ -f "$boat" ]; then
  boat_before="$(hash_file "$boat")"
fi

# A package that carries a boat.json can only be installed onto a vessel that
# has none, or with an explicit decision to replace it.
if [ -f "$staging/public/boat.json" ] && [ -n "$boat_before" ] && [ "$replace_boat_json" -ne 1 ]; then
  echo "refused: $tarball ships public/boat.json and $boat already holds this vessel's profile" >&2
  echo "         ($boat_before)" >&2
  echo "         re-pack without it, or pass --replace-boat-json to replace it deliberately." >&2
  exit 2
fi

echo "source   $tarball"
echo "target   $package_dir"
echo "boat.json before  ${boat_before:-<absent>}"
if [ "$dry_run" -eq 1 ]; then
  echo "would install $(find "$staging/public" -type f | wc -l | tr -d ' ') files; boat.json untouched"
  exit 0
fi

if [ -f "$staging/public/boat.json" ] && [ "$replace_boat_json" -eq 1 ] && [ -n "$boat_before" ]; then
  backup="$package_dir/public/boat.json.replaced-$(date -u +%Y%m%dT%H%M%SZ)"
  cp -p "$boat" "$backup"
  echo "backed up boat.json to $backup"
fi

mkdir -p "$package_dir"
# --delete makes the installed tree exactly the archive; boat.json and the
# release metadata are excluded from deletion and from overwriting so an
# install can never move the vessel's own configuration or lose the receipt.
# --checksum, not rsync's default size+mtime quick check: npm gives every file
# in the archive the same fixed 1985 timestamp, so a rebuilt bundle with the same
# byte length was silently skipped and the helm kept the previous build while
# index.html moved — a hybrid tree that every file hash agreed with.
rsync -ac --delete \
  --exclude 'public/boat.json' \
  --exclude 'RELEASE.json' \
  --exclude '/weather' \
  --exclude 'public/weather' \
  "$staging/" "$package_dir/"

boat_after=""
if [ -f "$boat" ]; then
  boat_after="$(hash_file "$boat")"
elif [ -f "$package_dir/public/boat.default.json" ]; then
  # A first install has no vessel profile yet: start from the packaged default
  # rather than a 404, and leave it writable only by its owner.
  cp "$package_dir/public/boat.default.json" "$boat"
  chmod 600 "$boat"
  boat_after="$(hash_file "$boat")"
  echo "seeded boat.json from the packaged default ($boat_after)"
fi

if [ -n "$boat_before" ] && [ "$boat_before" != "$boat_after" ]; then
  echo "FAILED: boat.json changed during install ($boat_before -> ${boat_after:-<missing>})" >&2
  exit 2
fi

node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$boat"
[ -f "$package_dir/public/index.html" ] || { echo "FAILED: no public/index.html after install" >&2; exit 2; }

echo "boat.json after   ${boat_after:-<absent>} (unchanged)"
echo "index.html        $(hash_file "$package_dir/public/index.html")"
echo "installed $(node -p 'require(process.argv[1]).version' "$package_dir/package.json") — reload the helm, then verify the served page."
