# Paloma Helm agent guide

This file applies to the entire repository. Paloma Helm is a mobile-first chartplotter for a recreational sailboat. It runs in a browser and as an iOS home-screen app. The production installation serves a real vessel. Use the bundled simulator for development and automated tests.

## Start here

1. Run `git status --short --branch`, `git log -5 --oneline` and `git branch -vv`. Preserve local edits. This checkout may be a linked worktree.
2. Read [README.md](README.md) for the current user flows, data conventions and integration settings. The [mobile design](docs/superpowers/specs/2026-12-21-paloma-mobile-design.md) and [implementation plan](docs/superpowers/plans/2026-12-21-paloma-mobile.md) are historical. Navigation, weather observations and the vessel connection have changed since those documents were written.
3. The redesign handoff is on `codex/paloma-mobile` in `guyht/paloma-dashboard`. Check the remote before assuming those changes are on `main`. Start new work from the requested revision. Use the `codex/` prefix for new branches unless Guy specifies another branch.
4. Check whether a request concerns local code, GitHub, or the installed dashboard. **A push to GitHub does not authorize a deployment.** Never infer a new deployment approval from a previous release.

## Boundaries on the vessel

- **Only deploy with Guy's explicit go-ahead for that change.** Confirm the intended revision and data-source mode if ambiguous. If approval is missing, finish local work and report what is ready.
- Paloma-server hosts Helm, the offline shell, chart files and weather. Paloma is a separate OpenPlotter machine providing temporary read-only vessel data. Do not install Helm on OpenPlotter.
- Never send test writes to either boat server. This includes alarms, acknowledgements, controls, route or waypoint changes and course activation. Use only read-only checks and subscriptions against live data. Never run the simulator test suite against a vessel URL.
- Keep credentials, tokens, session cookies, real telemetry, private charts, captures and browser traces out of the repository and logs. Use the owner's private access instructions. Never print, copy or commit the viewer password. Do not put secrets in `VITE_*` variables, which ship in client code.
- No GPS fix, missing sensors, stale readings or a disconnected source are possible. Keep these states visible. Never present a missing reading as zero, a stale fix as live, or lack of observations as a safety guarantee.

## Development on a clean checkout

Use Node 24 as pinned in `.node-version`. The app and simulator each have their own npm lockfile. Run commands from the repository root unless indicated.

```sh
node --version
npm ci
npm ci --prefix test-server
npx playwright install chromium webkit
```

For ordinary local work, leave `VITE_PALOMA_OPENPLOTTER`, `SIGNALK_ORIGIN` and `WEATHER_ORIGIN` unset. Start the simulator and app in separate terminals.

```sh
# Terminal 1
npm --prefix test-server start

# Terminal 2
npm run dev
```

Open the loopback URL printed by Vite, usually `http://127.0.0.1:5173/`. The simulator defaults to HTTP port 3001. `vite.config.mjs` proxies Signal K, anchor sessions and weather. Local weather is rewritten to the simulator sensor plugin. `test-server/start.mjs` creates a temporary copy of `test-server/scenario/` for each run. Edit the synthetic fixtures in `test-server/sensors/` or the scenario when a test needs new data.

## Code map

| Area | Start with | Responsibility |
| --- | --- | --- |
| App and navigation | `src/main.ts`, `App.svelte`, `helm-pages.ts`, `HelmPages.svelte` | Mounting, workspace transitions, chart return, relative service worker registration |
| Shared layout | `helm.css`, `deck.css`, `responsive.css`, `WorkspaceMenu.svelte` | Layout rules, safe areas, chart controls, menus and breakpoints |
| Chart | `SeaMap.svelte`, `chart-session.svelte.ts`, `ChartSources.svelte`, `charts.ts`, `chart-cache.ts` | MapLibre lifecycle, camera, tools, source selection, caching and prefetch |
| Vector charts | `open-waters.ts`, `chartforge.ts`, `chart-details.ts`, `chart-depth.ts`, `ChartReadout.svelte` | Layer order, PMTiles, feature selection, depth provenance and readout |
| Vessel | `signal-k.ts`, `telemetry.ts`, `server-history.ts`, `anchor.ts`, `course.ts` | Source selection, subscriptions, motion estimates, freshness, history and external watch |
| Sailing instruments | `ChartDock.svelte`, `InstrumentRail.svelte`, `BoatDashboard.svelte`, `house-sensors.ts` | Compact readings and full Boat pages |
| Routes | `routes.svelte.ts`, `RoutePins.svelte`, `PlanPanel.svelte`, `PassagePanel.svelte`, `WaypointPanel.svelte` | Local drafts, endpoints, editing, passage review and resources |
| Traffic | `traffic.ts`, `traffic-incidents.ts`, `traffic-chart-*.ts`, `TrafficPanel.svelte` | Motion assessment, incident state, chart visibility and contact review |
| Forecasts | `WeatherPanel.svelte`, `weather.ts`, `forecast-warm.ts`, `forecast-cache.ts`, `forecast-pack.ts`, `forecast-schedule.ts` | Boat manifest, model runs, warmup, persistence, replay and ETA |
| Weather rendering | `TimeAxis.svelte`, `timelineScrub.ts`, `wind-interpolation.ts`, `weather-flow.ts`, `weather-vector.ts`, `boat-current.ts` | Playhead, compatible frame interpolation, particle motion and current conversion |
| Observations | `LayerMenu.svelte`, `WeatherReports.svelte`, `RadarAxis.svelte`, `glm.ts`, `glm.worker.ts`, `glm-feed.svelte.ts`, `FlashLayer.svelte` | Radar, stations and individual satellite flashes with their own observation clock |

Paths in the table are relative to `src/`. Use Svelte 5 runes, strict TypeScript and the existing component and styling conventions. Keep calculations and validation in small testable modules. Clean up map listeners, workers, timers, fetches and animation frames when their owner goes away. Avoid broad formatting changes in unrelated code.

## Behaviours to preserve

### Navigation and instruments

- Design for one-handed phone use first, then check tablet and desktop. The combined area of overlaid menus must stay within 20% of the phone screen. The chart and weather long-press or right-click menu is the exception. Put detailed workflows on full pages with a one-tap return to the exact chart view.
- Bottom order is **Chart, Weather, AIS, Boat, More**. AIS is internally called `Traffic`. Boat contains **Underway** and **House**. More holds Routes, Tides, Waypoints, History, Chart notes and the display toggle. The former Vessel menu and separate Energy and Systems pages were removed.
- Preserve map position, zoom, rotation, following state and active layers when returning. Avoid remounting MapLibre on a layer change or scrub. Check short landscape screens, night mode and standalone iOS status-bar clearance. Keep the bottom dock aligned with the safe area.
- Keep vessel speed, course, depth reference, wind reference, source age and units intelligible at a glance. Preserve the distinction between measured and estimated motion. The anchor watch is external and read-only.
- Stationary marina behaviour matters. Sailing presets suppress nuisance warnings from stationary and opening neighbours while retaining alerts for closing contacts. The Anchor preset retains its range guard. Review `traffic.ts` and the thresholds in README before changing assessment, hysteresis or stale-contact handling. Alert suppression must not hide chart contacts.

### Chart and route handling

- The requested stack is Open Waters base, local Chartforge PMTiles detail, then OpenSeaMap seamarks. Keep insertion slots stable when sources finish in a different order. Avoid drawing the seamarks twice. Preserve independent selection, attribution and the fallback coastline.
- A short tap inspects nearby chart features and depth. Keep touch and mouse search limits, source labels and the distinction between charted depth and measured clearance. A long press opens actions. Panning, zooming and dragging route handles must not accidentally trigger a tap.
- Show saved routes by their start and end markers until selected. Selecting an endpoint reveals the line and legs. Closing a preview restores the previous camera. Saving and activating a route are separate operations. Preserve draft recovery and isolation between data sources.
- Prefetch eligible local chart tiles within the existing cache budget. Respect source policy, response headers, quotas and offline conditions. Keep private archives beside the installed app, outside the build. Chartforge needs a same-directory `chartforge.json` and HTTP byte-range support.

### Weather and lightning

- Start boat forecast warming at launch. Prioritize current conditions and wind, then the other fields. Preserve data-saving behaviour, foreground and reconnect checks, run identity, correction handling and bounded cache eviction. The boat runs the forecast publisher separately. The client estimates the next publication from the run, independent of the selected forecast hour.
- Scrubbing should retain the particle field and interpolate compatible vectors. Do not blend across different runs or silently relabel a held frame. Keep the actual valid time visible through loading and gaps. Distinguish wind and wave bearings **from** a direction from current set and movement **toward** a direction.
- Only the legacy boat publisher needs the reversed km/h current correction in `boat-current.ts`. Preserve `currentEncoding: "toward-kn"` so cached and archived fields are converted once. Test changed producers and replay together.
- Weather → Lightning uses quality-filtered NOAA GOES-19 GLM flash locations, including in-cloud flashes. The browser fetches 20-second files while the layer is visible. The worker decodes HDF5 and the feed caches the selected windows in memory. Keep the NIST notice in `public/h5wasm-LICENSE.txt` intact and the Vite worker format compatible.
- Plot individual bolts for the preceding three minutes. History covers two hours in one-minute steps. Keep Live, manual scrub, playback and the parked forecast cursor separate. Never fill missing history with live points or density tiles. Distinguish a complete empty window, partial coverage and no data. The optional onboard strike feed in `LightningOverlay.svelte` and `lightning.ts` is separate.

## Testing and packaging

Run the checks appropriate to the change. The Node tests are separate from `npm test` and `npm run verify`. Check port ownership before starting browser tests. On the handoff Mac an SSH tunnel already occupied the default test port 3003. Leave existing tunnels alone. Use a free review slot to keep the tests on the simulator.

```sh
npm run check
node --test tests/*.node.mjs

# In a dedicated test shell, slot 7 uses simulator 3021 and preview 5193.
export HELM_REVIEW_RUN=1 HELM_REVIEW_SLOT=7
npm test -- --project=phone tests/chart-tap.spec.ts tests/atlas-lightning.spec.ts
HELM_TEST_BROWSER=webkit npm test -- --project=phone-webkit tests/ios-standalone.spec.ts

# Full default Chromium suite and isolated package smoke test
npm test
npm run verify:package
```

- Playwright builds `dist-test/` and starts its own simulator and preview. Default ports are 3003 and 5176. With `HELM_REVIEW_RUN=1`, slots 0–7 use 3014 and 5186 plus the slot number. The config also defines desktop and both iPad orientations. Avoid concurrent runs sharing the build output or ports. `npm run test:review -- timeline.spec.ts` creates an isolated review report.
- Use deterministic simulator or intercepted data for regressions. Check failure cases such as stale fixes, delayed frames, missing chart tiles and an offline reload. For changes to navigation or layout, inspect 390×844 and 1024×768 plus a short phone viewport. Verify interaction and readability as well as screenshots.
- `npm run verify:package` rebuilds the archive and uses an isolated local Signal K on 3012. Run it with the OpenPlotter flag unset. It checks installation, the service worker, offline startup and reconnection. **It overwrites the release tarball.** Build the approved deployment mode last.
- `npm run package` invokes `scripts/package-webapp.mjs`. The development package is `paloma-helm`. The generated Signal K package must remain `paloma-dashboard` at `/paloma-dashboard/`. Keep Vite's relative base and the asset list in `scripts/offline-shell.mjs` and `scripts/shell-worker.js` working under that subpath.
- Before committing, inspect staged files and run `git diff --cached --check`. Preserve upstream license notices verbatim. Keep build products, simulator state, local samples and reports out of Git. Report which suites ran, what remains unverified and the exact pushed branch and commit.

## Deployment checklist for an explicitly approved release

1. Use the revision Guy approved. Build locally with Node 24. The current temporary installation uses `VITE_PALOMA_OPENPLOTTER=1 npm run package`. The default build uses the hosting server's Signal K and can enable writes. Never silently switch modes. A viewer in temporary mode needs access to both hosts. Keep the read-only request allowlist and fail visibly if OpenPlotter goes offline.
2. Inspect `release/paloma-dashboard-1.0.0.tgz` and record its checksum. Verify in a staging directory that it contains the intended `package/package.json` and `package/public/` with no private charts, bindings or runtime weather. The filename is reused between builds.
3. Use only the approved home-LAN SSH address and identity from Guy's private runbook. If it does not answer, stop and ask. Never guess a different host or use the tailnet as an SSH fallback. Confirm the host is `paloma-server` before any changes.
4. Back up the entire installed package `/srv/signalk/node_modules/paloma-dashboard` with symlinks preserved to a new `/srv/backups/paloma-dashboard-<timestamp>`. Verify the backup. Upload to a unique temporary staging directory, verify the checksum, extract there and review a dry run.
5. Sync only the staged `package/public/` contents into the installed `public/`. Protect `/weather`, `/boat.json`, `/chartforge.json` and `/*.pmtiles` in the public sync. Inspect other runtime entries before deleting obsolete assets. Preserve the package-root `weather` link, `public/weather`, the boat binding, chart catalogue and archive links. Compare the package's own `package.json` and update it only as needed. Keep deployed files owned by `signalk:signalk`.
6. Never delete or mirror-delete the package root. Do not modify `/srv/weather`, `/srv/helm/bindings`, `/srv/signalk/package.json`, nginx or Tailscale configuration. Do not install npm dependencies on the boat, open ports or restart Signal K, paloma-web or tailscaled. Signal K serves the static files directly.
7. Verify the title, weather manifest and SHA-256 of served HTML, JS, CSS and workers against the archive at the server's loopback HTTP port 3000. Recheck all runtime links. Through the authenticated Tailscale Helm URL, verify the chart canvas, intended vessel source, weather and the service worker ending in `/paloma-dashboard/helm-sw.js`. Check the changed feature in both screen sizes and save evidence outside Git. If a test browser still has legacy `sw.js`, unregister it and clear that origin's Cache Storage in the test profile. Preserve tracks and drafts.
8. Keep the verified backup and report its path. If rollback is needed, follow Guy's rollback procedure. Retain the failed package separately, restore the complete backup with symlinks and ownership intact, refresh the test browser's worker and caches, then repeat the checks. Never substitute a rebuild for the recorded backup.
