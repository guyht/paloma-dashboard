# Paloma Helm

A standalone Svelte 5 and TypeScript client for Signal K. It discovers local raster charts and falls back to a bundled general coastline. Model forecasts and a general coastline are not substitutes for appropriate charts, observations or independent safety equipment.

## Chart, Routes and AIS Traffic

Long-press the chart (right-click on desktop) to inspect a point or start a waypoint or route draft. **Routes** opens the full editor. Choose **Find route** to browse saved routes, **Edit on chart** to plot or move points, and **Route details** to return to the editor. Saving and activating a route are separate actions. **Review passage** compares departures using the entered speed and available forecast coverage. Missing data is not a safe reading.

Tap an AIS contact to inspect it on the chart or use the full **AIS Traffic** workspace. Approach estimates depend on fresh position and movement. Online chart tiles reveal the area being viewed to their provider.

## Anchor watch is read-only

The bottom band shows the external watch status, including alarm, unavailable and blind states. **Distance history** charts distances observed during the current watch. Arm, adjust and acknowledge the watch in the external anchor-watch app. Helm does not arm it or provide its own anchor alarm sound or device notification.

## Weather and History

Tap the layer name to switch forecast fields or open **Radar**, **Lightning** or **Stations**. Forecasts show the source and valid time in UTC. Tap the chart to sample a point. Scrubbing Weather keeps the map and does not open recorded tracks; use **History** for recorded positions and instruments. Tracks are stored in this browser.

The boat forecast is served as `weather/manifest.json`. If unavailable, Helm can show a labelled [Open-Meteo](https://open-meteo.com/) fallback using a rounded map area, not the live GPS fix. Forecast Details offers **Retry boat feed** while on fallback. Sampling distance is not model resolution or accuracy. Public forecasts are subject to Open-Meteo's [terms](https://open-meteo.com/en/terms) and [attribution requirements](https://open-meteo.com/en/licence).

**Waves** reports combined significant height; **Swell** reports the separate swell component. Summary bearings indicate where wind or waves come **from**; movement arrows point **toward** travel. Radar and NOAA lightning density have independent scan times and coverage. Lightning density does not identify individual strikes or establish that an area is safe. **Stations** separates onboard readings from remote reports. A same-origin NDBC feed can be prepared with `sh scripts/sync-buoys.sh /path/to/served/weather`.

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
