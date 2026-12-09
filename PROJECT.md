# Paloma Helm rewrite

## Project record · 9 December 2026

Fresh application directory in /workspace/paloma-helm. The reference dashboard is guyht/paloma-dashboard at 6e8f169. Its 117 passing tests describe the baseline. Iteration 1 passed the Chromium acceptance scenarios below. test-server uses only the reference project's upstream server dependency manifest, lock and simulator settings.

| Iteration | Deliverable | Acceptance scenario | Status |
|---|---|---|---|
| 0 | Source archive, scenario inventory and project decisions | Inventory original files and identify the canonical view for each scenario | Complete for the first slice. Originals verified and references 17 and 19 selected |
| 1 | Fresh app and connected helm shell | Start the actual Signal K server and voyage simulator. Discover self over REST, observe moving position over WebSocket, navigate to instruments and back, disconnect and reconnect. Capture helm and phone | Verified in Chromium across four viewports |
| 2 | Chart and instruments | Load a licensed local chart through the chart catalogue, pan, zoom, recenter, toggle rail. Compare depth, SOG and wind with server samples, including stale and missing sources | Verified with a general coastal overview and simulated instruments |
| 3 | Anchor watch | Replay armed, boundary exceeded, acknowledged and GPS lost. Switch screens while the alarm persists. Test command success, refusal and loss of connection against the matching plugin | Planned |
| 4 | AIS traffic | Select a target, inspect range, CPA and TCPA, replay a crossing and a stale target | Planned |
| 5 | Routes and waypoints | Create a draft, move and undo a point, save and reload from Signal K. Compare leg geometry and totals | Planned |
| 6 | Weather, tides and passage planning | Pick a field and time, inspect a point, compare departures and recover from missing forecast coverage | Planned |
| 7 | History, tracks and release | Scrub recorded data, return to live, test offline recovery, package and rehearse on target hardware | Planned |

For each iteration, record the tasks, commit, server and plugin versions, scenario input, viewport, browser and test results here. Capture PNGs after actual clicks and data transitions in Playwright, review alongside the matching supplied design, describe discrepancies and fixes, and send the screenshots in chat. Keep open defects and untested cases visible. Mark complete after recording the evidence.

## Design decisions to review

- Proposed starting stack is TypeScript, Vite, Svelte, an accessible component library such as Bits UI, Lucide, MapLibre GL JS and Playwright. Prefer supported standard components. Reserve marine-specific drawing for chart symbology.
- Approved first layout is a chart with docked instruments at 1024×768, full-chart toggle and a compact phone strip. The first two screenshots show the older dashboard. Later references include alternative rails, sheets and tool positions.
- Track selected workspace and server watch status independently. Use “Outside watch radius” for a geometric breach. Show a dragging alarm only when the provider supports that meaning. Acknowledging an alert and disarming the watch are distinct operations.
- Compute route geometry once for all surfaces. The illustrated two legs of 2.31 and 1.42 nautical miles total 3.73. The drawn northeast track and southwest bearings also disagree on a north-up chart.
- 22:31 to 03:12 the next day is 4 h 41 min. Derive watch age from timestamps. Keep tide height above datum distinct from depth below keel and label forecasts with issue time and valid time.
- Preserve live watch alarms while browsing recorded data. Replay should mark historical readings and keep missing samples visible.
- Request sanitized REST snapshots and timestamped deltas with path, source and units preserved. Collect server/plugin versions separately. Keep private recordings and vessel profiles out of the public package.

### Test environment evidence · 9 December

Signal K 2.38.0 and voyage simulator 0.4.1 installed with npm ci in test-server. The server discovers the simulator through data/node_modules/signalk-voyage-simulator linked to ../../node_modules/signalk-voyage-simulator. Start with npm start in test-server. Chromium visited discovery and the REST position endpoint at port 3000, verified the simulator source, and received two distinct position deltas over the self WebSocket stream. See evidence/simulated-position.png. This verifies the test environment only. Dashboard screenshot comparison starts in iteration 1.

### Iteration 1 · connected helm

Implemented a standalone Svelte 5 client, strict TypeScript telemetry conversion, MapLibre position plot, Lucide controls and responsive instruments. No application code is imported from the legacy checkout. The current test runner launches a fresh upstream server and voyage simulator on port 3001. Its isolated settings and state are managed by test-server/start.mjs.

The production build passed, Svelte reported zero errors and warnings, and all eight Playwright checks passed. Each viewport exercised live speed, full-chart navigation, recentering, instrument restoration, dropped WebSocket and recovery. Unit assertions also ran under each project. Chromium used touch emulation for both tablet orientations and phone.

| Viewport | PNG | Compared with original | Review |
|---|---|---|---|
| Desktop 1440×900 | [Desktop](evidence/iteration-1/desktop.png) | 17 | Docked rail and coastline remain visible together. Eight channels leave spare space below the rail. |
| iPad landscape 1024×768 | [Landscape](evidence/iteration-1/ipad-landscape.png) | 17 | Right rail stays docked. This slice shows individual channels. Grouped wind, depth and power cards follow in iteration 2. |
| iPad portrait 768×1024 | [Portrait](evidence/iteration-1/ipad-portrait.png) | 19 | Two-row strip gives the chart the full viewport width. This adapts the approved phone arrangement. |
| Phone 390×844 | [Phone](evidence/iteration-1/phone.png) | 19 | Four columns fit in each row with units visible. Full chart opens and restores the strip. Feature navigation follows as each destination ships. |

The plot uses bundled Natural Earth land outlines. Chart-provider tiles, soundings, anchor and traffic overlays, and instrument histories are subsequent work. Production bundling reports a large map asset warning. Physical device and Safari rendering remain unverified.


### Iteration 2 · chart sources and grouped instruments

Signal K 2.38.0 serves the checked-in Colón MBTiles fixture through @signalk/charts-plugin 3.9.0. Playwright checks that raster tiles are requested successfully, switches to the bundled coastline and back, pans away from the vessel, operates both zoom controls, recenters and restores the instrument rail. A separate case returns HTTP 503 for the catalogue and verifies the coastline and position controls still work.

The voyage simulator (0.4.1) provides moving readings. The bench fixture adds deterministic depth and voltage. The browser suite compares displayed depth, wind and SOG with captured Signal K frames, leaves charge current missing, withholds updates until the desktop readings expire and disconnects/reconnects the stream on each viewport. Verification uses dedicated process ports and build output.

| Chromium viewport | Capture | Comparison |
|---|---|---|
| Desktop 1440×900 | [Desktop](evidence/iteration-2/desktop.png) | Chart alongside grouped instrument rail, following reference 17. |
| iPad landscape 1024×768 | [Landscape](evidence/iteration-2/ipad-landscape.png) | Narrower rail wraps navigation readings and scrolls vertically. |
| iPad portrait 768×1024 | [Portrait](evidence/iteration-2/ipad-portrait.png) | Full-width chart above the compact strip adapted from reference 19. |
| Phone 390×844 | [Phone](evidence/iteration-2/phone.png) | Eight readings in two rows with units and source status visible. |

The regional overview uses generalized coastline. Depth in the rail comes from the bench sounder. Cartographic soundings, commercial chart compatibility and physical Safari checks remain open.

Verification on 9 December 2026 passed all 12 Playwright cases. Svelte reported zero errors and warnings. A separate browser session on the existing preview port 5174 verified the regional chart and sounder reading after the simulator restart.
