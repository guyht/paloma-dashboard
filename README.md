# Paloma Dashboard for Signal K

A static Signal K webapp for a chart, anchor watch, instruments and energy history. The chart supports synchronized map and satellite views. Select the two installed chart sources in Setup. Navigation, depth and weather information is advisory.


On the flat chart, open **Preview anchor** when the live watch is active and healthy. Drag the outlined center or the square circle-radius handle, or enter values directly. The dashed draft never replaces the live boundary, and clears on Cancel, Escape, loss of fresh boat position, a warning/alarm, or a live watch change. Sectors and polygons can be previewed at a different center without changing their shape. **Apply** is disabled because the current Hoeken API does not confirm a server-side check against concurrent changes. The older map move, active radius control, and fitted correction cannot bypass this restriction. Use Hoeken's own interface if you intend to change the live zone.

## Signal K App Store

Search for `paloma-dashboard` under available webapps in the server’s App Store. Install it, restart Signal K when convenient, and open Paloma Dashboard from the webapps list. The first start uses the packaged default profile (`public/boat.default.json`); put the vessel’s own `public/boat.json` in place to bind real sources.

## Install a release on a boat

`public/boat.json` is vessel property. It is not shipped in the archive and an install never overwrites it; `scripts/install-package.sh` verifies its hash before and after, seeds it from the packaged default on a first install, and takes a lock so two installs cannot interleave. See [docs/DEPLOY.md](docs/DEPLOY.md) for the full rule.

1. Configure the boat once, in place: edit `~/.signalk/node_modules/paloma-dashboard/public/boat.json` on the Signal K host (mode 600). Use the Signal K Data Browser to identify paths, sources and units. Keep your own copy of that file; it survives upgrades and is never packaged.
2. Build and pack the release in a clean checkout of the release commit: `npm ci && npm run build && npm pack`. The archive contains `public/` only, and never `public/boat.json`.
3. Copy the archive to `~/.signalk/local-packages/` and install it during a maintenance window:
   `scripts/install-package.sh --package ~/.signalk/node_modules/paloma-dashboard ~/.signalk/local-packages/paloma-dashboard-<version>.tgz`
   It prints the boat.json hash before and after; an unchanged hash is the receipt that the vessel bindings were untouched.
4. Reload `/paloma-dashboard/` on the server's HTTPS origin and confirm the served build: `npm run verify:live -- --url=…/paloma-dashboard/ --expect-version=<version>`. Confirm position, heading and depth against the boat instruments.

## Development and release

Use Node.js 24. From the source checkout, run `npm ci`, `npm run check`, `npm test`, and `npm run build`. Serve `public/` with `python3 -m http.server 8080 --directory public --bind 127.0.0.1`. Static previews show missing readings until connected to Signal K.

Run `npm pack` after building. The archive contains the Svelte instrument code, the MapLibre renderer, its worker and styles, and `public/boat.default.json`, the packaged default profile. It never contains `public/boat.json`: that file is the installation's vessel profile, is excluded by `package.json` `files`, and is preserved by `scripts/install-package.sh`. Signal K serves these static assets locally. The TypeScript and Svelte source is in `src/`; the existing marine calculations, controls and service worker are in `public/`.

### Browser checks

From the repository root with Node.js 24, install dependencies, build the dashboard, and run the Chromium fixtures. The tests serve the dashboard with synthetic Signal K data.

```sh
npm ci
npm run build
npx --no-install playwright install chromium
npm run test:browser
```

On Linux, add `--with-deps` to the Playwright install command if you need system dependencies. To run the same fixtures in WebKit, install it with `npx --no-install playwright install webkit` and run `PALOMA_BROWSER=webkit npm run test:browser`.

For screenshots from a pull request, open the PR’s **Checks** tab, select **Dashboard browser checks**, and open the workflow run’s **Summary**. While signed in to GitHub, download `dashboard-chromium-<PR head SHA>` from **Artifacts** within three days. The archive contains the screenshots captured during the run, `browser.log`, and `commit.txt` with the tested SHA.

## Charts and offline operation

MapLibre GL JS renders raster charts and Signal K styled vector charts in a flat, north-up view. The boat, AIS, routes, anchor zones and tool interactions use Paloma's established overlays. Charts require WebGL. If WebGL is unavailable or its context is lost, the affected chart shows an unavailable notice rather than a substitute chart. Anchor watch status, alarms and instruments continue independently. Both halves of the full-screen comparison use the same chart camera. Configure the two source IDs in Setup for the charts installed on your boat.

For a vector chart, publish a Signal K chart resource with `"type":"mapstyleJSON"` and a `url` pointing to a MapLibre v8 style document. The style defines the portrayal of the source layers. Serve the style, tiles, sprites, fonts and optional elevation data from the Pi for use without internet. Standalone vector tile templates need a style. Styled charts require WebGL and cannot be saved as device offline regions.

Select **3D** in the chart toolbar to tilt the currently displayed chart in place. Pan, zoom, rotate and measure horizontal distance and initial true bearing. **2D** restores north-up chart overlays and editing at the location and zoom you were browsing. A signed local data pack drapes the selected chart over a single mesh above and below water. The active anchor watch and its alarms continue; vessel and AIS overlays stay in 2D rather than being placed on the seabed. 3D is for planning only, not navigation. Missing or out-of-region data is reported. A style may supply its own elevation; without elevation the chart is pitched but flat.

To enable local land-and-seabed relief, add this optional object to the installation's `boat.json`, adjusting coverage and zoom limits to match the installed tiles:

```json
"relief": {
  "tiles": "/paloma-relief/panama-v1/{z}/{x}/{y}.png",
  "encoding": "terrarium",
  "minzoom": 5,
  "maxzoom": 8,
  "bounds": [-80.2, 8.7, -77.3, 10.1],
  "attribution": "NOAA ETOPO 2022 (15 arc-second)"
}
```

Serve same-origin, 256-pixel lossless PNG, Web Mercator XYZ tiles with signed elevations in metres and their source datum retained. `mapbox` Terrain-RGB is also supported. Do not run elevation tiles through a chart proxy or image optimiser that alters pixel values. The path should be versioned, with no query or credentials. This setting only configures the mesh; it doesn't download data. The Pi can serve an installed pack with internet down; relief packs are not automatically included in **Saved regions** for use away from the Pi. Coarse bathymetry is not a substitute for official chart soundings, particularly near reefs or shoals.

The browser requests the original provider tile URLs, including TMS row numbering and the cache generation when present. On trusted HTTPS the service worker retains successfully fetched readable raster tiles on this device. An installed chart or a configured tile cache on the Pi can also serve devices aboard during internet outages. Open Setup for device cache status. Offline coverage depends on the layers, regions and zoom levels actually retained by the device or the provider.

In **Setup → Offline chart regions**, save the visible area of a Signal K raster layer at the selected zoom levels. Use one entry per layer. The estimate clips to that layer’s advertised extent and limits a download to 5,000 tiles. **Save on device** requires an active service worker. Keep the dashboard open until it finishes, or use **Resume** after reopening it. The tile count reflects successful image downloads retained in that region’s own browser storage. Browser storage eviction, clearing site data or a provider changing its tile URLs can affect availability. **Clear visited tiles** clears the rolling cache independently.

**Download on Pi** submits the bounds and zooms to the chart plugin’s seeding endpoint. The job continues on the Pi and shows the plugin’s counts of downloaded, already cached and failed tiles. Support depends on the installed plugin and provider. A server restart can make an earlier job’s status unavailable. **Forget job** removes the dashboard entry. It leaves the Pi’s tiles and job intact.

## Configure instruments with an AI

Edit **public/boat.json** on the installation (not in the source checkout, where the template is **public/boat.default.json**). **public/boat.schema.json** is the complete machine-readable contract and is validated before the dashboard connects. One item represents an instrument or subsystem everywhere it appears. Set its `enabled` flag and edit its named `signals`. The dashboard supplies the layouts.

For example, set `items.depth.enabled` to true and bind `items.depth.signals.depth` to `{"path":"environment.depth.belowKeel","source":"nmea0183.sounder"}` only if the server reports exactly that identity. Set `source` to null to use the server-selected reading. Enter relative paths under vessels.self. Keep every item and signal key, including disabled ones. Reload after editing. Unknown keys and invalid path syntax produce a startup error.

| Item | Expected data |
| --- | --- |
| navigation | Position object in degrees, heading/course/variation in radians, speeds in m/s, trip distance in metres, attitude object and pilot state. Device GPS is separately selected in Setup. |
| geometry | Signal K length and draft objects, beam, bow-roller height and chain length in metres. |
| wind | Apparent and true wind speeds in m/s and angles in radians. |
| depth | Below-keel sounding in metres and water temperature in kelvin. Using another depth reference makes derived depths incorrect. |
| climate | Inside/outside temperature in kelvin and humidity as a fraction. |
| battery | Primary SOC and its monitor's fresh power, optional secondary SOC and its monitor power, bank voltage and current. SOC is a fraction, signed power is watts. Use the same monitor for each SOC/power pair. |
| solar | System watts/amps, three controller slots, states and daily yields in joules. Missing controller coverage leaves totals incomplete. |
| energy | DC consumption, inverter, engine and charger power in watts, charger voltage/current in V/A. Bind to the accounting definitions in energy.js. |
| engine | Engine speed in revolutions/s, used by the sailing calculations. |
| watermaker, generator, fuel | Optional reported tracking state, hours, litres, session objects and fuel estimate object. Session totals use amountLitres and complete/running flags. Fuel estimate uses remaining and capacity in litres. |

Start with the four enabled standard groups. Enable optional groups once their signal meanings have been verified. Do not embed passwords, Signal K tokens, server addresses or live inventories in the public example. Preserve missing-data and freshness checks when adapting bindings.

## Server capabilities

Live values use Signal K v1 REST and WebSocket deltas. Charts use the v2 chart catalogue. The optional CHS fallback and OpenWaters tide predictions use external providers. Anchor commands and watch geometry expect the compatible Hoeken anchor-alarm plugin, recorded tracks expect the track API, and history uses the signalk-to-influxdb2 provider. These integrations require separate setup. Missing capabilities can leave panels empty. Energy reporting currently uses Panama time (UTC−5) and a 23:00–07:00 night interval. Equipment tracking in this edition is read-only.

The package contains no OpenPlotter patches, service configuration, credentials or Git history.

Local interaction recording, element comments and the optional local-model review process are described in [Local usage and feedback](docs/LOCAL-FEEDBACK.md).
