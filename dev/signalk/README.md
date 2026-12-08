# Local development Signal K

A real Signal K server plus a voyage simulator, so the dashboard can be developed
and screenshotted without touching the boat.

Nothing here is custom: it is `signalk-server` (the upstream server) with
[`signalk-voyage-simulator`](https://www.npmjs.com/package/signalk-voyage-simulator)
(publishes a synthetic voyage) and this repo mounted as its webapp.

## First run

```sh
npm run dev:signalk:install   # installs signalk-server + the simulator (once, ~255 MB)
npm run dev:signalk           # serves the dashboard at http://127.0.0.1:3000/paloma-dashboard/
```

Then open <http://127.0.0.1:3000/paloma-dashboard/>.

`dev/signalk/node_modules/` and `dev/signalk/data/` are git-ignored — the first
holds a server install, the second holds this machine's server state.

## What the simulator gives you

Sailing on a real polar with leeway and current, from a start point you choose to
a destination, publishing navigation and environment data at 1 Hz:

- position, SOG, COG, heading
- true and apparent wind (speed + angle), wind shifts over time
- depth below keel
- the destination is set in Signal K's Course API, so NEXT LEG / ETA populate

It is started from `dev/signalk/data/plugin-config-data/signalk-voyage-simulator/settings.json`
(`autoStart`, `startPosition`, `endPosition`, wind and current ranges) and its
voyage state is saved next to it in `voyage-simulator-state.json`.

**Editing the voyage:** stop the server *first*. The plugin writes its in-memory
voyage back over the state file on shutdown, so edits made while it runs are lost.
Set `"phase": "sailing"` and `"position"` equal to `"start"` for a clean start.

The default in this repo sails off Panama near the boat's own waters
(`9.3631, -79.9021` → `9.47, -79.78`).

## What it does not give you

- **Charts.** No chart provider is installed, so the map draws range rings and
  targets over an empty sea and the chart selector reports no source. Install
  `signalk-charts-provider-simple` (or point spectre at real tiles) if a layout
  needs raster behind it.
- **History.** No history provider, so the left half of the time axis has nothing
  to scrub. Add `signalk-to-influxdb2` and an InfluxDB if you need it.
- **Anchor.** `navigation.anchor` 404s here exactly as it does on the boat today,
  which is deliberate: the degraded anchor band is the state you see most often.
  If you need a live one, enable an anchor plugin in this dev server rather than
  mocking the endpoint — the app's degraded path is what needs the exercise.
- **AIS traffic.** No other vessels are published.

## Why not a hand-written mock

A mock server is easy to write and always drifts from the real API — it answers
with whatever shape its author imagined. Using the real server means the app is
tested against the same code path as the boat, including plugin loading, SSE
format, unit handling and the 404s. The simulator is upstream's own "for testing
environments only" plugin, maintained by the Signal K project.
