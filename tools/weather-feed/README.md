# Paloma weather feed

Builds the weather manifest that `src/weather-data.ts` parses
(`parseManifest` / `parseFrame`). One job, eleven layers:

| layer | unit | source |
|---|---|---|
| `wind` | kn, flow vector (u/v) | Open-Meteo forecast, ECMWF IFS 0.25° → NOAA GFS 0.25° fallback |
| `gust` | kn | same |
| `pressure` | hPa (MSL) | same |
| `precip` | mm/h | same |
| `wave` | m significant height | Open-Meteo Marine |
| `wavePeriod` | s | same |
| `waveDirection` | ° from | same |
| `swell` | m significant height | same |
| `swellPeriod` | s | same |
| `swellDirection` | ° from | same |
| `current` | kn, flow vector | Open-Meteo Marine, or a local harmonic station file |

All sources are free and keyless. No paid API is used.

## Contract: where the manifest is served

The app fetches one path — `<mount>/weather/manifest.json` — and resolves every
frame URL in it relative to that file (`src/weather-data.ts`: `parseManifest`
takes the manifest URL as `base`). So:

* `manifest.json` and the `<layer>/` directories it points at live together in
  the package-root `weather/` directory;
* `public/weather` is a relative symlink to `../weather`, re-created by
  `deploy/run.sh` on every run, which is what makes that directory reachable as
  `/paloma-dashboard/weather/…`.

Writing the manifest anywhere else (the old `weather/openmeteo/`) put it at a
path the app never requests: `/weather/manifest.json` 404ed while
`/weather/openmeteo/manifest.json` was 200.

## Run

```sh
node feed.mjs --bbox -85,4,-70,17 --step 0.5 --days 5 --out ~/.signalk/node_modules/paloma-dashboard/weather
node validate.mjs ~/.signalk/node_modules/paloma-dashboard/weather --contract src/weather-data.ts --min-layers 4 --min-frames 8
```

`--bbox w,s,e,n` is required and is validated with the same rules as the parser.
Grid rows run north→south, columns west→east, matching `sample()`.

Other flags: `--frame-hours 3`, `--max-frames 32`, `--batch 50`, `--rate 480`,
`--timeout 60000`, `--preview`, `--force`, `--current marine|harmonics`,
`--harmonics <file.json>`.

### Rate limits (why the boat runs 0.5°)

Open-Meteo counts **one call per location**, not per HTTP request, against the
free tier's ~600 calls/minute and 10,000 calls/day. A 0.25° grid over the
operational bbox is 3,233 points and two sources, i.e. ~6,500 calls per run —
that both trips the per-minute limit (429) and busts the daily quota. The
deployed job therefore samples 0.5° (31×27 = 837 points ≈ 1,700 calls per run,
four runs a day ≈ 6,700 calls) and paces batches to `--rate` calls/minute.
The parser contract itself is resolution-agnostic; 0.25° works for short tests.

### Offline / preview

`--preview` writes synthetic fields with the same geometry and no network calls;
it is what the tests and any UI work use. It refuses to overwrite a manifest that
is not itself a preview unless `--force` is given.

### Tidal current from a local station

`--current harmonics --harmonics station.json` replaces the marine current layer
with a harmonic prediction. The file is one station, so the field is uniform over
the bbox along the station's flood/ebb axis — that is as much as a single station
can honestly claim:

```json
{"station":"Balboa","flood":{"direction":20},"ebb":{"direction":200},
 "constituents":[{"speed":28.984104,"amplitude":1.2,"phase":0},
                 {"speed":15.041069,"amplitude":0.4,"phase":90}]}
```

No station file ships with the boat yet, so the deployed job uses the marine
current. Adding one is a data step, not a code change.

## Layout of the output directory

```
manifest.json                 replaced by rename, only when the run is complete
meta.json                     run time, models used, per-layer frame counts, notes
<layer>/<layer>-<valid>.json  one file per layer and valid time
```

* Frames are keyed by valid time, so re-runs overwrite the same files instead of
  growing the tree.
* Nothing in the output directory is ever deleted. Sibling directories that other
  jobs own (`model-v2/`, `ecmwf/`, `noaa/`, `observations/`, an existing
  `manifest.json`) are left alone when a run fails.
* The manifest is written last and atomically, so a reader never sees a manifest
  pointing at frames that do not exist yet.

## Failure behaviour

* A source that errors, rate-limits or returns too few usable frames drops only
  its own layers, and the run continues with what is left.
* If fewer than 4 layers with at least 8 frames survive, the job exits 1 and
  writes nothing at all — the previous manifest stays untouched.

## Tests

```sh
node --test tools/weather-feed/test.mjs
```

Ten offline cases against a local fixture server: preview, the full live path,
one source failing, too few frames, every source failing, sibling preservation,
idempotent re-runs, bad bbox, preview-over-live refusal, harmonic current.

## Deployment (Paloma Pi)

* Job directory: `~/.local/share/paloma-weather/openmeteo-feed/`
* Output: `~/.signalk/node_modules/paloma-dashboard/weather/` — the package-root
  `weather/` directory, reached over HTTP through the `public/weather -> ../weather`
  symlink that `run.sh` re-creates on every run.
* Served at `https://paloma.manee-beaufort.ts.net:3000/paloma-dashboard/weather/manifest.json`
  (frame URLs in the manifest are relative to that directory). The old
  `weather/openmeteo/manifest.json` is retired; nothing reads it.
* Units: `paloma-weather-openmeteo.service` + `.timer` (user units), every 6 h.

Rollback: `systemctl --user disable --now paloma-weather-openmeteo.timer`. The
`model-v2/` and `observations/` data in the same directory belong to other jobs
and are not touched by this one.

Deploy script: `deploy.sh` (rsync + unit install + one verified run).
