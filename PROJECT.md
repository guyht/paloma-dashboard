# Paloma Helm rewrite

## Project record · 9 December 2026

Fresh application directory in /workspace/paloma-helm. The reference dashboard is guyht/paloma-dashboard at 6e8f169. Its 117 passing tests describe the baseline. Iteration 1 passed the Chromium acceptance scenarios below. test-server uses only the reference project's upstream server dependency manifest, lock and simulator settings.

| Iteration | Deliverable | Acceptance scenario | Status |
|---|---|---|---|
| 0 | Source archive, scenario inventory and project decisions | Inventory original files and identify the canonical view for each scenario | Complete for the first slice. Originals verified and references 17 and 19 selected |
| 1 | Fresh app and connected helm shell | Start the actual Signal K server and voyage simulator. Discover self over REST, observe moving position over WebSocket, navigate to instruments and back, disconnect and reconnect. Capture helm and phone | Verified in Chromium across four viewports |
| 2 | Chart and instruments | Load a licensed local chart through the chart catalogue, pan, zoom, recenter, toggle rail. Compare depth, SOG and wind with server samples, including stale and missing sources | Verified with a general coastal overview and simulated instruments |
| 3 | Anchor watch | Replay armed, boundary exceeded, acknowledged and GPS lost. Switch screens while the alarm persists. Test command success, refusal and loss of connection against the matching plugin | Provider commands, local acknowledgment and GPS loss exercised in Chromium |
| 4 | AIS traffic | Select a target, inspect range, CPA and TCPA, replay a crossing and a stale target | Crossing target, range, CPA, TCPA and stale reports exercised in Chromium |
| 5 | Routes and waypoints | Create a draft, move and undo a point, save and reload from Signal K. Compare leg geometry and totals | Route editing, resource persistence and course activation exercised in Chromium |
| 6 | Weather, tides and passage planning | Pick a field and time, inspect a point, compare departures and recover from missing forecast coverage | Field sampling, playback, tide datum checks and departure comparisons exercised. Additional overlays and timeline integration remain |
| 7 | History, tracks and release | Scrub recorded data, return to live, test offline recovery, package and rehearse on target hardware | Local replay, GPX export and package installation exercised. Physical device commissioning remains |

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

### Iterations 3–5 · anchor watch, AIS and route editing

The test server runs Hoeken anchor alarm 2.13.3 and Signal K Resources Provider 1.6.0. Acknowledgment is local to the open helm. Arming, radius changes and disarming use the provider's commands and re-read its state. The voyage simulator moves through the watch boundary. The test confirms that the provider can refuse a command and that switching workspaces preserves the watch band. The simulator's separate crossing vessel supplies AIS position and motion for CPA/TCPA and target inspection. The route editor writes route and waypoint features to the v2 resource API. Test data for routes is confined to the temporary server.

Chromium passed all 24 checks through iteration 4 and all four route-edit/reload checks through iteration 5. Browser coverage includes desktop, iPad landscape, iPad portrait and phone. The tests leave previous review images intact unless HELM_EVIDENCE is explicitly set. Initial trials established that the anchor provider rejects a radius change if the moving vessel is already outside the proposed circle. The acceptance test now sets a circle large enough to observe a subsequent crossing.

| Feature | Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|---|
| Anchor watch | [Desktop](evidence/iteration-3/anchor-desktop.png) | [Landscape](evidence/iteration-3/anchor-ipad-landscape.png) | [Portrait](evidence/iteration-3/anchor-ipad-portrait.png) | [Phone](evidence/iteration-3/anchor-phone.png) |
| AIS inspection | [Desktop](evidence/iteration-4/traffic-desktop.png) | [Landscape](evidence/iteration-4/traffic-ipad-landscape.png) | [Portrait](evidence/iteration-4/traffic-ipad-portrait.png) | [Phone](evidence/iteration-4/traffic-phone.png) |
| Planning | [Desktop](evidence/iteration-5/plan-desktop.png) | [Landscape](evidence/iteration-5/plan-ipad-landscape.png) | [Portrait](evidence/iteration-5/plan-ipad-portrait.png) | [Phone](evidence/iteration-5/plan-phone.png) |

Anchor and traffic screenshots show server-reported values. The docked watch circle, editing panel and mobile strip were compared with references 17, 19 and 20. Later verification also checks the anchor map symbol and route rendering after a map reload. Real vessel commissioning and mobile Safari remain outstanding.

### Iterations 6–7 · forecast, passage, local replay and installation

The test forecast supplies 17 three-hour frames over the Colón region. Weather tests exercise field selection, directional vectors, map sampling, playback, return to now and a feed outage after visiting a forecast frame. Passage planning uses each saved leg's geometry and ETA to select an available wind forecast. The tide test supplies station predictions through a controlled HTTP fixture and checks that incompatible prediction datums are rejected. Live OpenWaters station predictions still require external verification.

The local recording retains seven days of fresh ten-second samples in IndexedDB. Playback shows the historical cursor, recorded readings and GPX export. The helm supports a six-minute ground-course predictor, distance/bearing measurement and night display. Energy and vessel panels use the connected server's reported sensor paths.

| Workflow | Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|---|
| Forecast | [Desktop](evidence/iteration-6/weather-desktop.png) | [Landscape](evidence/iteration-6/weather-ipad-landscape.png) | [Portrait](evidence/iteration-6/weather-ipad-portrait.png) | [Phone](evidence/iteration-6/weather-phone.png) |
| Local playback | [Desktop](evidence/iteration-7/history-desktop.png) | [Landscape](evidence/iteration-7/history-ipad-landscape.png) | [Portrait](evidence/iteration-7/history-ipad-portrait.png) | [Phone](evidence/iteration-7/history-phone.png) |

A 60-case Chromium verification passed on the four layouts. The release rehearsal built the npm archive, unpacked it into an isolated Signal K install and verified both the loaded chart and live speed through /paloma-dashboard/. Screenshot review identified that a reloaded route could sit outside the chart. Selecting a saved route now frames its geometry. The route test checks rendered waypoint count before capturing the screenshot. All 16 follow-up checks for weather recovery, route framing and passage sampling passed across the four viewports.

### Outstanding coverage

Timestamped satellite imagery is covered in iteration 14. Lightning observations and strike replay are covered in iteration 13. Local replay of visited model frames is covered in iteration 10. The Signal K History API integration still needs a check against an onboard history database. Local chart annotations are covered in iteration 12. Upwind laylines are covered in iteration 11. Saved waypoint details are covered in iteration 9. Test coverage on physical iPads and phones, Safari, onboard hardware and non-simulated sensor and weather feeds remains outstanding.

### Iteration 8 · shared weather and history timeline

Weather and History share the same time control across the last 24 hours and the next 48 hours. The live vessel retains its own marker during playback. Scrubbing into the past requests a ten-second Signal K history series around the selected time. The client matches the recorded position and instruments from the same row, leaves gaps visible and falls back to local recordings when needed. The history API checks use a controlled HTTP response. The simulator also exercises the missing-provider path.

Forecast playback selects a valid frame for the cursor time. Wind arrows, 4 hPa pressure contours, route lines, waypoints and AIS can be switched independently. The field legend uses the renderer's colour ramp and units. Plan and Sail start with Wind, Anchor starts with Swell when available, and each workspace retains its selection during the session.

| Chromium viewport | Forecast and pressure | Recorded instruments |
|---|---|---|
| Desktop | [Forecast](evidence/iteration-8/timeline-desktop.png) | [Recording](evidence/iteration-8/recorded-desktop.png) |
| iPad landscape | [Forecast](evidence/iteration-8/timeline-ipad-landscape.png) | [Recording](evidence/iteration-8/recorded-ipad-landscape.png) |
| iPad portrait | [Forecast](evidence/iteration-8/timeline-ipad-portrait.png) | [Recording](evidence/iteration-8/recorded-ipad-portrait.png) |
| Phone | [Forecast](evidence/iteration-8/timeline-phone.png) | [Recording](evidence/iteration-8/recorded-phone.png) |

The 72-case Chromium run passed, followed by 32 targeted checks after adding the history provider and pressure overlays. The packaged webapp rendered its chart and live speed from an isolated Signal K installation. A separate session on the live preview exercised pressure contours, AIS visibility and consecutive playback steps. The WebKit download returned HTTP 403. Safari and physical device checks remain open.


### Iteration 9 · saved waypoints

Pages → Waypoints reads the Signal K waypoint catalogue. A mark can be placed or moved on the chart, edited by coordinate, saved with notes, exported as GPX, appended to a draft route or set as the course destination. Editing retains provider feature properties and elevation. Deleting a mark requires confirmation and checks its current use as the vessel's destination.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Waypoint](evidence/iteration-9/waypoint-desktop.png) | [Waypoint](evidence/iteration-9/waypoint-ipad-landscape.png) | [Waypoint](evidence/iteration-9/waypoint-ipad-portrait.png) | [Waypoint](evidence/iteration-9/waypoint-phone.png) |

The browser checks use an isolated Signal K resource and course service. They verify saved changes after a reload, provider metadata, GPX escaping, chart placement and movement, route insertion and protection of the active destination.

The 80-case regression run passed. After adding chart placement and movement, eight waypoint checks passed against the final package build across the four Chromium layouts. The Signal K installation rehearsal loaded coastline and live speed. The preview on port 5174 opened the catalogue and cancelled a draft without writing a mark.


### Iteration 10 · archived forecasts on the history timeline

A visited, validated forecast frame retains its field, source, issue time, validity window and grid geometry alongside its values in the existing 32-frame browser cache. History can replay the newest retained run issued by the selected time that covers that hour. Frame windows meet halfway between successive model times, with at most 90 minutes on either side of a frame and a 30-minute allowance at a single-frame edge. Cached frames from earlier dashboard versions acquire archive metadata when revisited online.

The chart legend shows the field's units and valid time. The panel identifies the archived run separately from recorded instruments and samples the grid at the recorded vessel fix when available. Browsing an uncached hour clears the layer. Playback uses the local archive without fetching model data.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Archive](evidence/iteration-10/archive-desktop.png) | [Archive](evidence/iteration-10/archive-ipad-landscape.png) | [Archive](evidence/iteration-10/archive-ipad-portrait.png) | [Archive](evidence/iteration-10/archive-phone.png) |

The regression fixture reuses a provider URL for two model runs, blocks the feed and checks the earlier run's 16-knot value at a recorded fix. It also checks that selecting an uncovered hour clears the chart legend without requesting weather data.

### Iteration 11 · upwind laylines

Chart sources on the Sail chart has an opt-in layline overlay. Two great-circle segments extend back from the active waypoint by the current boat-to-waypoint distance. They use Signal K true-wind direction and an adjustable fixed angle between 1° and 89°. Port uses a dashed line and starboard uses dots. This implementation assumes a wind-relative course without a current or leeway correction. It clears the geometry if the destination, fresh wind direction or vessel fix becomes unavailable.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Laylines](evidence/iteration-11/laylines-desktop.png) | [Laylines](evidence/iteration-11/laylines-ipad-landscape.png) | [Laylines](evidence/iteration-11/laylines-ipad-portrait.png) | [Laylines](evidence/iteration-11/laylines-phone.png) |

The archive regression run passed all 88 cases across four Chromium viewports. The combined build passed 16 focused archive, navigation and layline checks. Follow-up runs passed all 12 layline checks, including wind loss and recovery, plus four archive checks with overlapping forecast validity. The install rehearsal loaded coastline and live speed through Signal K. A separate check on the running preview verified two rendered laylines and the empty-archive state.

### Iteration 12 · local chart annotations

The Chart notes page supports placement, editing, moving and confirmed deletion. A label on the chart opens the saved note and a dot identifies its exact position. Notes are local to the browser and origin and are available independently of the Signal K resource service. An IndexedDB transaction compares the stored revision before committing changes. A conflicting edit retains the user's draft and preserves the saved revision.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Notes](evidence/iteration-12/notes-desktop.png) | [Notes](evidence/iteration-12/notes-ipad-landscape.png) | [Notes](evidence/iteration-12/notes-ipad-portrait.png) | [Notes](evidence/iteration-12/notes-phone.png) |

Notes, routes and waypoints generate UUIDv4 identifiers with Web Crypto random bytes. This supports a helm served over plain HTTP on a boat's LAN. A mobile Chromium smoke check used an insecure origin, verified the browser omitted the secure-context UUID method and saved a note. The Signal K package installation check also loaded the chart and vessel speed.

All 20 focused Chromium tests passed across desktop, iPad landscape, iPad portrait and phone. They covered note editing and concurrent writes, route editing, waypoint persistence and GPX export. Static checks returned zero errors and warnings.

### Iteration 13 · lightning observations

Weather can display a 15-minute lightning frame alongside the selected forecast. Gold markers show reported strikes. The panel gives the observation window and distinguishes an empty report, an expired frame and an unavailable feed. At Now, the manifest refreshes every minute. The chart clears an expired frame even when the next request fails. Moving to forecast time hides observations. Replay shows strikes in timestamp order through the 15-minute window, advancing one observation minute every 600 ms.

The weather manifest accepts an optional lightning layer with bounds and dated frame URLs. Each frame contains a points array of longitude, latitude and UTC strike time. Point counts, coordinates, coverage and observation times are validated before rendering. A standalone lightning feed can load without forecast grids. The bench feed provides two simulated strikes near Colón.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Lightning](evidence/iteration-13/lightning-desktop.png) | [Lightning](evidence/iteration-13/lightning-ipad-landscape.png) | [Lightning](evidence/iteration-13/lightning-ipad-portrait.png) | [Lightning](evidence/iteration-13/lightning-phone.png) |

The weather regression run passed 28 tests across four Chromium viewports. The subsequent lightning suite passed 12 cases covering replay controls, stale and invalid observations and expiry with the page open. The installed package loaded its chart and live vessel speed through Signal K. In the running preview, a separate check observed the rendered marker count advance from zero to one to two during strike replay.

### Iteration 14 · satellite imagery

The Weather panel supports dated XYZ satellite scans with provider attribution, expiry and an independent opacity control. The newest valid observation at Now can be displayed over a precipitation forecast. A missing feed disables the control, a stale scan has an explicit status, and a failed tile displays a chart alert. Scrubbing into the forecast clears the observation. The local simulator serves a generated cloud tile for Colón.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Satellite](evidence/iteration-14/satellite-desktop.png) | [Satellite](evidence/iteration-14/satellite-ipad-landscape.png) | [Satellite](evidence/iteration-14/satellite-ipad-portrait.png) | [Satellite](evidence/iteration-14/satellite-phone.png) |

The full satellite-build regression passed all 128 checks across the four Chromium viewports.

### Iteration 15 · saved tracks

History lets the crew select a locally recorded trip, see its speed over ground along the charted track, rename it, export the named track to GPX and confirm deletion of its recorded interval. Opening a trip frames the chart once. Back to live returns to the boat. A missing speed reading uses a separate neutral band. Tracks crossing the date line follow the short arc. Names survive reload and further recording. Concurrent edits are checked within an IndexedDB transaction.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Tracks](evidence/iteration-15/tracks-desktop.png) | [Tracks](evidence/iteration-15/tracks-ipad-landscape.png) | [Tracks](evidence/iteration-15/tracks-ipad-portrait.png) | [Tracks](evidence/iteration-15/tracks-phone.png) |

All 16 focused Chromium checks passed across the four viewport sizes. They exercised GPX download, edit conflicts between tabs, delete confirmation, retained fixes, speed bands and date-line geometry. The package installation check loaded the coastline and vessel speed in Signal K. Physical iPad and iPhone Safari checks remain open.

### Iteration 16 · instrument trends

The live instrument rail plots true wind, apparent wind, boat speed over ground and keel depth for the last minute. The most recent sample in each second is retained. Missing readings and intervals of ten seconds or more break the line. The plot disappears when its source becomes stale. Switching pages preserves recent vessel samples. Desktop and landscape iPad show the trends inside the docked cards. Phone and portrait iPad use shorter plots in the instrument strip.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Instruments](evidence/iteration-16/instrument-trends-desktop.png) | [Instruments](evidence/iteration-16/instrument-trends-ipad-landscape.png) | [Instruments](evidence/iteration-16/instrument-trends-ipad-portrait.png) | [Instruments](evidence/iteration-16/instrument-trends-phone.png) |

The latest package installed on the bench Signal K server and rendered the coastline and vessel speed. All 24 focused Chromium cases passed on that build, covering the instrument window, missing readings, recording, replay and track management across all four sizes. The trend screenshots include a scripted true-wind sequence and simulator data on the other channels.

### Iteration 17 · tide height and estimated keel clearance

Pages → Tides shows the station prediction at the current time, its hourly rate of change, the upcoming extremes and an estimate of the depth below keel at the next low. The estimate adds the predicted change in water height to the live below-keel reading. It requires a fresh vessel fix in the station area, a fresh sounder reading and a prediction spanning the current time. Heights and extremes must use the same station, datum and units. The curve breaks across gaps over one hour.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Tides](evidence/iteration-17/tides-desktop.png) | [Tides](evidence/iteration-17/tides-ipad-landscape.png) | [Tides](evidence/iteration-17/tides-ipad-portrait.png) | [Tides](evidence/iteration-17/tides-phone.png) |

Compared with the tide reference, the panel shares the screen with the chart and moves below it on portrait screens. The four screenshots come from the running preview with the Colón simulator station. The packaged application uses the configured tide provider. The focused tide and forecast run passed all 28 Chromium cases, including checks against the simulator HTTP endpoints. Checks covered interpolation, out-of-range and missing data, inconsistent datums and withdrawal of the clearance estimate when the sounder stopped supplying depth.

### Iteration 18 · recorded passage summary

History shows the selected trip’s distance, elapsed time to the second, average and maximum sampled speed over ground, start time and last recorded fix. The mean includes zero-speed samples and skips missing or invalid SOG readings. Selecting a fix on the playback slider moves its chart label to the recorded position with the local time and available speed. The chart distinguishes the start and latest fix from points in between. GPX export and playback sit alongside the slider.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Recorded trip](evidence/iteration-18/tracks-desktop.png) | [Recorded trip](evidence/iteration-18/tracks-ipad-landscape.png) | [Recorded trip](evidence/iteration-18/tracks-ipad-portrait.png) | [Recorded trip](evidence/iteration-18/tracks-phone.png) |

The track playback reference also shows passage figures and a speed label on the line. Here the summary sits in the docked history panel or its scrollable portrait sheet. Screenshots use an isolated three-fix browser recording to exercise both ends of the trip and the intermediate fix.

The 20 focused checks against the running preview passed on all four viewport sizes. They covered start and end labels, intermediate fixes, speed summaries, retention of a missing speed, GPX downloads and recording during concurrent edits. The production package installed and displayed live simulator speed and the coastline.

### Iteration 19 · AIS contact details

Traffic distinguishes a moving contact, a stationary contact, unknown motion and an overdue position report. A directional marker follows a moving contact’s reported course over ground. A diamond, open ring and cross indicate the other three states. The selected report shows time since the fix, local true bearing and available MMSI, vessel type and VHF callsign. These fields come from Signal K deltas. The range, CPA and TCPA displays withhold figures when the own or target fix is stale.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Traffic](evidence/iteration-19/traffic-desktop.png) | [Traffic](evidence/iteration-19/traffic-ipad-landscape.png) | [Traffic](evidence/iteration-19/traffic-ipad-portrait.png) | [Traffic](evidence/iteration-19/traffic-phone.png) |

The connected-helm and traffic suite passed 24 checks. Another 16 checks against the running preview covered streamed identity, all four marker states, stale fixes, coincident positions and bearings across the date line. The production package installed in an isolated Signal K instance. The hardware receiver and physical Safari devices still require commissioning.

### Iteration 20 · editing route legs

Plan accepts a tap on a plotted leg to insert a point between its endpoints. Tapping a plotted waypoint selects it and enlarges its chart symbol. Move and Insert after remain available from the list. Undo and Redo step through geometry changes. A new edit clears the redo history. Discard edits restores the last saved route or resets a new draft. Choosing another route while edits are pending offers Keep editing and Discard changes.

Plan and Passage share the planning speed during the session. Plan calculates duration from the plotted route length and speed. The initial value is 6 kn, matching the existing passage calculator.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Route editor](evidence/iteration-20/planner-desktop.png) | [Route editor](evidence/iteration-20/planner-ipad-landscape.png) | [Route editor](evidence/iteration-20/planner-ipad-portrait.png) | [Route editor](evidence/iteration-20/planner-phone.png) |

The screenshots exercise chart insertion, undo, redo and selection in an unsaved preview draft. The automated plan flows use an isolated Signal K server for route and waypoint writes.

All 32 route, waypoint and forecast checks passed across four Chromium viewport profiles. Svelte reported zero errors and warnings. The production package installed in an isolated Signal K instance and rendered the coastline and live vessel speed.

### Iteration 21 · recover a route draft after refresh

The route editor keeps unsaved names and chart coordinates in the current browser tab's session storage. After refreshing, open Plan to resume editing. The recovered route is independent of any previously saved Signal K route. Saving creates a new route and clears the draft. Discarding also clears the draft. If the browser refuses storage, the editor prompts the operator to save before refreshing. Undo and redo start fresh after recovery.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Recovered route](evidence/iteration-21/recovered-desktop.png) | [Recovered route](evidence/iteration-21/recovered-ipad-landscape.png) | [Recovered route](evidence/iteration-21/recovered-ipad-portrait.png) | [Recovered route](evidence/iteration-21/recovered-phone.png) |

Twenty route checks passed across four Chromium viewport profiles. Coverage includes invalid stored geometry, recovery, discard and saving a copy while preserving the source route. The production package passed its isolated Signal K installation check.

### Iteration 22 · forecast and recorded playback

The shared timeline holds Now one third of the way along its 72-hour range. Scrubbing displays the selected UTC weekday, date and time alongside the relative offset. Forecast playback passes through +48 h, returns to Now and advances again. Recorded playback stops at Now. Moving the slider pauses either sequence, and Back to now appears whenever the selection is away from the live edge.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Weather timeline](evidence/iteration-22/forecast-clock-desktop.png) | [Weather timeline](evidence/iteration-22/forecast-clock-ipad-landscape.png) | [Weather timeline](evidence/iteration-22/forecast-clock-ipad-portrait.png) | [Weather timeline](evidence/iteration-22/forecast-clock-phone.png) |

All 48 timeline, forecast, lightning and satellite checks passed across four Chromium viewport profiles. Svelte reported zero errors and warnings. The release package installed and rendered successfully on the isolated Signal K bench.

### Iteration 23 · touch and rotation checks

The browser harness accepts `HELM_TEST_BROWSER=webkit` for the same four viewport profiles. The new rotation check plots a draft route by touch, changes orientation, selects a waypoint and returns to the original dimensions. It checks the route name, point count, selection, chart resize and horizontal overflow.

Fifteen Chromium checks passed across the connected helm, chart fallback and rotation flows. The desktop profile skipped the touch-only rotation test. Playwright discovered the WebKit suite, but the browser download returned HTTP 403 from its distribution endpoints. WebKit execution and physical-device Safari checks remain outstanding.

| Desktop | iPad landscape after rotation | iPad portrait after rotation | Phone landscape after rotation |
|---|---|---|---|
| [Connected helm](evidence/iteration-23/desktop.png) | [Plan](evidence/iteration-23/ipad-landscape.png) | [Plan](evidence/iteration-23/ipad-portrait.png) | [Plan](evidence/iteration-23/phone-landscape.png) |

### Iteration 24 · edit chart measurements

Choose Measure and place two points to read their distance in nautical miles and initial true bearing. Move start and Move end reposition either point while retaining the other. Reset clears both and keeps the tool open. With the map canvas focused, Enter or Space places the next point at the chart centre and Escape closes Measure. A measurement across the date line draws the shorter longitude interval.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Measurement](evidence/iteration-24/measure-desktop.png) | [Measurement](evidence/iteration-24/measure-ipad-landscape.png) | [Measurement](evidence/iteration-24/measure-ipad-portrait.png) | [Measurement](evidence/iteration-24/measure-phone.png) |

All 24 chart-tool and route checks passed. Four additional endpoint checks exercised pointer or touch placement and keyboard controls across the Chromium layouts. The production package installed and rendered on the isolated Signal K bench.

### Iteration 25 · chart orientation and route framing

The compass at the upper right shows north as the chart turns. Tap it to restore north-up, or focus the chart and use Shift with the left or right arrow to rotate. Vessel-follow waits for a camera movement to finish before applying the next fix. The route planner's Fit route control frames the current draft, including unsaved edits, using the same date-line handling as a loaded route.

| View | Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|---|
| Compass | [Chart](evidence/iteration-25/compass-desktop.png) | [Chart](evidence/iteration-25/compass-ipad-landscape.png) | [Chart](evidence/iteration-25/compass-ipad-portrait.png) | [Chart](evidence/iteration-25/compass-phone.png) |
| Fit route | [Plan](evidence/iteration-25/fit-route-desktop.png) | [Plan](evidence/iteration-25/fit-route-ipad-landscape.png) | [Plan](evidence/iteration-25/fit-route-ipad-portrait.png) | [Plan](evidence/iteration-25/fit-route-phone.png) |

Twenty-three Chromium checks passed across the four layouts. The desktop profile skipped the touch-only rotation test. The isolated production package installation rendered its chart and live speed.

### Iteration 26 · passage conditions at arrival

Pages → Passage compares departures now, in two hours and in twelve hours. Each schedule uses the planned speed and cumulative leg distances. The comparison gives UTC arrival and the highest wind sampled at a leg endpoint. The selected schedule plots wind and gusts by distance and lists each leg's bearing, distance, arrival, wind, gusts and wave height. Missing fields leave gaps. A departure maximum requires wind coverage at every leg endpoint. A delayed course reply can report success only for the requested route.

Reference 21 shows a passage report. This implementation keeps the chart visible and docks the comparison beside it or below it on portrait screens. The forecasts in these captures come from the synthetic Colón bench feed and the test uses a two-leg harbour route. The wind chart starts at the first leg arrival.

| View | Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|---|
| Compare departures | [Desktop](evidence/iteration-26/passage-desktop.png) | [Landscape](evidence/iteration-26/passage-ipad-landscape.png) | [Portrait](evidence/iteration-26/passage-ipad-portrait.png) | [Phone](evidence/iteration-26/passage-phone.png) |
| Wind along the passage | [Desktop](evidence/iteration-26/passage-wind-desktop.png) | [Landscape](evidence/iteration-26/passage-wind-ipad-landscape.png) | [Portrait](evidence/iteration-26/passage-wind-ipad-portrait.png) | [Phone](evidence/iteration-26/passage-wind-phone.png) |

The pre-change full Chromium suite passed 207 checks and skipped the desktop touch-only rotation case. On the updated bench, 62 of 64 focused checks passed initially. The two failures exposed a tide fixture tied to a single service URL. After correcting the fixture, both passed on retry. A fresh run on the final build passed all 24 forecast and passage checks across the four layouts. The strict checker reported zero errors and warnings, and an isolated Signal K installation rendered the release package with live simulated speed.

### Iteration 27 · departures on a running clock

The passage planner uses the helm clock for all three departures, with minute resolution. It samples a new frame when a leg's arrival crosses a frame boundary, withdraws forecasts when an arrival goes outside coverage, and checks the forecast catalogue every fifteen minutes while open. It names fields that exceed the provider's run-age limit. If a catalogue refresh fails, the panel identifies the retained run. It reuses successful endpoint samples while they apply and retries missing or offline values.

The clock scenario advances a one-leg route from calm wind into a 14 kn frame. It checks the request count, the UTC arrival, the subsequent gap and recovery when the catalogue supplies another frame. The captures show the forecast at 12:04 UTC on the test clock.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Departure](evidence/iteration-27/departure-clock-desktop.png) | [Departure](evidence/iteration-27/departure-clock-ipad-landscape.png) | [Departure](evidence/iteration-27/departure-clock-ipad-portrait.png) | [Departure](evidence/iteration-27/departure-clock-phone.png) |

All 28 forecast and passage checks passed on the final production build across four Chromium layouts. The strict checker reported zero errors and warnings. The packaged app rendered the chart and live simulated speed in an isolated Signal K installation.

### Iteration 28 · inspect a fix on the recorded track

In Pages → History, tap or click a saved track to select its nearest recorded fix. The map label, recorded instruments and time slider follow the selection. Previous fix and Next fix step through actual samples. The slider reports the timestamp to assistive technology. Manual selection pauses playback. Selecting a trip fits it within the chart with room for its endpoint labels and speed legend on a phone.

The regression scenario selects a three-fix trip, taps between its first two fixes, steps to each boundary and pauses playback with the keyboard. Reference 26 shows track browsing with a separate list. The current layout shares its inspector with recorded instruments.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Inspect fix](evidence/iteration-28/track-inspection-desktop.png) | [Inspect fix](evidence/iteration-28/track-inspection-ipad-landscape.png) | [Inspect fix](evidence/iteration-28/track-inspection-ipad-portrait.png) | [Inspect fix](evidence/iteration-28/track-inspection-phone.png) |

All 32 history, track and timeline checks passed before the framing adjustment. All 16 track-management checks passed on the final build, including the label bounds check. The strict checker found zero errors and warnings. The production package installed and displayed the simulated position chart and speed.

### Iteration 29 · tide station selection

Pages → Tides lists nearby prediction stations by distance. The nearest is the initial selection. A manual choice carries over across page changes in the current session while that station remains available. After the boat moves ten nautical miles from the last station search, the panel requests a new list. Selecting another station clears the previous curve and clearance estimate. Failed station searches and predictions have separate retry actions.

Locate station frames the selected station and the current vessel fix on the chart. Station names and recorded-track labels use the same responsive framing margins. The bench serves two explicitly simulated stations with distinct tide phases, Colón and Portobelo. Reference 25 shows the tide report and station change control.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Portobelo](evidence/iteration-29/tide-station-desktop.png) | [Portobelo](evidence/iteration-29/tide-station-ipad-landscape.png) | [Portobelo](evidence/iteration-29/tide-station-ipad-portrait.png) | [Portobelo](evidence/iteration-29/tide-station-phone.png) |

The final build passed all 20 tide checks in Chromium across the four layouts, including leaving the station area. Eight station and track framing checks also passed. Earlier in the iteration all 32 forecast and tide checks passed before the framing adjustment. The strict checker found zero errors and warnings, and the installed production package displayed the simulated chart and speed.

### Iteration 30 · tide prediction inspection

On Pages → Tides, use the time slider to inspect the selected station’s predicted height above datum. Keyboard arrows advance by one minute. Back to now follows the current UTC time again. Selecting a time leaves the live keel clearance and next-low estimate in place. The curve breaks across gaps longer than an hour. An exact sample beside a gap still supplies a height, with a rate only when adjacent coverage supports it.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Portobelo](evidence/iteration-30/portobelo-prediction-desktop.png) | [Portobelo](evidence/iteration-30/portobelo-prediction-ipad-landscape.png) | [Portobelo](evidence/iteration-30/portobelo-prediction-ipad-portrait.png) | [Portobelo](evidence/iteration-30/portobelo-prediction-phone.png) |

Forty tide and forecast checks passed across the four Chromium layouts. The production build passed all 24 tide checks and a separate four-profile run of pointer, touch and keyboard interaction. The installed Signal K package also rendered its chart and live speed.

### Iteration 31 · high water and overnight keel clearance

The tide report shows the next high-water time in UTC and its predicted height above station datum. With a fresh sounder reading and a local station, it estimates the clearance below the keel at the next low and at the lowest reported low on the next UTC calendar day. If both refer to the same event, the report identifies it once. Station heights remain visible when the sounder drops out. See tide report reference 25.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Clearance](evidence/iteration-31/tides-desktop.png) | [Clearance](evidence/iteration-31/tides-ipad-landscape.png) | [Clearance](evidence/iteration-31/tides-ipad-portrait.png) | [Clearance](evidence/iteration-31/tides-phone.png) |

The regression scenario starts with 8.2 m below keel and a current tide of 2.0 m. Predicted lows of 0.5 m and −0.1 m give clearances of 6.7 m and 6.1 m. The scenario removes the sounder reading and checks that both estimates disappear. The calendar test covers midnight, multiple lows and year rollover.

### Iteration 32 · route stop order

In Plan, select a stop on the chart or in the route list. Earlier in route and Later in route swap it with an adjacent stop. The selection follows the stop, its coordinates stay fixed, and the chart, leg bearings, distances and passage duration use the new order. The controls disable at the respective ends of the route. Reordering uses the same undo, redo, draft recovery and save operations as other geometry edits.

The regression starts with three known positions, moves the last stop to the front and then back one place, and exercises Undo and Redo. It saves the route to Signal K, compares the stored coordinates with the requested order and reloads the route.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Route order](evidence/iteration-32/reordered-desktop.png) | [Route order](evidence/iteration-32/reordered-ipad-landscape.png) | [Route order](evidence/iteration-32/reordered-ipad-portrait.png) | [Route order](evidence/iteration-32/reordered-phone.png) |

All 24 route editing and recovery checks passed across the four Chromium profiles. The installed package rendered the coastline and live speed, and the strict checker reported zero errors and warnings.

### Iteration 33 · snap route stops to saved waypoints

While moving a stop or inserting after one, Plan shows the saved Signal K waypoints as named chart targets. Selecting a target places the stop at the stored coordinates. Resources sharing a longitude and latitude share a chart target and remain individually available in the waypoint selector. Cancel placement returns to normal chart editing. Reference 24 illustrates snapping a route stop to Anchorage A.

The regression seeds a three-stop route and two names for one saved position. It cancels a move, inserts from the selector, undoes the insertion, and moves the middle stop using the chart target. After undo and redo, it checks the saved Signal K coordinates for all three stops.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Snap to waypoint](evidence/iteration-33/snap-desktop.png) | [Snap to waypoint](evidence/iteration-33/snap-ipad-landscape.png) | [Snap to waypoint](evidence/iteration-33/snap-ipad-portrait.png) | [Snap to waypoint](evidence/iteration-33/snap-phone.png) |

All 28 route editing and recovery checks passed against the preview build in Chromium across the four screen profiles. Type checking reported zero errors and warnings. The installed package rendered the coastline and live speed in Signal K.

### Iteration 34 · daylight at passage arrival

Pages → Passage compares the daylight remaining at the final waypoint for each departure and planning speed. Each arrival uses its destination’s local solar day. The selected departure shows the available sunrise and sunset times in UTC. Before sunrise, after sunset, polar day and polar night have explicit labels. The calculation uses SunCalc 2.1.4 with a sea-level horizon and runs locally, independently of the weather provider. Reference 21 shows the daylight margin in the departure comparison.

Regression cases cover equatorial arrivals crossing sunset as boat speed changes, weather feed loss, sunrise on the previous UTC date near the international date line, and both polar seasons.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Daylight](evidence/iteration-34/arrival-daylight-desktop.png) | [Daylight](evidence/iteration-34/arrival-daylight-ipad-landscape.png) | [Daylight](evidence/iteration-34/arrival-daylight-ipad-portrait.png) | [Daylight](evidence/iteration-34/arrival-daylight-phone.png) |

All 20 passage checks passed against the preview build across the four Chromium profiles, including the weather outage scenario. The broader passage and forecast run passed 32 checks. The strict checker found zero errors and warnings, and the installed Signal K package displayed the chart and live speed.

### Iteration 35 · forecast current on passage legs

Pages → Passage samples the forecast current at each leg endpoint at its estimated arrival time. It projects the east and north components onto the leg course and shows fair or foul current in knots. A scalar speed, missing vector component, out-of-coverage arrival or zero-length leg yields no directional reading. Once all nonzero legs have coverage, the planner identifies the strongest foul sample. Passage timing continues to use the entered speed over ground. Reference 21 shows an adverse current on an individual leg.

The regression supplies a 2-knot eastward current on an out-and-back route, checks opposite signs and identifies the return leg as the strongest foul sample. It then supplies speed alone and checks that the current readings and adverse-leg summary clear while wind remains available.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Current](evidence/iteration-35/leg-current-desktop.png) | [Current](evidence/iteration-35/leg-current-ipad-landscape.png) | [Current](evidence/iteration-35/leg-current-ipad-portrait.png) | [Current](evidence/iteration-35/leg-current-phone.png) |

The preview build passed 24 passage checks and 20 forecast and offline checks across the four Chromium profiles. Type checking reported zero errors and warnings. The installed production package displayed the chart and live vessel speed.

### Iteration 36 · saved track list

Pages → History shows the trips recorded on this device in the last seven days, their combined distance and each trip’s UTC time range, distance, mean recorded speed over ground and fix count. Selecting a different trip stops playback and selects its first fix. Selecting the current trip keeps the cursor in place. Reference 26 shows the trip list alongside the chart.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Saved tracks](evidence/iteration-36/track-list-desktop.png) | [Saved tracks](evidence/iteration-36/track-list-ipad-landscape.png) | [Saved tracks](evidence/iteration-36/track-list-ipad-portrait.png) | [Saved tracks](evidence/iteration-36/track-list-phone.png) |

All 32 recording, timeline and track-management checks passed on the preview build across four Chromium layouts. The strict checker reported zero errors and warnings. The installed package displayed the chart and live vessel speed.

### Iteration 37 · AIS heading and closest approach

A moving AIS contact points along its fresh true heading, with course over ground as the fallback. The inspector shows both values so a skipper can see when the bow and direction of travel differ. Closest approach uses the reported ground velocities. A vessel reporting zero speed contributes zero velocity even when its course is missing.

The browser regression injects an eastbound contact with its bow pointing south, checks both bearings and the chart rotation, then withdraws heading and checks the fallback. The motion checks cover a stopped own boat, a stopped contact, missing course on a moving vessel and two stationary vessels.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [AIS heading](evidence/iteration-37/ais-heading-desktop.png) | [AIS heading](evidence/iteration-37/ais-heading-ipad-landscape.png) | [AIS heading](evidence/iteration-37/ais-heading-ipad-portrait.png) | [AIS heading](evidence/iteration-37/ais-heading-phone.png) |

All 20 traffic checks passed across the four Chromium layouts. The combined traffic and compass run passed 28 checks. The strict checker reported zero errors and warnings, and the installed Signal K package displayed the chart and live speed.

### Iteration 38 · AIS course vectors

Traffic offers 3, 6 and 12 minute projections and an Off setting. Moving contacts draw a dashed course vector from their last reported position using speed and course over ground. The hull retains its separate heading. The chart uses the same geographic projection as the own-vessel course predictor, including longitude continuity at the date line. A stale fix, a stationary contact or missing motion data clears the contact’s vector. The initial horizon is six minutes.

The geometry regression uses an eastbound vessel with a southward heading crossing the date line, verifies distance for each horizon and covers stale and incomplete reports. Browser checks count rendered chart features while switching the projection off and on.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Course vectors](evidence/iteration-38/ais-vectors-desktop.png) | [Course vectors](evidence/iteration-38/ais-vectors-ipad-landscape.png) | [Course vectors](evidence/iteration-38/ais-vectors-ipad-portrait.png) | [Course vectors](evidence/iteration-38/ais-vectors-phone.png) |

The 24 traffic checks passed across four Chromium profiles. A follow-up on all four layouts verified that the vector stays visible after zooming and captured the close-up screenshots. Type checking reported zero errors and warnings. The installed production package displayed the chart and live vessel speed.

### Iteration 39 · comparing AIS contacts

Traffic shows current range, projected closest approach (CPA), and time to that point (TCPA) on every contact row. The list initially orders contacts by smallest CPA. Sort contacts also offers current range or time to CPA. Missing values sort last, with range, name and vessel ID resolving ties. Selecting a new sort preserves the inspected vessel. Reopening Traffic in the same session preserves the sort order. The inspector uses the same motion calculation as the list.

The comparison regression covers an approaching vessel, a nearer receding vessel, an old fix and loss of own position. The browser test changes the sort with two live contacts, checks the row’s readings and selection, then closes and reopens Traffic.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Traffic list](evidence/iteration-39/traffic-list-desktop.png) | [Traffic list](evidence/iteration-39/traffic-list-ipad-landscape.png) | [Traffic list](evidence/iteration-39/traffic-list-ipad-portrait.png) | [Traffic list](evidence/iteration-39/traffic-list-phone.png) |

All 28 traffic checks passed across four Chromium profiles. The strict checker reported zero errors and warnings, and the installed package rendered the coastline and live vessel speed.

### Iteration 40 · AIS range trend

The selected traffic contact shows how quickly its range is closing or opening. The calculation projects the two vessels’ relative ground velocity onto the line between them. A crosswise pass can show steady range at that instant even while both vessels are moving. Rates rounding to 0.0 kn read “Steady”. The reading clears if either fix or the required motion is unavailable, or if the reported positions coincide.

The regression covers opposing, overtaking, crosswise and stationary motion, missing course, coincident positions and a stale AIS report.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Range trend](evidence/iteration-40/range-trend-desktop.png) | [Range trend](evidence/iteration-40/range-trend-ipad-landscape.png) | [Range trend](evidence/iteration-40/range-trend-ipad-portrait.png) | [Range trend](evidence/iteration-40/range-trend-phone.png) |

The 32 traffic checks passed across four Chromium layouts. The strict checker reported zero errors and warnings, and the installed Signal K package displayed the coastline and live vessel speed.

### Iteration 41 · recorded house energy

Pages → Energy plots house voltage, power and state of charge against a fixed 24-hour axis ending at the current recording interval. Each trace shows its observed low, high and latest value, with the time of that reading in UTC. Charge uses percent. Missing ten-second samples break the line, and a single sample appears as a point. Energy reads only the current vessel’s 24-hour recording window and can show locally recorded history when the live sensor request fails.

The browser regression seeds two periods of recorded charge and an older period outside the window. It checks both periods’ positions on the chart, the break between them, the recorded extrema and the latest UTC reading.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Energy history](evidence/iteration-41/energy-history-desktop.png) | [Energy history](evidence/iteration-41/energy-history-ipad-landscape.png) | [Energy history](evidence/iteration-41/energy-history-ipad-portrait.png) | [Energy history](evidence/iteration-41/energy-history-phone.png) |

All 20 tools and recording checks passed against the preview build on the four Chromium layouts. The strict checker reported zero errors and warnings. The installed Signal K package rendered the chart and live vessel speed.

### Iteration 42 · vessel alerts

Pages → Vessel → Alerts lists Signal K emergency, alarm, warning and alert reports in severity order. Reports at the same level show the most recent update first. Each card includes a text severity, message, Signal K path, source when supplied and UTC update time. A normal or null value clears a notification. Unrecognised non-null reports remain visible with an unknown-state label.

The initial view waits for a successful response before reporting that there are no active alerts. If a later refresh fails, the panel keeps the last received reports and displays the last successful check time. A successful refresh replaces the retained list.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Vessel alerts](evidence/iteration-42/vessel-alerts-desktop.png) | [Vessel alerts](evidence/iteration-42/vessel-alerts-ipad-landscape.png) | [Vessel alerts](evidence/iteration-42/vessel-alerts-ipad-portrait.png) | [Vessel alerts](evidence/iteration-42/vessel-alerts-phone.png) |

All 20 vessel-alert and tools checks passed across four Chromium layouts, including notification ordering, outage retention and clearance on recovery. The strict checker reported zero errors and warnings, and the installed Signal K package rendered the chart and live vessel speed.

### Iteration 43 · inspecting vessel sensors

The vessel sensor directory accepts a Signal K path or source in the search field. A validated position displays latitude and longitude to five decimal places, with the supplied fields available in a disclosure. Other structured sensor readings, including vessel dimensions, use the same disclosure. A position outside the coordinate bounds is marked unavailable. Scalar readings retain their unit conversions.

The browser regression searches a simulated receiver by source, opens its reported altitude, waits for an invalid position update and inspects a length report found by path. It also verifies the empty search result.

| Desktop | iPad landscape | iPad portrait | Phone |
|---|---|---|---|
| [Sensor fields](evidence/iteration-43/sensor-fields-desktop.png) | [Sensor fields](evidence/iteration-43/sensor-fields-ipad-landscape.png) | [Sensor fields](evidence/iteration-43/sensor-fields-ipad-portrait.png) | [Sensor fields](evidence/iteration-43/sensor-fields-phone.png) |

All 24 sensor, vessel-alert and tools checks passed across four Chromium layouts. The strict checker reported zero errors and warnings. The installed Signal K package rendered the chart and vessel speed, and the preview served the verified build.

### Iteration 44 · weather timeline shortcuts

The Weather timeline supports six-hour steps in either direction and a 24-hour step forward. Each step pauses playback and clamps to the available interval from 24 hours ago to 48 hours ahead. The 16 timeline checks passed on desktop, landscape and portrait iPad, and phone Chromium profiles. [Screenshots](evidence/iteration-44/)

### Iteration 45 · timeline drag precision

Taps and quick drags snap to three-hour intervals. Slow drags and keyboard arrows select individual hours. Dragging pauses playback. Twenty timeline checks passed across four Chromium profiles, plus three touch-tap checks on iPad landscape, iPad portrait and phone. The strict checker reported zero errors and warnings. [Screenshots](evidence/iteration-45/)

### Iteration 46 · shareable browser test reports

The review command saves an HTML report with screenshot attachments and retains the original PNGs. Four Chromium pointer-scrubbing cases passed across the desktop, tablet and phone profiles. The [review archive](evidence/iteration-46/timeline-review.zip) contains the report and all four verified screenshot attachments. The WebKit installer received HTTP 403 from its distribution endpoints.

### Iteration 47 · peak conditions at leg arrivals

Passage shows the highest sustained wind, gust and wave height sampled at leg endpoints for the selected departure, with the leg number for each. A missing leg sample makes that field’s peak unavailable. The comparison and selected departure share the same maximum calculation. All 24 passage checks passed across four Chromium layouts, and strict checks reported zero errors and warnings. [Screenshots](evidence/iteration-47/)

### Iteration 48 · named endpoints in Passage

Each leg identifies its start and destination using the saved waypoint catalogue. Plan and Passage share the exact-coordinate lookup. Unmatched stops and catalogue outages use numbered endpoints. Eight browser checks covered leg labels, nearby marks, offline fallback and route snapping across all four Chromium profiles. [Screenshots](evidence/iteration-48/)

### Iteration 49 · opening a passage in Plan

Edit route opens the selected saved passage in Plan. Reopening the current dirty route keeps its draft. Switching routes with unsaved work uses the same discard dialog as the saved route selector. Twelve Chromium checks passed across the desktop, iPad and phone profiles, covering handoff, save and reload, and draft recovery. [Screenshots](evidence/iteration-49/)

### Iteration 50 · reviewing the saved route

Plan opens the saved route in Passage with the selected planning speed. If the user opens Passage from the menu while editing a saved route, the comparison identifies the saved version. If the selected route has disappeared, activation waits for an explicit replacement selection. Twelve targeted Chromium checks passed across four layouts. [Screenshots](evidence/iteration-50/)

### Iteration 51 · charting the passage under review

Passage draws and frames the selected saved geometry independently of the active course. A catalogue gap clears the route overlay. Switching routes fits the new bounds and returning to Sail restores the previous camera and follow setting. Twelve Chromium checks passed across four layouts, and the installed Signal K package rendered live vessel speed and chart tiles. [Screenshots](evidence/iteration-51/)

### Iteration 52 · route geometry and activation

Passage enables activation for saved lines containing at least two valid positions. Short lines can be repaired in Plan. Invalid coordinates or unsupported geometry display a message and disable activation and editing in Passage. Plan and Passage share the coordinate validation. All 16 targeted Chromium checks passed across four layouts, including opening a short route in Plan and saving and reloading a valid route through Signal K. [Screenshots](evidence/iteration-52/)

### Iteration 53 · active course updates

Sail revalidates the active route resource on each course poll. Editing a saved route under its existing ID updates the plotted points. A malformed update clears the overlay and valid geometry restores it on the next successful poll. Twenty navigation and layline checks passed across four Chromium layouts. [Screenshots](evidence/iteration-53/)

### Iteration 54 · distance and bearing to the active waypoint

The Sail instrument rail shows great-circle distance and initial true bearing from a fresh vessel fix to the current Signal K destination. Portrait layouts place the reading above the compact instruments. Ending navigation removes the reading. The four targeted Chromium checks passed, the Svelte checker reported zero diagnostics and the preview served the verified production build. [Screenshots](evidence/iteration-54/)

### Iteration 55 · waypoint arrival estimate

The Sail rail projects ground speed onto the true bearing of the active mark and displays the estimated UTC arrival date and time. It withholds the estimate when a required reading expires or closing speed falls below 0.05 m/s. Eight targeted Chromium checks passed across desktop, iPad landscape, iPad portrait and phone. The turn-away scenario retained distance and bearing while clearing the arrival time. [Screenshots](evidence/iteration-55/)

### Iteration 56 · cross-track error

The active waypoint strip displays the vessel’s offset from the leg using fresh Signal K cross-track readings. Great-circle readings take priority and a rhumb-line fallback is labelled. Four Chromium scenarios verified port, zero, starboard and missing values across the four layouts. Type checks and the production build passed. [Screenshots](evidence/iteration-56/)

### Iteration 57 · active route progress

Sail names the active waypoint and route. Remaining distance includes the live approach to the mark and the subsequent legs in sailing order. If the course index and waypoint position disagree, the rail withholds the ordinal and total. Four targeted Chromium tests passed across all layouts, including reversed route distance and inconsistent course data. The production build and type checks passed. [Screenshots](evidence/iteration-57/)

### Iteration 58 · active destination on the chart

Sail labels the active waypoint on the chart and draws the arrival boundary at the radius reported by Signal K. The marker follows destination changes and clears when navigation ends. Four Chromium layout checks verified the label, rendered boundary, zero-radius update and destination removal. Type checks and the production build passed. [Screenshots](evidence/iteration-58/)

### Iteration 59 · forecast coverage at the selected time

Weather and Passage share the model coverage check. Returning the timeline to Now clears a model overlay when the current time precedes its first frame or follows its last. The panel shows the coverage window in UTC. Back to now returns keyboard focus to the timeline. Sixteen Chromium checks passed across all four layouts, covering both coverage boundaries, in-range inspection, passage sampling and cached forecast access. Type checking and the production build passed. [Screenshots](evidence/iteration-59/)

### Iteration 60 · observed coastal radar

Weather uses the newest radar scan at or before Now within the feed’s age limit (30 minutes by default). The panel labels the scan time in UTC and clears the overlay for an expired scan or a forecast time. The preview bench supplies simulated reflectivity in dBZ. Eight Chromium checks passed across desktop, iPad portrait and landscape, and phone. Type checking and the production build passed. The preview served the built app, radar manifest and scan grid. [Screenshots](evidence/iteration-60/)

### Iteration 61 · radar rollover and expiry

Malformed weather frame entries are skipped individually so other scans and fields remain available. Four Chromium layout checks held the radar panel open as a future scan became current and then reached its expiry time. The picked reading and legend cleared at expiry. Five additional desktop checks passed for satellite and lightning overlays. Type checking and the production build passed, and the preview served the build. [Screenshots](evidence/iteration-61/)

### Iteration 62 · twelve-hour point forecast

The Weather inspector shows upcoming model values at the selected point. Opening **Next 12 hours** loads dated frames after the displayed frame, up to one reading per hour. A failed frame has its own unavailable reading. Scrubbing to the end shows the end of coverage. Eight Chromium checks passed across desktop, both iPad layouts, and phone. Type checks and the production build passed, and the preview served the build. [Screenshots](evidence/iteration-62/)

### Iteration 63 · wind and current direction at a picked point

Weather displays true bearings from the eastward and northward forecast components. Wind reports the bearing it comes from and current reports the bearing it flows toward. Calm, speed-only and incomplete vector samples omit the bearing. The field selector groups wind and air, sea, and sky fields and labels unavailable feeds. Eight final Chromium checks passed across all four layouts. Type checks and the production build passed, and the live preview served the updated build. [Screenshots](evidence/iteration-63/)

### Iteration 64 · gusts and sea state at a picked point

Wind includes gust speed when the feed supplies a matching frame. Wave and swell heights include their corresponding period and direction. Each reading samples its own grid at the selected position and uses the displayed frame’s valid time. Conflicting run timestamps and missing samples yield an unavailable reading. The preview supplies simulated wave and swell period and direction. Twelve Chromium checks passed across four layouts. Type checking and the production build passed, and the preview served the updated build. [Screenshots](evidence/iteration-64/)

### Iteration 65 · forecast issue and valid times

The chart legend and weather panel identify the forecast valid time and model issue time in UTC. The panel reports the run age. A stale run also carries a text label on the chart. Radar uses its observation time, and archived forecasts retain their original issue time. Twelve Chromium checks passed across four layouts, including a non-UTC browser timezone, scrubbing, unknown issue times and offline replay. Type checks and the production build passed, and the preview served the build. [Screenshots](evidence/iteration-65/)

### Iteration 66 · weather chart scales

Wave and swell bearings use a cyclic colour scale with matching north endpoints and compass labels. Angular readings wrap into compass degrees in the point inspector, outlook and archive. Scalar field legends include the midpoint and both limits. Twelve Chromium checks covered chart inspection, the outlook and legend switching. Four additional layout checks verified the final chart legend across desktop, iPad and phone. Type checking and the production build passed, and the preview served the updated build. [Screenshots](evidence/iteration-66/)

### Iteration 67 · touch selection in Plan

Touch selection uses the closest visible route point within 22 CSS pixels. Rapid planning taps keep the chart at the same zoom. The route editor still supports pinch zoom, zoom controls and insertion on a plotted leg. Eight Chromium checks passed across all four layouts, exercising touch taps on the iPad and phone profiles, moving a point, undoing the move and inserting a leg point. Type checks and the production build passed, and the preview served the build. [Screenshots](evidence/iteration-67/)

### Iteration 68 · inserting waypoints on crossing legs

In Plan, tapping near a crossing inserts the new waypoint on the closest plotted leg. Waypoint selection takes priority. AIS markers stay visible and let taps through to the editor. Twelve Chromium checks passed across desktop, both iPad orientations and phone, covering both crossing legs, undo, ordinary insertion and vessel inspection in Sail. Type checks and the production build passed, and the preview served the updated build. [Screenshots](evidence/iteration-68/)

### Iteration 69 · saved waypoint names in Plan

The route list shows the names of saved waypoints at each matching coordinate alongside the point number. It uses the same catalogue as chart snapping. The route save and reload scenario verified the label in Chromium across four viewport profiles. Type checks and the production build passed, and the live preview served the build. [Screenshots](evidence/iteration-69/)

### Iteration 70 · catalogue recovery in Plan

Signal K write confirmation updates the saved route or waypoint immediately. Each catalogue loads independently and offers a retry if the read fails. Refreshing the catalogue preserves the confirmed save and the selected route. Eight Chromium checks across desktop, tablet portrait, tablet landscape and phone exercised normal save/reload and successful writes during simulated catalogue failures. Type checks and the production build passed, and the preview served the updated build. [Screenshots](evidence/iteration-70/)

### Iteration 71 · retrying waypoint saves

Plan and Waypoints reuse the waypoint identifier when retrying an unconfirmed save in the open form. The test bench dropped the response after Signal K accepted the first write, retried through the UI, and read the provider catalogue to verify a single stored mark. Eight Chromium checks passed across the four layouts. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-71/)

### Iteration 72 · direct arrival estimate for a saved waypoint

Waypoint details show a direct ETA beside range and true bearing using the current vessel fix and the speed selected in Plan. The estimate uses the passage planner’s weekday and UTC clock format. Four Chromium checks compared the displayed arrival against distance and a selected speed of 5 kn across desktop, tablet landscape, tablet portrait and phone. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-72/)

### Iteration 73 · waypoint and recorded coordinates

Waypoint details and the selected history fix display latitude and longitude in degrees and decimal minutes with hemisphere letters. Coordinates remain numeric for editing and GPX export. Twelve checks passed across the four Chromium viewport profiles, covering saved waypoints, Signal K history playback, hemisphere selection and minute rounding at degree boundaries. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-73/)

### Iteration 74 · waypoint arrival radius

Waypoint details show the radius reported for the active destination, matched by resource identifier. Arrival settings can send a positive radius in metres with a destination change. An empty field uses the existing course setting. Four Chromium checks exercised the Signal K course API with a 200 m radius on desktop, iPad in both orientations and phone. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-74/)

### Iteration 75 · clearing a waypoint destination

The active direct waypoint offers a confirmed Clear destination action. The helm checks the current course immediately before issuing the clear command. The provider course API exposes separate read and clear operations. Eight Chromium checks covered cancel, successful clear with the waypoint retained, and a destination change before confirmation across desktop, tablet and phone. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-75/)

### Iteration 76 · stopping an active passage

Passage review identifies the selected route as active from the live Signal K course. The skipper can keep following it or confirm a stop. The clear command rechecks the active route identifier before submission and preserves the saved route. Eight Chromium checks covered activation, cancel and confirmed stop plus the existing waypoint destination-change regression across four viewport profiles. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-76/)

### Iteration 77 · selected passage summary

Passage review groups total distance, time under way, departure and arrival for the selected departure option. Distance comes from the saved route geometry even when no usable planning speed is available. The UTC clocks use the same schedule as the departure comparison. Eight Chromium checks covered the four layouts, departure changes, missing speed and advancing the planning clock. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-77/)

### Iteration 78 · selecting a departure from the comparison

Selecting a departure in the comparison table updates the departure selector, arrival summary and wind chart together. Four Chromium checks covered keyboard selection on desktop and touch selection on iPad portrait, iPad landscape and phone layouts. Type checking, the production build and the live preview check passed. [Screenshots](evidence/iteration-78/)

### Iteration 79 · predicted daily tide range

The Tides page reports the difference between the selected station’s highest predicted high and lowest predicted low for the UTC day. It includes events before the current time and shows “Unavailable” when either extreme is missing. Eight focused Chromium checks passed across four layouts, including UTC date boundaries, station selection and retry. Type checking, the production build and the preview response check passed. [Screenshots](evidence/iteration-79/)

### Iteration 80 · high and low water on the tide curve

The curve labels station-predicted high and low water. Selecting an upcoming event within the chart window moves the cursor to its exact UTC time and displays the station’s reported height above datum. Back to now restores the live cursor. Four focused Chromium scenarios passed across desktop, iPad landscape and portrait, and phone. Type checking, production build and preview response verification passed. [Screenshots](evidence/iteration-80/)

### Iteration 81 · night at the tide station

The tide curve shades sunset to sunrise using the selected station’s coordinates. Upcoming high and low water within those spans also carry a Night label. Eight focused checks passed across four Chromium profiles, covering station switching, partial nights, polar day and polar night. Type checking, the production build and the preview response check passed. [Screenshots](evidence/iteration-81/)

### Iteration 82 · preview a waypoint arrival circle

Entering a positive arrival radius draws the proposed circle around the selected waypoint. Fit arrival circle frames it on the chart before the skipper activates a destination. Clearing an uncommitted radius restores the current course radius for an active waypoint or removes the preview for an inactive mark. Four Chromium scenarios passed across desktop, both iPad orientations and phone, including preview, clearing, activation and course removal. Type checking, the production build and the live preview response check passed. [Screenshots](evidence/iteration-82/)

### Iteration 83 · waypoint catalogue recovery

The Waypoints page offers an in-place retry when the resource provider fails or returns a malformed catalogue. A successful retry restores the saved selector, details and chart marker. Eight Chromium checks covered repeated failures, recovery and the existing confirmed-save scenario in four layouts. Type checking, the production build and the live preview response check passed. [Screenshots](evidence/iteration-83/)

### Iteration 84 · passage forecast issue times and regression check

Passage planning shows the source and lets the skipper expand Forecast issue times to compare the wind, gust, wave and current runs. Fields sharing one issue instant are grouped, including equivalent timezone offsets. Missing timestamps are explicit and stale fields are identified. The previous build passed all 96 passage, waypoint and tide regression cases. The updated build passed 12 focused weather and passage checks across four Chromium layouts, plus four production-preview checks. Type checking and the production build passed. [Screenshots](evidence/iteration-84/)

### Iteration 85 · stop an incomplete active route

Passage retains the verified active route identifier when the saved resource has invalid geometry or fewer than two points. The skipper can cancel or confirm a stop, and the provider identity check still runs before the clear command. Activation requires usable geometry. Twelve Chromium checks passed across desktop, both iPad orientations and phone. Type checking, the production build and the live preview response check passed. [Screenshots](evidence/iteration-85/)

### Iteration 86 · clear a destination when course coordinates are missing

A direct course can retain its saved waypoint reference while the provider omits its position. The waypoint panel keeps the clear action available and rechecks the destination on confirmation. A regression changes the provider destination during confirmation and verifies zero clear commands. Four Chromium viewport checks passed. Type checking and the production build passed, and the preview served the rebuilt index. [Screenshots](evidence/iteration-86/)

### Iteration 87 · planning time by leg and incomplete saved marks

Plan shows the underway minutes for each leg at the entered planning speed. Clearing the speed hides duration estimates while preserving distance and bearing. Saved waypoint choices with unusable positions are disabled and labelled. The planner, waypoint details and chart snap targets share position validation. Two targeted Chromium runs passed eight checks each across desktop, iPad landscape, iPad portrait and phone. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-87/)

### Iteration 88 · resume editing the selected route stop

Refreshing a dirty route draft restores its selected stop when that index exists. An unfinished move or insertion ends on reload. Drafts with missing or out-of-range selections recover their points without selecting a stop. The provider test confirms that saving a recovered draft creates a separate route and preserves the original geometry. Twelve Chromium recovery checks passed across the four supported viewport layouts, alongside type checking, the production build and the preview index check. [Screenshots](evidence/iteration-88/)

### Iteration 89 · retry a route after an interrupted save reply

The planner keeps a new route in draft state until Signal K confirms the save. An interrupted or unreadable reply displays a retry message. Retrying in the open editor uses the same resource ID. The regression interrupts the reply after the simulator stores the route and verifies that the catalogue contains one matching route after retry. All sixteen route-recovery checks passed across four Chromium viewports. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-89/)

### Iteration 90 · retry an unconfirmed new route after refresh

The tab draft now retains the ID allocated for a new route save. If the reply is interrupted, refreshing restores the pending save and the planner explains how to retry. The Signal K regression verifies that the retry addresses the same resource and leaves one catalogue entry. The separate recovery path for edits to existing routes continues to create a copy. All 20 route-recovery checks passed across four Chromium viewport layouts. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-90/)

### Iteration 91 · export a planned route as GPX

Plan exports the current route as GPX 1.1, including unsaved edits, point order and matching saved waypoint names. Browser tests parsed the actual download after reversing and renaming a route and compared all coordinates with the expected reversed geometry. Eight targeted route and waypoint checks passed across desktop, both iPad orientations and phone. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-91/)

### Iteration 92 · preserve recording gaps in tracks

Saved track lines, distance summaries and GPX track segments use the same 30-second continuity limit as history replay. The summary reports the gap count and retains elapsed duration. A test voyage with three fixes and a 70-second gap produced two GPX segments, retained every timestamp and measured 0.63 nm across the connected pair. Eight targeted Chromium checks passed across desktop, both iPad orientations and phone. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-92/)

### Iteration 93 · select isolated recorded fixes

History draws a standalone dot for each single-fix segment and includes those dots in chart hit testing. The dot uses the recorded speed band. Clicking or tapping it moves the replay cursor to that fix and displays its timestamp and speed. Four Chromium checks passed across desktop, both iPad orientations and phone, including selection across a 70-second recording gap. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-93/)

### Iteration 94 · consistent UTC in track replay

The selected fix label and History panel display recorded time in 24-hour UTC. The history heading uses the same dated UTC format as the recorded readings. A regression ran the browser in the Panama time zone and checked the map and panel against the stored fix timestamp. All four Chromium viewport checks passed, alongside type checking, production build and preview index verification. [Screenshots](evidence/iteration-94/)

### Iteration 95 · find saved tracks by UTC start date

History offers the last seven days or a specific recorded UTC start date. The track count and distance reflect the visible voyages. Choosing a date selects a matching voyage for replay, and returning to the full list retains that selection. Four Chromium checks passed across desktop, both iPad orientations and phone. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-95/)

### Iteration 96 · retain the selected track date

When the selected voyage disappears after deletion or reload, History selects another voyage from the same UTC date. Removing the final voyage for that date returns the picker to Last 7 days. Four Chromium viewport checks passed, along with type checking, the production build and preview index verification. [Screenshots](evidence/iteration-96/)

### Iteration 97 · jump to the end of the forecast

Weather’s 48 h control selects the end of the forecast from any timeline position. The responsive regression jumps there from recorded history, checks the end limit and returns to live time. Four Chromium viewport checks passed, along with type checking, the production build and preview index verification. [Screenshots](evidence/iteration-97/)

### Iteration 98 · weather opacity per workspace

The weather field opacity control shows its percentage and retains its setting independently in Plan, Sail and Anchor during the session. The regression changes Sail and Anchor independently and returns to Sail. All four Chromium viewports passed, along with type checking, the production build and preview index verification. [Screenshots](evidence/iteration-98/)

### Iteration 99 · compare conditions at a picked wind forecast point

The wind inspector samples configured wave height, precipitation and pressure alongside gusts at the picked location. Each reading uses the selected valid time and checks the model issue when both feeds supply it. A regression exercised matching pressure and waves, a different precipitation run, and a missing pressure frame after scrubbing. Four Chromium viewport checks passed, along with type checking, the production build and preview index verification. [Screenshots](evidence/iteration-99/)

### Iteration 100 · retry the selected weather frame

The inspector distinguishes loading, a failed frame request and a loaded grid with no reading at the chosen point. Retry frame requests the current selection again. The outage regression uses a cached frame, selects an uncached hour during a simulated outage, restores the feed and retries at the same hour. All four Chromium viewport checks passed, along with type checking, the production build and preview index verification. [Screenshots](evidence/iteration-100/)

### Iteration 101 · recover weather on first visit

When the first forecast request fails and the browser has no cached feed, Weather offers an immediate retry. The selected hour survives recovery. Manual retry and automatic refresh share one request at a time. Eight Chromium checks covered first-visit and cached-frame outages across all four viewports. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-101/)

### Iteration 102 · locate a picked forecast on the chart

Weather marks the tapped point with a ring and reports latitude and longitude in the same degrees-and-minutes format as saved waypoints. Use vessel position clears the ring and resumes sampling at the boat. Four Chromium tests exercised selection and reset at all supported viewport sizes. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-102/)

### Iteration 103 · weather inspection during GPS loss

The vessel weather inspector uses the helm’s existing fix freshness check. When position updates stop, the inspector clears the vessel reading and prompts for a chart point. Picking a point still works, and vessel readings resume after a fresh fix arrives. Four Chromium viewport checks exercised this sequence. Type checking, the production build and preview verification passed. [Screenshots](evidence/iteration-103/)

### Iteration 104 · consistent UTC on weather observations

Satellite imagery, lightning observation windows and strike replay use the same dated UTC clock as forecast frames. A regression in the Panama browser time zone checked a 00:05 UTC observation and a replay beginning the previous day at 23:50 UTC. Four Chromium viewport checks passed, along with type checking, production build and preview verification. [Screenshots](evidence/iteration-104/)

### Iteration 105 · dates in the point outlook

Each row in the 12-hour point forecast shows the UTC date and time. The regression spans 31 December and 1 January and checks the valid time on an unavailable frame as well as the surrounding readings. Four Chromium viewport checks passed, along with type checking, production build and preview verification. [Screenshots](evidence/iteration-105/)

### Iteration 106 · match pressure contours to the forecast run

Weather clears pressure contours when both feeds specify different issue times, even if their frames have the same valid time. Switching back to a matching forecast restores the overlay. The point inspector and contour overlay share the run comparison. Four Chromium viewport checks passed along with type checking, production build and preview verification. [Screenshots](evidence/iteration-106/)

### Iteration 107 · field-specific forecast freshness

Weather and Passage use each field’s maximum model age when supplied and otherwise use the feed default. The regressions exercise wind exceeding its own limit and a passage with stale gust and wave forecasts. Eight Chromium viewport checks passed, along with type checking, the production build and preview verification. [Screenshots](evidence/iteration-107/)

### Iteration 108 · distinguish stale overlay and point readings

Pressure contours dim and carry a stale-run label when the pressure layer exceeds its freshness limit. Supporting point readings use their individual limits too. The regression supplies current wind and stale pressure from the same issue and verifies the distinct labels. Four Chromium viewport checks passed along with type checking, production build and preview verification. [Screenshots](evidence/iteration-108/)

### Iteration 109 · identify cached pressure contours

The pressure contour label identifies a frame recovered from local cache independently of the wind field and model freshness. Tests interrupt only the pressure feed, verify the cached label and reload the overlay after service returns. Four Chromium viewport checks passed along with type checking, production build and preview verification. [Screenshots](evidence/iteration-109/)

### Iteration 110 · label cached chart frames

The weather legend identifies a cached frame next to its valid time. Recovery tests verify the label during a simulated outage and its removal on receiving a network frame while feed metadata is still cached. Four Chromium viewport checks passed along with type checking, production build and preview verification. [Screenshots](evidence/iteration-110/)

### Iteration 111 · identify historical forecast sources on the chart

The chart legend labels a replayed forecast as archived and includes the source saved with its frame. The offline regression checked selection of the model available at the replay cursor, its source label and legend removal outside the archive window. Four Chromium viewport checks passed along with type checking, production build and preview verification. [Screenshots](evidence/iteration-111/)

### Iteration 112 · archived forecast coverage at the recorded position

When a saved forecast covers the selected hour but has no value at the recorded fix, replay explains the missing reading and keeps the available grid on the chart. The offline test moved the fix outside the grid, checked that the previous point reading cleared and verified that replay made no additional weather requests. Four Chromium viewport checks passed, along with type checking, the production build and the preview check. [Screenshots](evidence/iteration-112/)

### Iteration 113 · recover a missing history connection

Replay distinguishes a successful search with no recorded fix from an unavailable Signal K history service. Retry repeats the search at the selected time. A matching local recording still works during an outage. With no matching fix, the chart can display the archived field while the point reading stays empty. The regression restores the provider and verifies that the reading returns without another weather request. Twelve Chromium checks passed across four viewport sizes, along with type checking, the production build and the preview check. [Screenshots](evidence/iteration-113/)

### Iteration 114 · archived wind and current bearings

Replay shows wind origin and current set in degrees true when a saved forecast has vector data at the recorded position. Entering history retains the field displayed by Weather, including a field automatically selected when the preferred field is unavailable. Eight offline replay checks passed across the desktop, iPad landscape, iPad portrait and phone Chromium layouts. The checks cover both bearing conventions, loss of position coverage and recovery after a failed history request. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-114/)

### Iteration 115 · nearest recorded fix at the replay cursor

When more than one recorded fix falls within five seconds of the cursor, replay uses the closest timestamp. An exact tie selects the earlier fix. Position and instrument readings come from that same sample. The regression exercised a fix four seconds before the cursor and one second after it, then checked the tie case. Four Chromium viewport checks, type checking, the production build and preview verification passed. [Screenshots](evidence/iteration-115/)

### Iteration 116 · replay distance and duration to the selected fix

The history panel reports distance and elapsed time from the first displayed track point through the selected fix. A replay with ten more minutes of recorded positions after the cursor shows 2.39 nm and 20 minutes at the cursor. The saved-trip browser still reports the entire trip. Eight Chromium checks passed across desktop, both iPad orientations and phone. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-116/)

### Iteration 117 · recorded instrument trends

Scrubbing history shows two-hour trend plots for recorded true and apparent wind speeds, speed over ground and depth below keel. Each plot ends at the selected fix and breaks across missing readings or skipped sample intervals. Live and recorded views share the plot renderer. Twelve trend checks and four replay checks passed in Chromium across desktop, both iPad orientations and phone. Type checking, the production build and preview verification passed. [Screenshots](evidence/iteration-117/)

### Iteration 118 · minimum recorded depth in the preceding hour

History shows the shallowest recorded depth below keel in the hour ending at the selected fix. Earlier readings across a recording gap can contribute to the minimum, while the plotted track stays split at the gap. The minimum uses finite readings, includes zero and shows a dash for an empty window. Eight focused Chromium checks passed across the four viewport profiles, including older and later soundings outside the window. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-118/)

### Iteration 119 · phone page navigation

Portrait phones up to 540 CSS pixels wide have bottom shortcuts for Chart, Passage, Weather, Traffic and More. More opens the page list and focuses the selected page. Returning to Weather using a shortcut resets its timeline to now. The traffic control retains the target count. Eight Chromium checks covered page navigation, chart expansion and live-feed reconnection across desktop, both iPad orientations and phone. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-119/)

### Iteration 120 · inspecting traffic at anchor

Selecting an AIS vessel in Anchor mode keeps the watch controls accessible. The phone Anchor shortcut returns from the traffic panel to the chart and focuses the watch. Eight simulator-backed Chromium tests passed across desktop, iPad landscape, iPad portrait and phone. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-120/)

### Iteration 121 · UTC dates on the weather and history timeline

Calendar days divide the 72-hour axis at UTC midnight and retain their positions while the cursor moves. Short portions of an edge day retain their width and omit their label. Tests cover the December–January rollover, forecast and recorded scrubbing, and phone navigation. Twelve Chromium checks passed across four viewport profiles. Type checking and the production build passed, and the preview served the current build. [Screenshots](evidence/iteration-121/)

### Iteration 122 · distance to the anchor watch boundary

Circular watches display the remaining distance to the boundary, changing to “Outside by” after a crossing. The reading clears during loss of position, connection or current distance. Custom zones omit the circular calculation. Regression fixtures place the vessel at 23, 45 and 51.5 metres from an anchor with a 45-metre radius. Twelve Chromium checks passed across the four layouts, including provider commands and GPS loss. Type checking and production build passed. The running preview served the current build. [Screenshots](evidence/iteration-122/)

### Iteration 123 · elapsed watch time and swing used

The watch band reports elapsed hours and minutes from the provider’s drop timestamp. Circular zones also show the percentage of radius used, including values above 100% outside the boundary. Coverage includes an invalid timestamp, a custom zone, and 51%, 100% and 114% readings. All twelve Chromium checks on the four viewport profiles passed. Type checking and the production build passed, and the preview served the current build. [Screenshots](evidence/iteration-123/)

### Iteration 124 · true bearing from the bow to the anchor

The anchor band displays the provider’s true bearing to the anchor in degrees, using the same three-digit format as the next waypoint. A stale bearing clears independently of distance. Tests cover 049° T, rounding through north to 000° T, and a stale bearing during an active watch. Sixteen Chromium checks passed across four viewport profiles, including the existing waypoint bearing checks. Type checking and the production build passed, and the preview served that build. [Screenshots](evidence/iteration-124/)

### Iteration 125 · cancelling radius edits and replacing an active watch

Cancel restores the saved radius immediately. A provider update that replaces the watch or changes its circular radius dismisses pending edits and disarm confirmations. The radius field is locked while a command is in flight, and confirmation compares the server response with the submitted value. Twelve simulator-backed Chromium checks passed across all four layouts. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-125/)

### Iteration 126 · last known vessel position during GPS loss

The chart retains the last valid fix for the current vessel and marks it with a dimmed crosshair and its age while live positioning is unavailable. The live arrow returns on recovery. Anchor-watch distance and boundary readings clear during the outage. Eight Chromium checks across all four viewport profiles covered explicit GPS loss, recovery and live-feed reconnection. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-126/)

### Iteration 127 · recentering on the last known fix

The chart’s center control uses the displayed vessel marker. During a GPS outage it identifies the target as the last known position and preserves the fix-age label. A simulator-backed test pans the chart during the outage, recenters by mouse or touch, checks the crosshair’s screen coordinates, and restores GPS. Eight Chromium checks across four viewport profiles passed, as did type checking, production build and preview verification. [Screenshots](evidence/iteration-127/)

### Iteration 128 · chart warning for a circular watch crossing

The anchor watch band and chart share the measured boundary margin. The chart highlights a crossed circle in red and labels the anchor with the distance outside. The label clears when the vessel returns inside or its GPS fix becomes unavailable. Three simulator-backed scenarios passed across all four Chromium viewport profiles, including provider commands, a measured crossing and GPS loss. Type checking and production build passed. The running preview served the current build. [Screenshots](evidence/iteration-128/)

### Iteration 129 · polygon and sector anchor watches

The chart renders the anchor provider’s polygon vertices and clockwise sector limits, and entering Anchor mode fits the boundary. Only circular watches display radius-based margins. Twelve Chromium checks passed across the desktop, iPad landscape, iPad portrait and phone profiles. A geometry regression check covered true north, longitude continuity at the date line, ring closure and incomplete input. Type checking and the production build passed, and the simulator preview served that build. Reviewed both shapes across all four layouts. [Screenshots](evidence/iteration-129/)

### Iteration 130 · anchor distance timestamp validation

Distance and bearing use the same ten-second freshness window and two-second tolerance for clock skew. When only the distance becomes unavailable, the armed watch says so and clears the distance, swing percentage, boundary margin and measured crossing label. A fresh sample restores the readings. Tests cycled through a 60-second future timestamp and a 30-second stale timestamp between fresh crossings. The final build passed eight Chromium checks covering the timestamp transitions and GPS loss and recovery across four layouts. Type checking and production preview verification passed. [Screenshots](evidence/iteration-130/)

### Iteration 131 · departure wind on the passage profile

The wind profile samples the route origin at the selected departure time and each leg endpoint at its ETA. Departure wind and gust values appear above the chart. Uncovered arrivals leave gaps, and leg-arrival peaks still use the endpoint samples alone. Eight Chromium checks passed across desktop, both iPad orientations and phone, including missing gusts, partial time coverage, departure changes and forecast frame reuse. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-131/)

### Iteration 132 · forecast wind direction along the passage

Departure and leg arrival forecasts use the eastward and northward wind components from the same cell and frame as wind speed. The planner displays the meteorological direction in degrees true when available. Scalar feeds retain their speed reading. Eight Chromium checks across the desktop, both iPad orientations and phone covered a westerly wind, scalar forecasts, missing coverage and reuse of forecast frames. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-132/)

### Iteration 133 · chart preview of waypoint coordinate edits

Typed coordinates and chart picks now update the same draft position. A valid pair moves the chart marker immediately, an invalid pair clears it, and Cancel restores the selected saved point. Eight Chromium checks across four layouts covered coordinate entry, chart placement, cancellation, saving, GPX export and active-destination protection. Type checking, production build and simulator preview verification passed. [Screenshots](evidence/iteration-133/)

### Iteration 134 · label the historical fix on the chart

Scrubbing into recorded time displays the matched fix’s UTC date, time and available speed at its chart position. The timestamp formatter is shared with the recorded instrument panel. Returning to live clears the historical label. Eight Chromium scenarios across desktop, iPad landscape and portrait, and phone covered server history selection, return to live and saved-track replay. Production build, type checking and simulator preview verification passed. [Screenshots](evidence/iteration-134/)

### Iteration 135 · recorded tracks across the date line

Historical replay and speed-coloured saved tracks now share longitude wrapping. A replay line follows the short crossing in either direction, keeps its solid and dashed portions joined at the selected fix, and leaves gaps between disconnected samples. The original recorded coordinates remain available for export. Twenty targeted Chromium checks passed across desktop, iPad landscape and portrait, and phone, including a 3.84 nm replay crossing. Type checking, production build and simulator preview verification passed. [Screenshots](evidence/iteration-135/)

### Iteration 136 · plan a route from a recorded track

History can open a continuous recorded segment as a new route draft. The planner preserves fix order, skips consecutive duplicate positions, frames the segment, and computes leg estimates using the selected planning speed. The user can keep or replace an existing draft. Saving writes a new Signal K route. The regression scenario verified the saved coordinates and retained recording against the simulator on all four viewports. The track-management run passed eight checks, and a second run passed twelve checks covering conversion, passage editing and route persistence. Type checking, the production build and the simulator preview check passed. [Screenshots](evidence/iteration-136/)

### Iteration 137 · browse long route drafts

The planner displays up to 12 waypoint rows at once. The range selector jumps directly to any group, and the editor follows the selected point when it moves between groups. The full route geometry supplies the chart, distance and passage estimates. A 361-point draft exercised browsing to the end, reordering across a boundary, clearing selection when browsing, removing the last point and undoing removal. Twelve focused Chromium checks passed across desktop, iPad landscape and portrait, and phone. Type checking, the production build and simulator preview verification passed. [Screenshots](evidence/iteration-137/)

### Iteration 138 · radar observations on the historical timeline

With radar selected, scrubbing into history now offers a locally archived scan with source, observation time and reflectivity at the recorded fix. Replay chooses the latest visited scan at or before the cursor, applies that scan’s age limit and clears the overlay on a coverage gap. Twelve archive checks covering wind, current and radar passed across four Chromium layouts. Four live-radar checks also passed after pinning their sampled chart position so advancing the clock tests scan expiry independently of GPS freshness. The type check, production build and simulator preview check passed. [Screenshots](evidence/iteration-138/)

### Iteration 139 · lightning observations on the historical timeline

Scrubbing back from Weather retains the lightning selection and chooses the latest provider report within 15 minutes of the cursor. Reports show their UTC end time, can replay their detections, and clear when the time has no coverage. The preview simulator serves 97 reports spanning a day. The earliest, one-hour-old and latest reports were checked through the preview endpoint. All 20 focused Chromium checks passed across desktop, iPad landscape and portrait, and phone. Type checking and the production build passed. [Screenshots](evidence/iteration-139/)

### Iteration 140 · air temperature, sea temperature and cloud cover

The coastal simulator serves three additional forecast fields at three-hour intervals through 48 hours. The layer selector and chart legend share field names. All 51 new frames were fetched from the running preview and checked for grid size and value range. Sixteen focused Chromium checks passed across desktop, iPad landscape, iPad portrait and phone, including missing-feed handling, forecast scrubbing and chart scales. Type checking and the production build passed. [Screenshots](evidence/iteration-140/)

### Iteration 141 · plot a course to a saved waypoint

Waypoints can open a two-point route draft from the vessel's current fix to a saved mark. The action requires a fresh position and a nonzero leg. The existing draft confirmation and route editor are shared with recorded-track planning. Eight simulator-backed Chromium checks passed across the four layouts, covering draft replacement, keeping edits and saving the coordinates. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-141/)

### Iteration 142 · waypoint arrival settings

The waypoint panel labels a proposed arrival radius and retains it when a new-mark form is canceled. Changing the selected resource, including automatic selection after deletion, clears the proposal and its chart circle. A regression test reproduced the cancellation defect before the fix. All 12 focused Chromium waypoint checks passed across desktop, both iPad orientations and phone. Type checking and the production build passed, and the preview served the updated build. The WebKit browser download returned HTTP 403. [Screenshots](evidence/iteration-142/)

### Iteration 143 · drag waypoints into sailing order

The planner has a drag handle beside each route stop. Dropping onto a visible row places the waypoint at that ordinal and preserves the relative order of the other stops. Releasing outside the list cancels the drag. Undo and Redo treat a completed drag as one edit. The earlier and later controls still move points across list ranges. Twelve Chromium checks passed across the four layouts, followed by four expanded drag checks covering outside releases. The tablet and phone profiles exercised touch events. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-143/)

### Iteration 144 · reefing reference on the passage wind chart

The passage wind chart accepts an optional reefing wind speed in knots. Its dotted reference line and legend follow the entered value, and the scale expands if necessary. Clearing the field removes the reference. Clearing a proposed waypoint radius also restores the course-default option. Eight simulator-backed Chromium checks passed across desktop, both iPad orientations and phone. Type checking, the production build and preview verification passed. [Screenshots](evidence/iteration-144/)

### Iteration 145 · first passage sample reaching the reefing reference

The passage wind chart identifies the first available departure or leg-arrival sample where forecast wind or gust reaches the selected threshold. It names the waypoint and reports each qualifying reading. Missing samples are taken into account when reporting coverage. A controlled forecast verified a gust reaching the threshold exactly on leg one, both readings reaching a lower reference at departure, a complete below-reference passage and an unavailable gust field. The scenario passed on all four Chromium layouts. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-145/)

### Iteration 146 · selected route point on the chart

Selecting a point in Plan shows its ordinal and any matching saved waypoint name above the chart symbol. The label shows Start for the first point and incoming distance and true bearing for subsequent points. A zero-length leg omits the bearing. Twelve Chromium checks passed across desktop, both iPad orientations and phone, covering chart and list selection, named waypoint placement, undo, switching workspaces and selecting a crossing leg. Type checking, the production build and preview verification passed. [Screenshots](evidence/iteration-146/)

### Iteration 147 · consistent leg bearings

Plan, Passage, waypoint details and the chart ruler now show rounded north as 000°T and omit the bearing for coincident points. Navigation tests also cover equivalent date-line and polar coordinates and an eastbound date-line crossing. Sixteen focused Chromium checks passed across desktop, both iPad orientations and phone, plus the coordinate regression. Type checking, the production build and preview verification passed. [Screenshots](evidence/iteration-147/)

### Iteration 148 · AIS destination and arrival time

Selecting an AIS contact shows the reported destination and UTC arrival date and time. The two readings update independently from Signal K. Clearing a report clears its display. The regression scenario covers a UTC date rollover and clearing the report while the vessel remains selected. All 32 AIS Chromium checks passed across desktop, iPad landscape, iPad portrait and phone. Type checking and production build passed. [Screenshots](evidence/iteration-148/)

### Iteration 149 · AIS navigation status, turning and contact centering

Traffic shows a vessel’s reported navigation status and its measured rate of turn in degrees per minute, with the direction spelled out. Each field uses its own report time and clears on expiry or withdrawal. Center on contact preserves chart zoom and suspends own-vessel following. For a stale contact, the button explicitly identifies the last reported position. All 32 AIS checks passed across the four Chromium layouts. Another 12 checks exercised the shared chart centering behavior through traffic, notes and waypoints. Type checking, production build and preview verification passed. [Screenshots](evidence/iteration-149/)

### Iteration 150 · reported AIS dimensions

Traffic displays a contact’s length overall, beam and current draft in metres when Signal K supplies positive finite measurements. The crossing simulator fixture includes a distinct maximum draft to exercise selection of the current draft. Missing and invalid measurements are covered by a regression test. All 36 AIS checks passed across the four Chromium layouts. Type checking, production build and preview index verification passed. [Screenshots](evidence/iteration-150/)

### Iteration 151 · live AIS preview

The crossing simulator now supplies navigation status, rate of turn, destination and a UTC ETA for each eight-minute crossing. The preview on port 5174 was checked directly with Chromium at all four viewport sizes. Its route and waypoint catalogues were empty before and after the update. Four isolated simulator acceptance checks also passed. [Live preview screenshots](evidence/iteration-151/)

### Iteration 152 · copy an AIS vessel identifier

Traffic provides Copy MMSI for the selected contact when a nine-digit identifier is available. A successful write is announced. When browser clipboard access fails, a read-only field selects all nine digits for manual copying. The live preview was verified by reading back the identifier from the browser clipboard. All 40 AIS checks passed across desktop, both iPad orientations and phone. The copy workflow passed on each layout after the final styling update. Type checking and production build passed. [Screenshots](evidence/iteration-152/)

### Iteration 153 · browse nearby AIS contacts

Previous contact and Next contact follow the selected sort order. The inspector shows the current ordinal, disables the control at each end and hides the navigation group for a single contact. All 40 Chromium traffic checks passed across desktop, iPad landscape, iPad portrait and phone. Four additional runs checked stepping through contacts after sorting by current range. Type checking, production build and preview verification passed. The standard preview fixture reports one contact. The two-contact scenario is pictured in the [screenshots](evidence/iteration-153/).

### Iteration 154 · two contacts in the live preview

The live simulator on port 5174 includes a moored harbour launch and the moving crossing vessel. Desktop, both iPad orientations and phone Chromium profiles opened Traffic, sorted by range, advanced to the second contact and inspected the launch’s reported status. The preview’s route and waypoint catalogues matched their snapshots after the simulator restart. The default single-contact fixture passed four separate acceptance checks. [Live preview screenshots](evidence/iteration-154/)

### Iteration 155 · identify the selected vessel on the chart

Selecting an AIS contact outlines its chart marker and labels it with the vessel name. The label follows selection changes, flags a stale fix and clears when the inspector closes. All 40 traffic checks passed across four Chromium layouts. Type checking and the production build passed. [Live preview screenshots](evidence/iteration-155/)

### Iteration 156 · UTC hours on the weather and history timeline

The shared timeline marks UTC hours at six-hour intervals above the date labels. The ticks use the cursor's reference instant while scrubbing. The timeline regression passed on desktop, iPad landscape, iPad portrait and phone Chromium profiles. Type checking and the production build passed. [Screenshots](evidence/iteration-156/)

### Iteration 157 · show forecast age at the picked point

A point reading from an expired model run shows its UTC issue time beside the value. The next-12-hours disclosure carries the same stale status while the user inspects later frames. The forecast clock regression passed across desktop, both iPad orientations and phone in Chromium. Type checking and the production build passed. [Screenshots](evidence/iteration-157/)

### Iteration 158 · diagnose GPS loss from the anchor watch

The armed watch exposes Check GPS when its current fix is unavailable. The disclosure shows connection status, last valid coordinates and their age, and the latest available satellite count. The live simulator test interrupted position updates and verified recovery across all four Chromium layouts. Type checking and the production build passed. [GPS-loss screenshots](evidence/iteration-158/)

### Iteration 159 · vessel reconnect and climate instruments

When the Signal K self identifier changes, the helm clears the previous vessel's position, instrument samples and AIS contacts. The reconnect test checks the first valid fix, out-of-order updates and future timestamps. Climate sensors appear in the rail and recorded history when available, with Kelvin converted to Celsius and relative humidity converted to percent. The helm suite passed 16 checks in Chromium. Climate and recorded-history checks passed across the four layouts, including the recorded water temperature assertion. Type checking and the production build passed. The climate screenshots use injected Signal K sensor readings. [Screenshots](evidence/iteration-159/)

### Iteration 160 · climate in the live simulator

The bench plugin publishes air temperature, water temperature and outside relative humidity through Signal K. The instrument rail and recorded history prefer the current humidity path and can read earlier sensor data. The 12 final unit, live-climate and recorded-history checks passed on all four Chromium profiles. Type checking and production build passed. Fresh browser sessions read all three values from the live preview at port 5174 with no horizontal overflow. Route and waypoint catalogues matched their pre-restart snapshots. [Live preview screenshots](evidence/iteration-160/)

### Iteration 161 · two-row portrait instrument strip

Phone and portrait iPad start with eight navigation readings in two rows. The Sensors button switches the strip to heading, wave height and climate. Desktop and landscape iPad show the grouped rail. Four Chromium profiles passed the instrument check, including touch switching and retaining the selected page across rotation on the two portrait layouts. Type checking and production build passed. [Screenshots](evidence/iteration-161/)

### Iteration 162 · battery charge and solar controllers

House power shows battery charge and the reported watts for each solar controller. The portrait strip exposes these readings on Sensors. The power test exercises two controllers, zero output and an invalid battery percentage. It passed across all four Chromium layouts after the final grouping change. Type checking and production build passed. Separate live preview checks verified a simulated 100% charge, 108 W deck controller, and preserved route and waypoint catalogues. [Live preview screenshots](evidence/iteration-162/)

### Iteration 163 · apparent wind angle

The Wind group and portrait Sensors strip show apparent wind angle relative to the bow. Readings directly ahead or astern omit the side. Four Chromium profiles passed signed-angle, boundary and out-of-range checks. The production build and type checks passed. The live preview reported starboard wind on all four profiles without horizontal overflow. [Screenshots](evidence/iteration-163/)

### Iteration 164 · true wind direction

The Wind group and portrait Sensors strip display the direction the wind comes from, in degrees true, alongside a north-up compass. A missing direction clears the arrow. Four Chromium profiles passed checks for east, north across the 360° boundary and missing readings. Type checking and the production build passed. Separate live preview checks used simulator wind readings on all four layouts. [Screenshots](evidence/iteration-164/)

### Iteration 165 · course, heading and wind direction trends

The instrument rail and recorded history plot course over ground, true heading and true wind direction. Successive bearings use the shortest turn through north, with gaps preserved for missing readings. All 20 trend checks and four compass checks passed across the Chromium profiles. Type checking and the production build passed. Live preview checks confirmed the course trend on desktop, iPad in both orientations and phone. [Screenshots](evidence/iteration-165/)

### Iteration 166 · recorded solar output

History looks up solar controller paths for the selected vessel and time range before requesting instrument values. Standard readings remain available when the path catalogue is missing. All four responsive Chromium tests passed with a history API fixture that exercises a stopped controller, duplicate paths and a missing catalogue. Type checking and the production build passed. The running preview served the updated build and reported an empty server history provider registry. [Screenshots](evidence/iteration-166/)

### Iteration 167 · saved trip instrument playback

Selecting a fix in a locally saved trip displays its preceding instrument trends and the shallowest depth below keel recorded in that trip during the preceding hour. The cursor test checks a later shallow sounding, stepping backward, and a recording gap on all four Chromium layouts. Type checking and the production build passed. Separate live preview checks recorded simulator fixes and verified the 8.2 m minimum and depth trend across all four layouts. [Screenshots](evidence/iteration-167/)

### Iteration 168 · live depth minimum

The depth card shows the minimum depth below keel observed in the past 30 minutes of the current session. A brief shallow reading counts even when a higher reading arrives in the same Signal K message. The minimum expires as time advances and clears on a change of vessel. Type checking and the production build passed. All depth and reconnection checks passed in the 40-check Chromium run. One phone chart-pan assertion missed its displacement threshold, then passed twice on isolated reruns. Live preview checks confirmed 8.2 m on all four layouts. [Screenshots](evidence/iteration-168/)

### Iteration 169 · uninterrupted chart panning

A phone drag reproduced the displacement failure when an incoming sounding temporarily hid the depth minimum between display clock ticks. Keeping accepted soundings visible stopped the chart height from oscillating. MapLibre handles changes to its container dimensions through its own observer. The Chromium harness pans the exposed map canvas with mouse or single-finger input and checks the vessel against the current chart centre. The final suite passed 15 checks with one desktop-only skip for the touch rotation test. Type checking and the production build passed. The live simulator passed five successive phone drags and recenter actions plus checks on both iPad layouts and desktop. [Screenshots](evidence/iteration-169/)

### Iteration 170 · AIS transponder class and unavailable motion

The AIS inspector shows the class reported by Signal K. The chart gives moving Class A and B contacts distinct bow shapes while preserving the same selection target. Negative speeds and directions outside the AIS true-bearing range are discarded independently. A valid northbound course remains usable if only the heading is unavailable.

All 44 Chromium traffic checks passed across desktop, iPad landscape, iPad portrait and phone. Four additional checks exercised the simulator’s Class A report through the real Signal K subscription. The WebSocket regression covers a Class B report, unavailable course and heading codes, and recovery when valid motion returns. Class and missing-motion screenshots are in evidence/iteration-170. Physical-device Safari remains unverified.

### Iteration 171 · AIS position source and motion report age

The selected contact shows the Signal K source of its accepted position fix. The inspector prefers the source identifier and falls back to the sender’s label. An update to the contact name leaves the fix attribution intact. A newer fix without a source clears it. Speed and course age independently, and an expired reading shows how many minutes have passed since its report.

All 44 Chromium traffic checks passed. Eight additional checks covered mixed sources and reconnecting to another vessel. On the live preview, all four viewport sizes showed the crossing vessel’s position from paloma-test-sensors. [Screenshots](evidence/iteration-171/)

### Iteration 172 · closest-approach availability

Traffic identifies the vessel and missing input when closest approach cannot be calculated. Fresh positions still provide range and bearing during a course outage. A vessel reporting zero speed needs no course for the calculation. If relative speed is too low to determine a time of closest approach, the inspector identifies that condition.

All 52 Chromium traffic checks and four GPS-loss checks passed across desktop, iPad landscape, iPad portrait and phone. The end-to-end regression removes the own-vessel course from the incoming stream, checks range and the unavailable prediction, restores the live course and verifies that the estimate returns. The production preview serves the updated build. [Screenshots](evidence/iteration-172/)

### Iteration 173 · weather and history playback transitions

The shared timeline keeps the instant at which the operator left Now as the reference for subsequent forecast and recorded selections. Going back to Now releases that reference. Opening saved tracks or explicitly changing pages stops timeline playback. The live vessel continues receiving telemetry while the timeline is scrubbed.

Both new desktop scenarios reproduced the faults before the fixes. The timeline suite then passed 39 Chromium checks across desktop, iPad landscape, iPad portrait and phone, with the touch-only desktop case skipped. On all four live-preview layouts, opening saved tracks during playback kept History open at Now with Play available. [Screenshots](evidence/iteration-173/)

### Iteration 174 · accessible timeline cursor

Scrubbing identifies History or Forecast, including the selected UTC calendar year. The slider exposes the absolute UTC timestamp and relative hour together in its accessible value. The touch target is 44 CSS pixels high on coarse-pointer layouts. The new-year regression checks keyboard travel across recorded time, Now and forecast time.

Eleven keyboard, pointer and touch timeline checks passed across the four Chromium viewports. The desktop profile skipped the touch-only case. The live preview exposed the expected date and hour on all four layouts. [Screenshots](evidence/iteration-174/)

### Iteration 175 · installable dashboard and offline startup

The production build includes a scoped web app manifest, home-screen icons and a service worker. After one connected visit, the dashboard can reopen offline. The worker caches the public application shell. Telemetry and command requests continue to use the network.

The installed Signal K webapp passed offline reload and reconnection checks at its package URL. Four Chromium viewport checks passed on the production preview. [Screenshots](evidence/iteration-175/)

### Iteration 176 · estimated house charge at sunrise

Energy shows the overnight estimate, its sunrise time in UTC and the signed current used. It requires a fresh position, fresh charge and current readings, and a positive reported capacity. It handles daylight, polar night and discharge beyond the remaining capacity.

All eight projection and interface checks passed across the four Chromium profiles. The screenshots use a controlled 100 Ah bank at 80% charge drawing 5 A at midnight. [Screenshots](evidence/iteration-176/)

### Iteration 177 · portable test reviews

The review command packages the Playwright HTML report and its attachments into one compressed archive. Browser failures automatically capture a screenshot alongside the retained trace. An isolated live-preview run passed eight Energy checks, and all four screenshot hashes matched their extracted report attachments. A deliberately failing browser check confirmed that the archive retained its screenshot and trace and that the review command preserved the failure exit status. [Energy review](evidence/iteration-177/energy-review.tar.gz)

### Iteration 178 · local vessel alert preferences

Vessel → Alerts can show all reports, warnings and higher, or alarms and emergencies. The severity selection persists on this device and reports the visible and total active counts when reports are filtered. The selection controls this list only.

The persistence, thresholds, active count and return to all reports passed on all four Chromium layouts. Strict checking and the production build passed. [Screenshots](evidence/iteration-178/)

### Iteration 179 · vessel-side energy history

Energy offers the local recording and a Signal K history provider as sources for the 24-hour graph. The provider request asks for minute samples of the selected electrical path without requiring a navigation fix. Gaps, missing channels and failed requests are shown explicitly. The local-history test now isolates its seeded charge values from live shunt readings.

Eight local and server-history checks passed across the four Chromium viewports, using controlled server responses for unordered samples, zero readings, missing values and provider recovery. Strict checking and the production build passed. [Screenshots](evidence/iteration-179/)

### Iteration 180 · standard battery capacities

Energy reads the Signal K schema’s measured and nominal battery energy capacities in joules. The sunrise calculation converts energy to charge using fresh measured voltage and shows the voltage and net current used. Shunts that explicitly report charge capacity in coulombs can supply it directly. Standard battery paths also retain their schema units when inline metadata is absent.

All eight sunrise checks passed across four Chromium profiles, including equivalent joule and coulomb inputs, stale voltage, percentage bounds and the displayed standard capacity in kWh. Strict checking and the production build passed. [Screenshots](evidence/iteration-180/)

### Iteration 181 · house-bank charging state and endurance

Energy shows charging, discharging or idle from the fresh signed shunt measurement. During discharge it shows the provider’s reported time to the discharge limit in hours and minutes. Missing or stale current clears both readings. Shunt readings and the sunrise estimate share the same unit and freshness validation.

All twelve Energy checks passed across the four Chromium profiles. The integration test cycles the shunt through discharge, charge, zero and stale input. The production package reopened offline and reconnected on the isolated Signal K server. [Screenshots](evidence/iteration-181/)

### Iteration 182 · animated forecast wind

The Weather chart draws moving trails from the selected wind frame’s east and north components. Trails follow chart bearing, skip missing and calm cells, and resize with the viewport. Their density and refresh rate are capped. Reduced motion and hidden tabs pause the animation, and stale wind or a change of field clears it. The Wind trails and Direction arrows controls are independent.

Four Chromium checks sampled changing canvas pixels and exercised reduced motion, field selection, the operator toggle and stale data. Strict checking and installed-package verification passed. [Screenshots](evidence/iteration-182/)

### Iteration 183 · chart tools keep control of the tap

The 580-case baseline exposed three phone weather checks in which a moving AIS target intercepted a chart tap and opened Traffic. Targets now pass taps through while inspecting weather, measuring, browsing recorded tracks or placing marks. Chart notes also pass measurement taps through. Normal chart inspection returns when the tool closes.

All sixteen targeted forecast, radar, GPS-loss and overlapping-contact scenarios passed across the four Chromium layouts. Eight chart-note checks passed, including placing a measurement over a note and reopening the note after closing the tool. Type checking and installed-package verification passed. [Screenshots](evidence/iteration-183/)

The full pre-change Chromium baseline completed with 575 passes, two desktop skips for touch-only scenarios and three phone failures. The three failures all involved weather taps over AIS. Rebuilding the updated dashboard and running the harness with `--last-failed` passed all three on the isolated simulator. The expanded suite now contains 612 cases.

### Iteration 184 · solar array and controller readings

The vessel profile uses panelPower for individual controllers and separate Venus readings for the complete array. The rail and history catalogue now recognise both controller power paths. Energy shows fresh reported array watts and amps and converts controller yields from joules to kWh when inline units are absent. Explicit source units take precedence.

Eight targeted Chromium checks passed on desktop, landscape and portrait iPad, and phone. The Energy scenario reports 108 W for the array and 40 W for the available controller and exercises both positive and zero daily yields. Type checking and the installed-package offline/reconnect verification passed. [Screenshots](evidence/iteration-184/)

### Iteration 185 · instrument sample age and source

Each fresh rail reading shows seconds since its Signal K timestamp. When an update identifies its source, expanding the status reveals that source on desktop and touch layouts. Four Chromium checks covered stale, four-second-old and current readings and opened the sounder source disclosure. Strict checking passed. [Screenshots](evidence/iteration-185/)

A phone run also exposed a brief preview outage while packaging rebuilt the served directory. Packaging now builds directly in a temporary staging directory. The installed dashboard passed offline startup and reconnection. All 104 requests to the preview succeeded during the packaging rehearsal, and its index file retained its modification time.

### Iteration 186 · independent anchor depth and telemetry recovery

The persistent watch band shows live depth below keel while GPS is unavailable. An invalid or expired depth reading clears the value independently of the fix. The stream reader skips malformed messages and individual malformed updates or fields, continues processing valid siblings and honours explicit nulls from instruments.

Four GPS-loss integration checks passed against an isolated simulator. Four focused watch checks verified a missing fix, unavailable depth, zero depth and sounder recovery. Eight instrument age and malformed-stream checks passed on the four Chromium layouts. Strict checking and installed-package offline/reconnect verification passed. [Screenshots](evidence/iteration-186/)

### Iteration 187 · consistent build and tests during review

Review runs now copy the working application, tests, configuration and simulator scenario before the build starts. Playwright workers for later devices read that same copy. Installed dependencies are shared. The review simulator and preview use separate ports from the regular suite. The review directory retains the tested source, screenshots, report and archive.

The instrument-age review passed on all four Chromium layouts alongside the older full suite. Strict checking passed.

### Iteration 188 · house bank measurements

The House bank summary displays fresh measured voltage, signed power and temperature when present. The Energy sensor list recognises battery watts, kelvin and consumed charge in coulombs when the source omits inline units. A reported unit overrides the fallback.

Four Chromium checks covered negative power, kelvin conversion, signed amp-hours and a sensor already reporting Celsius. Strict checking and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-188/)

### Iteration 189 · watermaker and generator measurements

Vessel systems labels water production, fuel consumption, hours run and equipment state. Watermaker and generator sessions show their reported state and amount in litres; the raw session object remains available in the fields disclosure. Electrical generator readings and pump switch states also appear when present. Sensors retains the original searchable paths and sources.

Eight Chromium checks passed across the four layouts, covering equipment readouts, zero fuel use, an off pump, session details and sensor search. Strict checking and installed-package offline/reconnect verification passed. [Screenshots](evidence/iteration-189/)

### Iteration 190 · short chart distances and ruler gestures

The chart ruler, route legs and next-waypoint card show metres for positive distances under 0.01 nautical miles, including a sub-metre indication. Coincident points still have no bearing. The active ruler reserves double taps for placing points, so tapping two nearby positions leaves the chart at its chosen zoom.

All 12 targeted Chromium cases passed across desktop, iPad landscape, iPad portrait and phone, including a desktop rerun after the chart exceeded the initial five-second startup wait. The initial portrait and phone cases reproduced the double-tap conflict. Both passed after the gesture change. Strict checks and installed-package offline/reconnect verification passed. [Screenshots](evidence/iteration-190/)

### Iteration 191 · traceable screenshot reports

Each review records its Git revision, whether its inputs contain uncommitted changes and a SHA-256 digest of the copied files. The HTML report shows these values and the archive includes them in source.json. Both clean and modified snapshots were verified. Chart startup checks across the browser suite now share a 25-second wait after concurrent runs exposed intermittent five-second startup timeouts.

The final compass review passed on desktop, landscape and portrait iPad, and phone under Chromium. The archive contains the four screenshots, the HTML results and the metadata for commit 5220664. Strict checks passed and Playwright discovered 644 cases. [Download the report](evidence/iteration-191/helm-review.tar.gz).

### Iteration 192 · AIS chart label

Selecting a live target displays its name, estimated closest point of approach and reported speed on the chart, as shown in the supplied underway chart. The contact list, inspector and label share the motion calculation and distance formatting. A stale position displays the contact name and stale-fix status. A missing own course while under way suppresses CPA until the course returns.

Eight Chromium scenarios passed across desktop, iPad landscape, iPad portrait and phone. The checks exercised stale fixes, a stationary target, missing motion and recovery after a fresh course report. Strict checks and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-192/)

### Iteration 193 · destination changes during confirmation

Waypoints cancels a pending clear when a live course update can no longer confirm the selected waypoint as the active destination. A status message explains the cancellation. If the original waypoint becomes active again, the operator must select Clear destination again. Confirmation also rechecks the provider immediately before issuing the request.

The older full review exposed the background-poll race. The regression now independently exercises a change before confirmation and one discovered by the final read. Neither scenario issued a clear command. Eight targeted Chromium checks passed across the four layouts, including marine unit and position validation. Strict checks and installed-package offline/reconnect passed. The pinned WebKit binary download still returned HTTP 403. [Screenshots](evidence/iteration-193/)

### Iteration 194 · pending route stops

Passage cancels a pending stop confirmation when the selected route loses its active status. If it becomes active again, stopping it requires a fresh request. The cancellation message appears below the controls. A subsequent confirmed stop still works for an active route with incomplete saved geometry.

All four Chromium layouts passed the route-change scenario with zero stop commands during cancellation and one after the fresh confirmation. Strict checks and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-194/)

### Iteration 195 · peak distance during anchor watch

The watch band retains the greatest fresh distance this dashboard has seen for the current anchor. A temporary loss of position preserves the peak. Reloading the dashboard, replacing the watch or moving the anchor clears it.

The regression exercised a 51.5 m excursion, a return inside the 45 m radius, stale and future-dated measurements, and a replacement watch. It passed on all four Chromium layouts. Strict checks and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-195/)

### Iteration 196 · recheck anchor before commands

Anchor Watch cancels a radius edit or disarm confirmation when the provider reports a replacement watch or a changed radius. A fresh provider read immediately before dispatch checks the displayed session, drop time, position and radius. A detected change returns the crew to the current watch without sending a command. The provider does not expose an atomic precondition for these requests, so a change between the final read and the command remains possible.

The replacement-watch regression passed in all four Chromium viewports and sent zero disarm commands. Strict type checks and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-196/)

### Iteration 197 · anchor distance history

Anchor mode adds a collapsible distance plot below the watch readings. It uses up to two hours of fresh provider measurements collected by this dashboard. The line breaks when a reading is unavailable and clears when the watch or anchor changes.

The masked-reading and replacement-watch checks passed in Chromium on desktop, both iPad orientations and phone. The installed app reopened offline and reconnected in the package rehearsal. [Screenshots](evidence/iteration-197/)

### Iteration 198 · automated accessibility checks

Playwright runs axe on the Sail chart in day and night display using the four standard viewports. The scan found two issues. The boat marker now exposes its position label as an image. The chart source control includes its visible caption in its accessible name, followed by the control’s purpose.

All eight scans passed after the fixes. The Playwright report retains the test output and screenshots for both themes. This verifies the Sail chart with automated rules. Manual screen-reader and focus-order reviews remain open. [Screenshots](evidence/iteration-198/)

### Iteration 199 · near the watch boundary

A circular watch shows an amber advisory when a fresh measurement reaches 80% of the radius. The red boundary alert still begins after crossing the radius. Custom zones and unavailable distance readings do not trigger the advisory.

The regression checked readings immediately below and at the advisory threshold, on the boundary, beyond it and during interrupted readings. The four Chromium layouts passed. The installed package reopened offline and reconnected. [Screenshots](evidence/iteration-199/)

### Iteration 200 · simultaneous reviews with independent simulators

A review slot from 0 through 3 selects an independent set of HTTP, TCP stream, and NMEA ports. Each invocation keeps its own snapshot, simulator data, screenshots and HTML report. The default ports are unchanged.

Desktop and phone passed the connected helm and reconnect scenario while their two review benches ran concurrently. An out-of-range slot failed during configuration before starting a server.

### Iteration 201 · ten-minute anchor drift

The anchor band reports net GPS displacement in knots once the current watch has collected ten minutes of consecutive fixes. A break of more than ten seconds between fixes starts a new window. A changed vessel or anchor and an unavailable position or watch clear the reading.

The calculation checks cover a stationary boat, a one-nautical-mile displacement across the date line, and stale or interrupted fixes. The browser checks verified the blank reading with insufficient data and during GPS loss across all four Chromium layouts. Strict types and the packaged offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-201/)

### Iteration 202 · readiness checks for chart and weather tests

GPS-loss and active-waypoint checks wait for the chart to render before inspecting markers. Forecast tests with a frozen browser clock select a chart position up front. Later simulator fixes can have timestamps beyond that clock and are independent of the point forecast being verified.

The selected reruns passed for desktop forecast pairing, iPad landscape GPS loss, iPad portrait radar expiry, and phone wind direction. The separate phone arrival-circle case passed. The broader review continues on its original snapshot.

### Iteration 203 · observed anchor swing

The Anchor chart shades the 10° sectors covered by fresh GPS fixes collected during the current watch. Each sector extends to the farthest recorded fix, clipped to the watch radius when the boundary is circular. GPS loss preserves the observed sectors. A replacement watch, a moved anchor, or a reload starts a fresh overlay.

The geometry check covers skipped sectors, the farthest fix, the radius limit and the date line. The browser checks cover successive fixes, GPS loss and watch replacement in all four Chromium viewports. Strict types and the installed package's offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-203/)

### Iteration 204 · steady camera while measuring

Measure pauses automatic camera following while leaving the vessel marker live. Completing a measurement or closing the tool preserves normal chart controls. Closing the tool restores automatic following when it was active beforehand.

A phone regression reproduced the unwanted recentering on the previous build. On the fixed build, a simulated GPS update moved the marker while the chart stayed steady between taps. The short eastbound measurement and the keyboard endpoint checks passed on all four Chromium layouts. [Screenshots](evidence/iteration-204/)

### Iteration 205 · blind anchor watch warning

An armed watch escalates visually after 45 seconds without a position fix or usable watch data. Losing Signal K escalates immediately. The band identifies the cause, withholds unavailable readings and stays visible after local acknowledgement. Recovery clears the acknowledgement for a subsequent incident.

The four Chromium profiles passed the position-loss, provider-outage, disconnect and acknowledgement checks. The installed app reopened offline and reconnected. This iteration covers the on-screen warning. [Screenshots](evidence/iteration-205/)

### Iteration 206 · browser anchor alarm

Browser sound is an explicit opt-in for the open tab. A near-boundary or drift advisory gives one chime. A boundary alarm pulses, and a blind watch starts with a double beep. Local acknowledgement stops the sound for up to ten minutes. A new incident can sound again. The sound controls open below the watch band without changing its height.

The four Chromium profiles passed native audio activation, mocked playback and acknowledgement, and the existing blind-watch transition checks. Strict types and the installed-package offline/reconnect rehearsal passed. Speaker output and background delivery on the physical helm remain open. [Screenshots](evidence/iteration-206/)

The full review at iteration 200 completed with 633 passed, 17 failed and two desktop touch-only skips. All failing scenarios passed in targeted reruns after correcting the forecast clock fixtures, waiting for a rendered chart before inspecting markers, and fixing camera movement during measurements. The remaining failures from the original run passed on rerun. A full run on the current build is still needed.

### Iteration 207 · rode, scope and radius estimate

Anchor mode can calculate scope from rode paid out and the measured vertical distance from the seabed to the bow roller. The estimate adds 10% of the horizontal reach and a user-entered GPS allowance, then rounds up to a metre. The crew can transfer it to the radius field while keeping the existing provider confirmation flow.

All four Chromium profiles passed the calculation and form-transfer checks. The fixture recorded zero arm commands after applying the estimate. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-207/)

### Iteration 208 · scope and sound compatibility

The scope fixture now covers an existing watch as well as the arm form. Filling the estimate opens the radius editor and sends no provider command. The scope and browser sound checks passed together on desktop, iPad in both orientations, and phone. The tested app assets matched the served preview.

### Iteration 209 · anchor watch notifications and vibration

Browser alerts can request device notification permission and use vibration where available. Boundary and blind-watch incidents each notify once per incident. Local acknowledgement, watch recovery and switching device alerts off dismiss or cancel the current notification and vibration. Tapping a notification opens the installed helm or focuses its existing window.

Twenty targeted checks passed across the four Chromium layouts. They cover opt-in, permission denial, alert dismissal, audio compatibility and the service-worker window action. Strict types and the installed-package offline/reconnect rehearsal passed. Physical delivery remains to be checked on helm devices. [Screenshots](evidence/iteration-209/)

### Iteration 210 · hold to arm the anchor watch

Arming requires a deliberate 800 ms press with mouse, touch or keyboard. Releasing early, leaving the control or switching away cancels the hold. An assistive click opens an explicit confirmation. The radius must be a whole metre within the provider limits and the GPS fix must still be fresh at the time of the command.

The 24 anchor and scope checks passed in the four Chromium layouts. The browser tests verified that a short press sends no arm command and that a completed hold sends exactly one. The installed app reopened offline and reconnected. The tested assets matched the served preview. [Screenshots](evidence/iteration-210/)

### Iteration 211 · AIS alert limits

The traffic drawer and selected contact show Danger, Caution, Outside alert limits or Assessment unavailable. Choose Coastal, Inshore or At anchor. The selected limit is saved in the browser. Closest approach and time must both meet the selected threshold while under way. At anchor and below half a knot, fresh contacts are assessed by range. Default sorting puts danger first, then sorts by time to closest approach within each level.

All 64 AIS checks passed across the four Chromium profiles. The scripted crossing exercise compared Coastal danger with Inshore caution, verified persistence after a reload and withheld assessment when motion disappeared. Strict types and the installed-package reconnect check passed. [Screenshots](evidence/iteration-211/)

### Iteration 212 · isolated review transport ports

Review slots reserve separate TCP and NMEA 0183 listener ranges so the Signal K test server can run alongside the live preview simulator. The four connected-helm checks passed in a separate desktop review. Both simulator transports listened on the new ports during the review, and the live preview remained available.

### Iteration 213 · AIS chart alerts and toolbar count

The chart, drawer and toolbar share one assessment per contact. Danger uses a solid ring and caution a dashed ring around the corresponding chart marker. The Traffic button counts current danger and caution contacts. Its accessible name includes both counts, and the affected marker identifies its alert level.

All 68 traffic and navigation checks passed across the four Chromium layouts. The review switched presets, checked that the badge and ring agreed with the drawer, and verified that the warning cleared as motion went unavailable. The installed package reopened offline and reconnected. The tested assets matched the live preview. [Screenshots](evidence/iteration-213/)

### Iteration 214 · projected AIS crossings

Closest approach and projected course crossings use the same east and north motion components. The inspector describes a nearby crossing as ahead or astern and estimates when it occurs. A crossing within 0.5 nautical miles ahead and inside the preset’s caution window raises the encounter one level. Crossings astern and parallel or opening tracks do not raise a level.

Twenty targeted checks passed across the four Chromium profiles, including direct geometry cases and a simulated crossing through the chart and inspector. Strict types and the installed-package offline/reconnect rehearsal passed. The verified app is on the live preview. The full Chromium review is running on the same application build. [Screenshots](evidence/iteration-214/)

### Iteration 215 · compact phone traffic badge

The phone navigation places the AIS alert count beside the Traffic icon so the icon and label retain their usual size and alignment. The received count remains available in the button’s accessible name when there are no alerts.

All 16 traffic and navigation checks passed across the four Chromium profiles. The phone check measured the badge and icon position within the touch target. The installed package reopened offline and reconnected. [Phone screenshot](evidence/iteration-215/ais-chart-alerts-phone.png)

### Iteration 216 · stable AIS alert downgrades

A higher threat level appears immediately. A downgrade waits for 30 continuous seconds beyond the release limits, which add 0.05 nautical miles to the corresponding distance thresholds. An unavailable position or motion report clears the assessment immediately. A vessel or preset change starts a new assessment. The chart, drawer and traffic badge show the same level during the hold.

All 80 targeted traffic checks passed across the four Chromium layouts. The direct checks covered duration, the distance margin, and reset conditions. The browser checks verified a held alert after the projected CPA improved and immediate expiry when the AIS motion report went missing. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-216/)

### Iteration 217 · traffic drawer filters

The traffic drawer can show all ranges or limit the list to 3, 6 or 12 nautical miles from own vessel. Moving only and Threats only combine with the range setting. The drawer reports the number shown and the number received, and an already selected contact stays open even if its row is filtered out. Filters persist in the browser.

All 20 targeted checks passed across the four Chromium layouts. They covered combining filters, counting contacts, inspecting a filtered contact and restoring settings after reload. Strict types and the installed-package reconnect rehearsal passed. The reviewed build is live. [Screenshots](evidence/iteration-217/)

### Iteration 218 · aged and lost AIS contacts

A report is stale at three minutes. The chart symbol shows its age and suppresses the course vector and closest approach. At six minutes the contact moves from the live chart and list to Lost contacts, which shows the last position and report age. At twelve minutes the report expires. The drawer can clear its current lost entries, and a new position returns the contact to the chart.

The 36-case review exercised expiry boundaries, chart and list transitions, dismissal, recovery, drawer filters and lightning across four Chromium layouts. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-218/)

### Iteration 219 · deterministic lightning rendering check

The full review captured both strike symbols on the desktop chart while the rendered-feature probe still reported zero. The probe updates when the map reaches idle. The focused lightning scenario now pauses wind animation before using that probe. All 20 lightning checks then passed across the four Chromium layouts.

### Iteration 220 · local AIS watch roster

The inspector can add or remove an AIS contact from a device-local watch roster. The roster displays the current report state and opens an available contact directly, even when the regular list is filtered. Entries survive a reload and can be removed when their signal is absent.

All 16 watch-roster and position-lifetime checks passed across the four Chromium layouts. The browser checks added, restored and removed a contact without sending a Signal K write. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-220/)

### Iteration 221 · persistent AIS danger banner

AIS danger appears below the anchor watch band and opens the affected contact’s inspector. An active danger remains visible after acknowledgement. When its assessment clears or becomes unavailable, any unacknowledged event remains identified until dismissal. A critical anchor alarm takes priority and the AIS alert returns when it clears.

All 32 AIS, navigation and anchor-blind checks passed in the four Chromium layouts. They exercised simultaneous alarms, switching to the contact inspector, clearance and acknowledgement. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-221/)

### Iteration 222 · deterministic timeline playback checks

A desktop regression run missed the three-hour frame while real-time playback advanced. The scenario now pauses the browser clock and advances one 900 ms playback step at a time. The four Chromium profiles verified wrap from 48 hours to Now, advance to three hours, and stop when recorded playback reaches Now.

### Iteration 223 · opt-in AIS danger sound

The traffic drawer can enable browser sound for AIS danger. An unsilenced danger plays three short beeps and repeats every 30 seconds. Acknowledgement silences that encounter for 60 seconds. AIS sound stops while a critical anchor alarm takes priority and resumes while a pending danger remains. The anchor and AIS controls share the browser audio lifecycle and tone generator.

All 28 targeted anchor-sound, device-alert and AIS checks passed across four Chromium profiles. The browser harness observed three notes after opt-in, cancellation under an anchor alarm and acknowledgement, and restart when the anchor alarm cleared. Strict types and the installed-package offline/reconnect rehearsal passed. Physical speaker delivery remains open. [Screenshots](evidence/iteration-223/)

### Iteration 224 · watched contact lost advisory

A watched contact raises an advisory after six minutes without a fresh position during this session. The advisory shows the age of the last report, persists after the general Lost contacts list expires and can be dismissed locally. A fresh position clears the lost state and allows a later outage to raise a new advisory. Critical anchor alarms take priority.

All 24 lifecycle, watch-roster and lost-advisory checks passed on desktop, both iPad orientations and phone. They covered dismissal, reappearance, and a watched advisory retained after the general contact expired. The installed package reopened offline and reconnected. [Screenshots](evidence/iteration-224/)

### Iteration 225 · waypoint retry waits for the chart

The iPad portrait full run timed out before chart initialisation in the waypoint retry scenario. Plan and Waypoints now use the shared chart readiness check before placing the test mark. All eight save-retry scenarios passed across the four Chromium layouts and kept one provider record after retry.

### Iteration 226 · recent AIS alert log

The traffic drawer retains the latest 20 observed danger events in IndexedDB. Each row shows the vessel, UTC onset, first acknowledgement and the CPA/TCPA or range measured when the warning first appeared. One event remains one record across subsequent reports. The local database writes events and acknowledgements in a single transaction and the drawer keeps a session copy if storage is unavailable.

All 28 alert-log, anchor-priority and watched-contact checks passed in the four Chromium layouts. These included the record limit, acknowledgement after clearance and restoring the logged items after reloading. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-226/)

### Iteration 227 · AIS course and heading vectors

Moving contacts show a solid course-over-ground vector with a predicted endpoint. A separate dashed line shows true heading when its shortest angular difference from course exceeds 10°. The lookout duration applies to both lines. Stale or missing motion clears the vectors.

All 52 traffic checks passed across the four Chromium profiles. The tests verified direction across the date line, suppression near the north wrap and the heading line appearing and disappearing with a live report. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-227/)

### Iteration 228 · scale-aware AIS vectors

The chart fits moving contact vectors to a minimum length of eight pixels and a maximum of 40% of the chart’s shorter edge. A hollow endpoint identifies a vector adjusted for scale. Camera changes update the fit without changing the distance used for calculations. The camera listener does not resubscribe the vessel follower when the map moves.

All eight chart zoom and date-line checks passed across the four Chromium layouts after fixing the camera callback. Strict types and the installed-package offline/reconnect rehearsal passed. The exact staged build matched the live preview. [Screenshots](evidence/iteration-228/)

### Iteration 229 · prioritised AIS chart labels

The chart places current danger and caution labels before ordinary names. Standard moving, Class B and stationary names appear at their individual scale limits. Labels avoid chart controls, own vessel, the selected callout and higher-priority labels. If space is limited, Full chart can make a nearby label visible on phone.

The geometry and browser review passed 19 cases across the four profiles, with the compact phone chart suppressing a label that had no clear placement. The explicit phone Full chart check passed on rerun. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-229/)

### Iteration 230 · relative motion in the AIS inspector

The selected contact shows CPA and TCPA together and a north-up plot of the current relative position, the point of closest approach and the six-minute position. All three use the same motion calculation. When required reports are unavailable, the plot clears and the inspector explains the missing input.

The final eight checks passed on desktop, both iPad orientations and phone. They exercised the calculation, inspected an actual rendered pixel and verified that a missing speed report clears the plot. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-230/)

The earlier 716-case Chromium review finished with 711 passed, three failed and two desktop touch-only skips. Each failure passed its focused rerun after the lightning rendering probe, timeline clock and waypoint readiness fixtures were corrected. A full run on the current revision is still needed.

### Iteration 231 · coherent AIS telemetry frames

AIS bursts are coalesced into one published snapshot per second. Position, name and motion reports from the same burst arrive together in the chart and drawer. Per-vessel snapshots are isolated from subsequent deltas, and the assessment samples own motion on the contact frame or chart tick. A vessel or connection change still invalidates the relevant state immediately.

All 12 focused cases passed on desktop, both iPad orientations and phone. A controlled-clock test sent separate position and motion deltas, verified that the old values stayed visible until the next frame, and read the last reported speed after it published. Strict types and the installed-package offline/reconnect rehearsal passed.

### Iteration 232 · AIS chart contact budget

The chart prioritises all danger and caution contacts, followed by the selection and the nearest contacts up to the regular budget of 60. The chart reports how many contacts it plots when it applies the budget. The drawer still shows and can select more distant contacts.

Twelve checks passed across desktop, both iPad orientations and phone. The cases included 66 concurrent reports and a separate scenario with more than 60 alerting contacts. The installed-package offline/reconnect rehearsal and live preview check passed. [Screenshots](evidence/iteration-232/)

### Iteration 233 · overlapping AIS contacts

At wide scales, nearby assessed-clear contacts can share a numbered chart symbol. The group leaves space for the own-vessel marker and alerting contacts. Danger, caution, selection and unavailable-report symbols stay individually visible. Selecting the count zooms to the group. Keyboard activation moves focus to a contact in the expanded group.

All 32 focused checks passed across desktop, both iPad orientations and phone, including keyboard expansion and touch. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-233/)

### Iteration 234 · on-demand AIS vessel identity

The first selection requests only that contact’s Signal K vessel resource. It fills gaps in the streamed name, radio identity, dimensions, class and ship type. The cache belongs to the current vessel session. Current stream fields take precedence, and the snapshot contributes no position, speed or other timed navigation data.

The traffic suite passed 60 checks, followed by 20 checks on the final staged build including chart expansion, coalesced AIS frames and a conflicting REST position. The expiry and clipboard checks also passed in the broad traffic run. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-234/)

### Iteration 235 · current anchor watch summary

Distance history shows drop time in UTC, the highest fresh true-wind reading this dashboard observed after the drop, and the combined coverage of visited 10-degree swing sectors. A new watch clears those observations. Losing GPS retains the swing already observed.

Twenty-four Chromium checks passed on desktop, both iPad orientations and phone. The fixtures cover restart of the watch, GPS loss, custom zones and live commands. The installed-package offline/reconnect rehearsal and live preview check passed. [Screenshots](evidence/iteration-235/)

### Iteration 236 · saved forecast spots

Weather can save a picked chart position by name and reopen it after a reload. The list uses one set of wind frames for every saved spot and reports the wind range, the number of available frames and stale-run status over the next 24 hours. Opening a spot centres the chart and updates the point inspector.

All 68 forecast and passage checks passed on desktop, both iPad orientations and phone. The saved-spot case covers a missing frame, an excluded frame beyond 24 hours, persistence and reopening the chart marker. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-236/)

### Iteration 237 · Signal K observation tiles

Chart sources can enable the configured NWS Caribbean and RainViewer radar feeds and EUMETSAT lightning as raster overlays. The navigation chart stays selected. The overlays disappear while viewing another instant, with the operator’s selection retained for Now. The caption reports missing observation time and tile errors.

Forty chart, weather imagery and tools checks passed across desktop, both iPad orientations and phone. The catalogue fixture served a successful radar tile and an unavailable lightning tile through the same routes the dashboard uses. The installed-package offline/reconnect rehearsal passed. The test used fixture tiles. [Screenshots](evidence/iteration-237/)

### Iteration 238 · wind and current motion marks

Animated wind trails now use the field’s colour scale and grow wider with speed. Static wind and current arrows use the same scale and a light casing. Their width carries the speed information with reduced motion enabled.

Sixteen checks passed on desktop, both iPad orientations and phone. The review measured pixels from the animated canvas and covered the reduced-motion, stale-run and field-change paths. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-238/)

### Iteration 239 · anchor details preserve chart height

Distance history now opens above the chart in the same type of panel as the watch settings. The chart retains its height, and the camera controls keep their place on the phone layout. Opening another anchor option closes the history panel.

All eight focused checks passed on desktop, both iPad orientations and phone. They compared the chart’s bounds before and after opening the watch summary and exercised the circular watch’s readings and controls. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-239/)

### Iteration 240 · timeline playback pace

The shared Weather and History timeline can play a 48-hour forecast in 12, 24 or 48 seconds. Standard retains the existing pace, and the browser keeps the selected setting. Changing the pace updates playback while preserving the cursor and live vessel position.

All eight focused checks passed across desktop, both iPad orientations and phone. The tests hold the virtual clock immediately before and after the selected step, verify persistence, and cover forecast looping and recorded playback stopping at Now. The final review waits for the chart before pausing the clock. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-240/)

### Iteration 241 · forecast wind advisory at anchor

An armed watch can monitor a browser-configured wind threshold using the forecast at the anchor’s position. The watch shows the first threshold crossing in the next 12 hours and the model issue time. Expired or uncovered forecasts clear the advisory. It remains visible in Sail and the setting can be turned off independently of the watch.

All four Chromium layouts passed a fixture with a 26-knot forecast, a 25-knot threshold, a switch to Sail and model expiry. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-241/)

### Iteration 242 · area forecasts on close-in charts

When the viewport spans less than 1.5 forecast grid intervals in both directions, Weather shows the model grid size in the legend and hides the filled field and animated trails. The point reading, forecast times and available pressure contours remain. Zooming out restores the shading and trails.

All 12 focused forecast and wind-flow checks passed across desktop, both iPad orientations and phone. The zoom checks verified both transitions and read the point forecast while the shading was hidden. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-242/)

### Iteration 243 · chart timing probe

The timing probe opens the 1024×768 weather chart, verifies the wind shading and pressure contours, pans the chart and records browser animation callback time for frames that submit WebGL draws. It saves the raw samples and a screenshot.

The Cloud simulator run recorded 237 frames. Main-thread work was 1.60 ms at the median and 15.90 ms at the 95th percentile. The run used headless Chromium on the Cloud machine. Confirming render time on the physical helm requires a run on that device. [Timing report](evidence/iteration-243/chart-frame-work.json)

### Iteration 244 · chart AIS visibility

Chart sources can hide contact symbols, labels and vectors on the navigation chart. The setting is saved in the browser. Traffic reports, selection and alerts continue to work, and Weather keeps its own AIS overlay control.

All four Chromium profiles passed a close-range danger fixture, including selecting the contact from the drawer while the chart marks were hidden and restoring the marks after a reload. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-244/)

### Iteration 245 · downloadable weather pack

Weather can save the selected forecast field’s next 48 hours as one regional pack in this browser. The pack has a 50 MB storage limit. The download shows progress and can be cancelled. Failed replacement leaves the existing pack intact. Use saved forecast selects its model frames locally, and the panel retains the issue date and stale-run status.

All four saved-pack browser cases passed on desktop, both iPad orientations and phone. They rejected a failed replacement, cleared the ordinary weather cache, blocked network requests and read a saved frame the operator had never opened. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-245/)

### Iteration 246 · narrow Signal K stream subscriptions

The helm requests the vessel instrument channels and the AIS fields it uses. Own navigation fields shared with AIS arrive through the vessel wildcard. Solar controller prefixes can vary. Reconnect establishes both subscriptions again.

The four Chromium layouts verified the requests against the simulator. The installed Signal K package read live speed, reopened offline, and recovered the feed.

### Iteration 247 · short-screen chart controls

The portrait layout reserves enough room for the chart when the instrument panel grows. The compass, centre and measure controls reposition at short chart heights to keep their targets accessible.

The 390×660 browser check measured control overlap and operated Measure. The phone also passed the day and night WCAG scans. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-247/)

### Iteration 248 · AIS range rings

Chart sources can show dashed range rings centred on the vessel’s current fix. Under way the circles mark 3, 6 and 12 nautical miles. Range-based assessment shows the 0.1 and 0.3 nautical-mile anchor thresholds. The circles clear when the fix is lost.

Eight checks across four Chromium layouts verified geographic distances across the date line, the transition between both sets of rings and clearing on GPS loss. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-248/)

### Iteration 249 · coastline mask for weather fields

Modeled weather shading, arrows and wind trails leave the underlying chart visible over land. The same coastline mask applies to archived model frames. Observed radar and satellite retain their full geographic coverage. Point sampling accepts both longitude conventions in a field that crosses the date line.

Eight Chromium checks covered both behaviours across desktop, both iPad orientations and phone. The browser inspected the composed image for both transparent land pixels and opaque water pixels. The installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-249/)

### Iteration 250 · shared-snapshot browser review matrix

The review runner builds desktop, iPad landscape, iPad portrait and phone from one hashed snapshot. Each has its own simulator, preview, log, screenshots and HTML report. Two layouts run at a time by default. The single archive contains all four reports with their attachments and snapshot metadata.

The focused matrix passed 28 checks. All four reports and their source metadata were present in the archive and shared the same snapshot digest. [Review archive](test-reviews/review-amFY0m/helm-review.tar.gz)

### Iteration 251 · extended wind and gust forecasts

Weather can extend its future timeline to the last supplied wind or gust forecast, up to seven days from the cursor’s reference time. Beyond 48 hours fast scrubbing and playback advance six hours at a time. A field with shorter coverage restores the standard view. History and Weather keep the same cursor during a scrub.

All four Chromium layouts requested the seventh-day frame, crossed into History and back, and returned to the standard horizon when switching to a short wave forecast. This used a seven-day fixture. The preview simulator’s default feed still supplies 48 hours. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-251/)

### Iteration 252 · wind shading preserves the chart in calm conditions

The wind and gust palette fades to transparent in calm cells and reaches full field opacity at 10 kn. The operator’s opacity control still applies. The field, static arrows and animated trails use the same wind colours.

All four Chromium layouts sampled the expected transparency for 0, 5, 10 and 20 kn. All eight accompanying coastline checks passed. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-252/)

### Iteration 253 · forecast readings on the chart

Picking a forecast point shows the field value and units next to the pin. The label follows the active frame and identifies stale values. The rail retains the detailed point readings. Returning to the vessel’s position removes the pin and label.

All four Chromium layouts checked the selected reading against the rail, returned to the vessel’s position and verified the label was removed. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-253/)

### Iteration 254 · forecast label stacking on small charts

The picked point and reading are drawn above the weather legend. The first phone screenshot showed the legend covering part of the reading when the two occupied the same area. Chart controls remain clickable.

All four Chromium layouts confirmed the reading was the topmost content at its centre under the same interaction. Strict types and the installed-package offline/reconnect rehearsal passed. [Screenshots](evidence/iteration-254/)

### Iteration 255 · reliable chart and sensor regression checks

The chart refreshes test counters after the affected layer draws. A continuously updating map can now report a just-cleared layline, route marker, strike, arrival circle or AIS vector without waiting for the entire chart to become idle. The anchor tests use the simulator’s measured radius, and sensor fixtures hold the test clock while checking a one-off sample.

The 72-case review of earlier timeouts passed 71 cases. A desktop layline check still reported a line after the screenshot showed it had cleared. After updating the chart counters, all 20 targeted checks passed across the four layouts, including the original layline case. The separate review of anchor, GPS loss, instruments, traffic, timeline and layout passed 52 checks. Its four extended-horizon cases passed in the corrected run recorded in iteration 251. Strict type checks and the installed-package offline/reconnect rehearsal passed. [Regression archive](test-reviews/review-m6WNWf/helm-review.tar.gz) [Chart follow-up](test-reviews/review-wZsAq3/helm-review.tar.gz) [Screenshots](evidence/iteration-255/)

### Chart usability · 12 December 2026

The ruler keeps its origin when comparing destinations, with an optional live boat origin. Dragging a short measurement used to obscure one end. A four-metre check now verifies both handles are independently reachable while the dots mark the measured coordinates. See `81de05f` and `d7d321e`.

The full-chart route controls sit below the map. A drag shows the old geometry and updated leg distances. The point menu test checks that the leg distances leave room for the waypoint label. The first phone precision test tapped a saved group of eight routes. It now selects **New route** to start with a clear chart. A separate scenario checks that a shared flag still opens a choice of routes. See `f37a379`, `68bae71` and `3a61acd`.

The AIS card shows a north-up bearing dial, closing rate and approach information. **Watch** uses the existing browser watch list. **Fit both** accounts for the card and chart tools. Opening the card on a portrait device fills the instrument slot and leaves the chart in place. See `194a3fc` and `413ccc9`.

Verified 24 distinct scenarios across four Chromium 156 layouts using Playwright 1.65.2, Signal K 2.38.0 and voyage simulator 0.4.1. Desktop used 1440 × 900. The two tablet orientations used 1024 × 768 and 768 × 1024, and the phone used 390 × 844 with touch emulation. The targeted runs passed all 96 checks after fixes. Svelte reported zero errors and warnings. The installed package loaded simulated data, reopened offline and reconnected. Physical-device Safari and sea trials remain unverified.

The review gallery contains 28 PNGs. To reproduce these views, run `npm run test:review -- chart-workspace.spec.ts tools.spec.ts route-actions.spec.ts route-handles.spec.ts inspect-contact.spec.ts`. The review directory includes screenshots named `measure-boat`, `short-range`, `route-bar`, `route-drag`, `point-menu`, `contact` and `fit-contact` with a viewport suffix.
