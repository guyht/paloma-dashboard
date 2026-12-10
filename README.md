# Paloma Helm

A standalone Svelte 5 and TypeScript client for Signal K. It plots the current vessel, discovers local raster charts from the v2 catalogue and groups instrument readings by function. A bundled general coastline remains available if the catalogue is offline.

## Run and verify

Use Node 24. From this directory run the following.

```sh
npm ci
npm ci --prefix test-server
npx playwright install chromium # when system Chromium is unavailable
npm run verify
```

To run the same profiles with Playwright WebKit, install its browser and select the engine. On Linux the installer can also supply system dependencies via `npx playwright install --with-deps webkit`.

```sh
npx playwright install webkit
HELM_TEST_BROWSER=webkit HELM_EVIDENCE=evidence/webkit npm test -- helm.spec.ts rotation.spec.ts
```

The rotation check plots a route using touch, turns the viewport, selects a waypoint and checks that the route survives the return to its original orientation. Screenshot names include the WebKit suffix when selected.

Playwright starts the upstream Signal K server with the voyage simulator on port 3003 and a separate production-build preview on 5176. Test output goes to dist-test so verification can run alongside the live preview. To navigate manually, run `npm --prefix test-server start` and `npm run dev` in separate terminals (development port 5173). The Vite proxy serves same-origin HTTP and WebSocket traffic. The manual server defaults to port 3001. Each fresh server uses a temporary voyage configuration.

The test server includes the upstream charts plugin and a local raster overview of Colón, Panama. The MBTiles fixture uses public-domain Natural Earth land from world-atlas 2.0.2, clipped to 81°W–79°W and 8.8°N–10.2°N and rasterized with GDAL. It covers zooms 7–10 and contains coastline only. The voyage simulator supplies speed and wind. The bench sensor plugin supplies 8.2 m depth below keel and 28.2 V house voltage. The scenario deliberately omits battery current to exercise the missing-reading state.

## Review an iteration

Record tasks and matching original design files in PROJECT.md. Verify the production build and strict types. Exercise the real simulator in Playwright on desktop, both iPad orientations and a phone. Keep traces for failures. Inspect the screenshots at their native resolutions, compare geometry, units, status and controls with the reference, and record intentional differences and remaining issues. Share the PNGs and test results in the iteration report. Physical Safari and helm hardware checks are tracked separately.

To generate a shareable HTML report with the screenshots attached to their test results, run `npm run test:review -- timeline.spec.ts`. The command prints the review directory and preserves previous runs. Open the report with `npx playwright show-report <review-directory>/report`. To send a review, zip the report directory with its data folder. The original PNGs are in the sibling screenshots directory. Set `HELM_TEST_BROWSER=webkit` to use the installed WebKit engine.

For example, capture the Passage comparison and wind chart on all four layouts with:

```sh
HELM_EVIDENCE=evidence/passage-review npm test -- passage-weather.spec.ts
```

The application lives in src, the simulator scenario in test-server/scenario, and the browser checks in tests. Originals and verification hashes live in references. Each iteration owns a directory under evidence.

## Helm workspaces

In Pages → Passage, select a saved route and a planning speed to compare three departure times. Under **Wind along the passage**, enter an optional **Reefing reference (kn)** to draw a threshold across the wind and gust forecasts. Clear the field to remove the line. From Plan, **Review passage** opens the saved route with the current planning speed. If the route has been removed from Signal K, select another route before activating it. Choose **Edit route** to open that passage in Plan. Reopening the current draft preserves its edits. Switching to another route offers **Keep editing** or **Discard changes** when the draft has unsaved work. Activation requires a saved line with at least two valid route points. A short line can be opened in Plan to add missing points. Sail rechecks the active route coordinates on each course poll, so saved geometry changes appear under the same route ID. The chart frames the selected passage when you switch routes. Leaving Passage restores the previous chart camera. The departure table estimates daylight left at the final waypoint using sea-level sunrise and sunset. The selected departure shows those event times in UTC. Daylight estimates work without a weather feed. Each leg names its start and destination using saved waypoints at the same coordinates. Unnamed stops use their route number, such as WP3. Each leg shows its UTC arrival, wind, gusts, wave height and the current component along its course at the endpoint. The peak conditions table identifies the leg with the highest sustained wind, gust and wave height for the selected departure. A peak requires coverage at every leg arrival for that field. Fair current flows with the leg and foul current flows against it. When all legs have directional coverage, the planner highlights the strongest foul current sampled for that departure. ETAs use the entered speed over ground. The wind chart plots these arrival samples against distance from departure. A dash marks an unavailable forecast. Open passage plans advance every minute and refresh the forecast catalogue every 15 minutes. Passage identifies fields that exceed the provider’s run-age limit.

Plan edits route geometry and saves routes and waypoints to Signal K. Select a route point on the chart or in the planner to see its waypoint number and incoming leg distance and bearing on the chart. Drag a waypoint using its dotted handle and release it on another visible row to change the sailing order. You can also select a waypoint and choose **Earlier in route** or **Later in route**. Undo and Redo include these changes. To use an exact saved position, select **Move** or **Insert after**, then tap its **Snap to** label on the chart or choose the waypoint from the list. **Cancel placement** exits either operation. Pages → Waypoints opens saved Signal K marks. Choose **New waypoint** to place one on the chart, or select a saved mark to edit its position and notes, export GPX, add it to a draft route or set it as the course destination. In Waypoints, **Plot a course here** starts a two-point route draft from the current vessel fix to the selected mark. If the planner already has unsaved edits, you can keep them or replace them. Sail shows the live chart and instruments. The Sail chart labels the active destination and draws its arrival circle when Signal K supplies a positive radius. With an active destination, the instrument rail displays distance, true bearing, and a UTC arrival estimate based on current closing speed. For an active route, the same panel identifies the destination, waypoint number, and distance to finish in sailing order. The estimate disappears when the boat turns away or loses its position or motion readings. Cross-track error shows how far the vessel lies to port or starboard of the active leg. The rail uses the fresh great-circle reading when available and labels the method when it falls back to rhumb line. Anchor operates the Hoeken watch. Traffic lists each contact’s range, closest point of approach (CPA) and time to CPA. Choose **Sort contacts** to order the list by any of these readings. Missing readings sort last. The panel remembers the chosen order until the dashboard reloads. A moving target points along its reported true heading when available and otherwise follows its course over ground. Closest approach uses speed and course over ground. The selected contact’s **Range trend** shows how fast the distance between the two vessels is closing or opening, in knots. In Traffic, choose a 3, 6 or 12 minute course vector to see where moving vessels would be if their course and speed held. The default is 6 minutes. Choose Off to hide the dashed lines. The Pages menu opens the weather inspector, station tide predictions, passage comparisons and locally recorded track history. The radar layer shows the latest observed reflectivity in dBZ at Now. With radar selected, scrub into the past and enable **Show archived radar** to replay the latest scan this browser cached at or before the selected time. The legend shows when the scan was observed. Scans expire after the feed’s configured age limit (30 minutes by default). The test server supplies a simulated coastal radar scan, a labelled synthetic regional forecast and one moving AIS target. The simulator includes air and sea temperature in °C and cloud cover in percent, at three-hour intervals through 48 hours. Boat installations supply their own weather manifest. Tides uses the OpenWaters station service by default. For the bench, run the simulator and build or start the frontend with `VITE_TIDE_ORIGIN=/weather/tides` to use the simulated Colón and Portobelo stations. In Pages → Tides, choose a station by distance or use Locate station to frame it with the vessel. Your choice carries over when switching pages during the session. Move the Inspect tide time slider to read the predicted height above station datum at a UTC time. Gaps longer than one hour appear as breaks in the curve. Back to now returns the cursor to the current prediction. The tide panel lists the next high in UTC and estimates clearance at the next low and tomorrow’s lowest reported tide. Both estimates use fresh depth below keel and the station’s predicted change in water level. The bench scenario has permission to write resources and operate its own simulated watch.

Run `HELM_EVIDENCE=evidence/review npm run verify` to collect screenshots from every viewport. Regular verification leaves earlier screenshots intact.

Run `npm run verify:package` to build the release archive, unpack it on an isolated Signal K simulator and launch Chromium against the installed webapp. The rehearsal uses ports 3012, 8392 and 10122. The archive is written to `release/paloma-dashboard-1.0.0.tgz`.

The weather inspector caches the last successfully validated manifest and up to 32 forecast frames in browsers with Cache Storage. It identifies replayed forecasts and reports gaps when a requested frame was never cached. Local track history uses IndexedDB and records fresh position and instrument readings while the helm is open. In History, select a recorded trip to frame its speed-coloured track, rename it, export GPX or delete it after confirmation. Tap the coloured track to inspect the nearest recorded fix. Use Previous fix and Next fix to step through its timestamps and instrument readings. Selecting a fix pauses track playback. Track names and deletions apply to recordings in this browser.

In **Pages → Vessel → Sensors**, search by Signal K path or source. The position row displays latitude and longitude. Expand **Reported fields** to inspect the original values in a structured report, including additional GPS fields when supplied.

In **Pages → Vessel**, choose **Alerts** in the View selector. Active Signal K notifications appear by severity, with their message, source and UTC update time. If a refresh fails, the page keeps the last received alerts and shows when it last checked the vessel.

Pages → Energy plots recorded house voltage, power or charge percentage over the last 24 hours. A gap indicates a missing recording. The chart shows the lowest and highest values and the latest recorded value with its UTC time.

Pages → History lists the trips saved on this device over the last seven days. Each row shows its UTC time range, distance, average recorded speed over ground and fix count. Select a trip to review its fixes, rename it or export it as GPX.

Weather and History share a time axis from 24 hours ago to 48 hours ahead. A selected hour shows its UTC date and time. Play advances through recorded hours until Now, or loops forecast frames in three-hour steps. Dragging the slider pauses playback. Past selections use the Signal K v2 history values API when available and fall back to a matching on-device sample. A dashed line marks the recorded track after the historical cursor. Forecast selections keep the vessel live and show the selected model frame's valid time, units and colour scale. Pressure contours use a matching pressure frame at 4 hPa intervals.


In Weather, tap the timeline or drag quickly to select a three-hour interval. Drag slowly or use the arrow keys to select individual hours. The −6 h, +6 h and +24 h buttons step relative to the selected time.

Move the timeline into the past and enable **Show archived forecast** to replay the selected model field. The chart and legend use a frame previously cached by this browser. The panel shows its source, run time and valid time. When a recorded vessel position is available, it also shows the forecast value at that fix. The browser reports a gap if it has no matching frame.

On the Sail chart, open **Chart sources → Upwind laylines** and set the target wind angle for the boat. The dashed port and dotted starboard lines project the two close-hauled approaches back from the active waypoint using live true-wind direction. The default angle is 45°. These geometric projections omit current and leeway. Missing wind, position or destination clears the lines.

Use **Pages → Chart notes → New note** to tap a chart position, add a title and text, and save the annotation. Its label opens the note directly from the chart. Notes are stored in this browser's IndexedDB, independently of vessel waypoints. Tabs on the same origin share updates.

In Weather, enable **Observed lightning** at Now to see the latest 15-minute strike report. Scrub into the past to see the latest provider report within 15 minutes of the selected time. **Replay strikes** animates detections within that report. The simulator lists a day of reports at 15-minute intervals. The development simulator supplies two example detections. For a separate bench weather service, set `WEATHER_ORIGIN` when starting Vite. It uses the same weather plugin path as the Signal K simulator.

Satellite imagery accepts a `layers.satellite` entry in the weather manifest with geographic bounds and frames containing an ISO `valid` timestamp and an XYZ tile URL template. Optional fields are `minzoom`, `maxzoom`, `maxAgeMinutes` (default 60) and plain-text `attribution`. In Weather, enable **Satellite imagery** at Now. Select **precip** to combine the scan with forecast precipitation.

In **Pages → History**, select a saved track and choose **Plan route from track**. For a recording with gaps, move the playback cursor to the continuous segment you want and choose **Plan route from selected segment**. A route needs at least two distinct consecutive positions. Review the copied points and leg estimates in Plan. For routes with more than 12 points, use **Route point range** to jump to a group of waypoints. Selecting a waypoint on the chart opens its group. Choose **Save route** to create a separate Signal K route. The original recording stays available in History.
