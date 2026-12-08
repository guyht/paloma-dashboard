# Deploying Paloma Dashboard

One deployer, one install at a time, and the boat's profile is never touched.
This exists because on 2026-12-08 an install of a tarball that carried the repo's
nulled `public/boat.json` replaced Paloma's real bindings (`ngt.12`, `ngt.1`) and
the helm served `Dashboard startup failed. Cannot read properties of undefined
(reading 'toFixed')` at both 1024×768 and 390×844. In the same window four
separate cards overlaid `~/.signalk/node_modules/paloma-dashboard/public/`, so
the served tree was a hybrid of a new `app.js` and an old `build/`.

## The rule

**One deployer.** Only the coordinating agent runs an install. Workers build,
test and hand over a branch plus a tarball; they never write to
`~/.signalk/node_modules`.

**Serialised.** Announce the install on the boat-dev board before it starts and
finish it before another begins. `scripts/install-package.sh` takes a lock beside
the package directory and exits 3 instead of interleaving with a concurrent
install.

**Boat config is vessel property.** `public/boat.json` is never shipped in the
package (`package.json` `files` excludes it) and an install never overwrites it.
The installer hashes the file before and after and exits 2 if it would change.
`--replace-boat-json` is the only way to move it deliberately, and it keeps a
timestamped backup first. A first install seeds the file from the packaged
`public/boat.default.json` at mode 600.

**Verify from the running page**, not from hashes on disk. A correct digest in
`public/build/` proves a file was copied; it does not prove the served
`index.html` loads it. Fetch the served `index.html` and `RELEASE.json`, then run
`npm run verify:live -- --url=<origin>/paloma-dashboard/ --expect-version=<x.y.z>`
and confirm a rendered screenshot at 1024×768 and 390×844. The page must not
contain `startup failed`.

## Install

```sh
# from the release checkout, at the commit RELEASE.json names
npm ci && npm run build && npm pack

scripts/install-package.sh \
  --package ~/.signalk/node_modules/paloma-dashboard \
  ~/…/paloma-dashboard-<version>.tgz
```

The receipt lines are the evidence to record:

```
boat.json before   <sha256>
boat.json after    <sha256> (unchanged)
index.html         <sha256>
installed <version>
```

The install makes the package directory exactly the archive (rsync `--delete`),
excluding `public/boat.json` and `RELEASE.json`, so a stale `build/` cannot
survive an upgrade. Then write `RELEASE.json` naming the commit, tag and version
actually installed, reload the helm, and run `npm run verify:live`.

## Rollback

The installer replaces the package directory in place, so keep the previous
package tree and its `RELEASE.json` before installing:

```sh
cp -a ~/.signalk/node_modules/paloma-dashboard ~/.signalk/backups/paloma-dashboard-<stamp>
```

Rolling back is moving that directory back. Vessel rollback material already
kept for the 2026-12-08 incident: `backups/paloma-dashboard-layersback-20261208T124918Z/`
and `boat.json.vessel` in `backups/anchor-watch-paloma-layersback-20261208T124308Z/`.

## Checks that run in CI

`npm run test:pack` builds a real archive and asserts:

- `npm pack` output carries no `public/boat.json` and does carry `public/boat.default.json`;
- installing it over a scratch package directory with a vessel profile leaves
  that file byte-identical and mode-identical;
- an archive that does carry `boat.json` is refused with exit 2 and the vessel
  profile is unchanged;
- a first install seeds `boat.json` from the default at mode 600.
