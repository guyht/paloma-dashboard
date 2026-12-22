# Paloma Helm

A standalone Svelte 5 and TypeScript client for Signal K. It discovers local raster charts and falls back to a bundled general coastline. Model forecasts and a general coastline are not substitutes for appropriate charts, observations or independent safety equipment.

## Chart, Routes and AIS Traffic

Use the bottom bar for **Chart**, **Weather**, **AIS** and **Boat**. Boat has **Underway** and **House** views. **More** holds Routes, Tides, Waypoints, History, Chart notes and the day/night switch.

Open **Chart layers**, select **Open Waters** as the base, then turn on the local Chartforge chart and **OpenSeaMap seamarks**. Tap **Done** to return to the same view. The browser remembers each choice. The [Open Waters Seamap](https://openwaters.io/charts/seamap/) base and seamarks need an internet connection. The local chart remains selectable independently.

For local overlays, serve `chartforge.json` alongside the app with entries such as `[{"file":"panama-v9.pmtiles","name":"Panama · Chartforge v9"}]`. Each file must be a same-directory Chartforge vector archive served with HTTP byte-range support. Keep the catalogue and private archives outside the distributable package and preserve them during deployment.

Tap the chart for nearby vector features and notes. Tap the summary to see sources, distances, depth ranges and soundings. The search radius is 24 screen pixels on touch or 16 with a mouse, capped at 100 m. Enabled Chartforge archives are queried for detail even at overview zoom. Printed raster symbols cannot be queried. Nearby and estimated depths do not measure clearance under the keel.

Tap either endpoint of a saved route to preview its legs. Close the preview to return to the previous chart view or tap the summary to open the route. Long-press the chart (right-click on desktop) to inspect a point or start a waypoint or route draft. **More → Routes** opens the full editor. Choose **Find route** to browse saved routes, **Edit on chart** to plot or move points, and **Route details** to return to the editor. Saving and activating a route are separate actions. **Review passage** compares departures using the entered speed and available forecast coverage. Missing data is not a safe reading.

Tap an AIS contact to inspect it on the chart or use the full **AIS Traffic** workspace. Approach estimates depend on fresh position and movement. Online chart tiles reveal the area being viewed to their provider.

When more than one GPS reports motion, Helm prefers fresh speed and course readings from the GPS providing the position. On Paloma’s temporary OpenPlotter feed, if Victron motion replaces Pepwave readings while positions still come from Pepwave, the chart dock shows **~SOG** and **~COG** estimated from 3–8 seconds of Pepwave fixes. Course is withheld below 0.5 kn for that estimate. Below 0.5 kn, the sailing presets keep stationary and opening targets on the chart without raising proximity alerts. Moving contacts closing on the boat still trigger caution inside 0.30 nm and danger inside 0.10 nm. To filter GPS jitter, normal approach alerts resume after 8 seconds at or above 0.5 kn, or immediately at 1.5 kn. The **Anchor** preset keeps the full range guard, including stationary neighbours.

## Anchor watch is read-only

The bottom band shows the external watch status, including alarm, unavailable and blind states. **Distance history** charts distances observed during the current watch. Arm, adjust and acknowledge the watch in the external anchor-watch app. Helm does not arm it or provide its own anchor alarm sound or device notification.

## Weather and History

Tap the layer name to switch forecast fields or open **Radar**, **Lightning** or **Stations**. Forecasts show the source and valid time in UTC. Tap the chart to sample a point. Scrubbing Weather keeps the map and does not open recorded tracks; use **History** for recorded positions and instruments. Tracks are stored in this browser.

The boat forecast is served as `weather/manifest.json`. If unavailable, Helm can show a labelled [Open-Meteo](https://open-meteo.com/) fallback using a rounded map area, not the live GPS fix. Forecast Details offers **Retry boat feed** while on fallback. Sampling distance is not model resolution or accuracy. Public forecasts are subject to Open-Meteo's [terms](https://open-meteo.com/en/terms) and [attribution requirements](https://open-meteo.com/en/licence).

On Paloma-server the existing weather timer downloads a complete forecast every six hours beginning at 00:20, 06:20, 12:20 and 18:20 UTC. **Next forecast** estimates publication at half past the hour, using the latest run rather than the scrubbed time. A late publication shows as delayed. Other publishers without a known schedule omit the estimate.

Helm checks the boat index on launch, every minute for Paloma's dated runs, and when returning online or to the foreground. With data saving off, it preloads the current conditions and wind timeline first, then the remaining forecast fields. The browser cache has room for two 352-frame runs. Wind, current, gust, wave and swell animations blend adjacent samples within the same publication. A missing endpoint holds the last timestamped image while loading. Offline availability depends on completed downloads and browser storage.

**Current** shows speed in knots and the direction water flows toward. The v1 boat publisher named `Open-Meteo ECMWF/GFS + marine` sends reversed current components in km/h. Helm converts those components on read, including older archives and saved forecast packs. If the publisher starts sending east/north current components in knots, include `"currentEncoding": "toward-kn"` in each current grid or change the publisher name to avoid a second conversion.

**Weather → Lightning** plots individual quality-filtered [NOAA GOES-East GLM](https://registry.opendata.aws/noaa-goes/) flashes. White, gold and orange bolts show the last three minutes, newest first. Drag back up to two hours in one-minute steps, play from the selected minute, or tap **Live**. Nearby symbols share space at low zoom. Satellite detections include in-cloud flashes and give approximate locations. A blank chart cannot rule out lightning. Gaps indicate missing files.

While this layer is visible, the browser fetches public 20-second LCFA files directly from NOAA’s GOES-19 bucket, without sending the boat location. This requires internet and can use tens of MB per hour. Decoded history stays in memory for the session, bounded to the playback range. HDF5 decoding uses [h5wasm](public/h5wasm-LICENSE.txt) from the US National Institute of Standards and Technology.

**Waves** reports combined significant height; **Swell** reports the separate swell component. Summary bearings indicate where wind or waves come **from**; movement arrows point **toward** travel. Radar and Lightning have independent observation times and coverage. **Stations** separates onboard readings from remote reports. A same-origin NDBC feed can be prepared with `sh scripts/sync-buoys.sh /path/to/served/weather`.

## Develop and verify

Use Node 24. Point browser tests at the bundled simulator, never a live boat.

```sh
npm ci
npm ci --prefix test-server
npx playwright install chromium webkit
npm run check
node --test tests/*.node.mjs
npm test
```

Playwright starts a Signal K simulator on port 3003 and a production-build preview on 5176. Use `HELM_TEST_BROWSER=webkit npm test -- --project=phone-webkit` for phone WebKit. For manual development, run `npm --prefix test-server start` and `npm run dev` in separate terminals. The Colón coastline fixture derives from public-domain Natural Earth geography; the vessel readings and crossing contacts are synthetic.

Use `npm run test:review -- timeline.spec.ts` for an isolated HTML browser report. Keep traces, screenshots and real vessel samples out of Git. `npm run verify:package` builds the Signal K webapp archive and smoke-tests it against an isolated installation; it does not deploy to a vessel. Open the served app over HTTPS to add it to the home screen.

## Temporary OpenPlotter connection

Build with `VITE_PALOMA_OPENPLOTTER=1 npm run package` to use Paloma's OpenPlotter over Tailscale for read-only Signal K data. The viewing device needs access to both boat servers. Live instruments, AIS, anchor sessions, history, routes and waypoints use OpenPlotter. Charts and weather stay on the server hosting Helm. Check **More → Waypoints** for the active source. The app blocks writes and keeps route drafts separate in this mode. If OpenPlotter goes offline Helm reports the loss of data without switching sources.

To return to the hosting server's Signal K feed, build and deploy the normal package with the flag unset.
