# Local chart review

This is a Mac development preview, not a navigation service or an installed Signal K app. The primary chart, comparison, weather and 3D all use MapLibre. The preview listens only on 127.0.0.1. It serves simulated boat data and demo rasters, and never connects to Paloma. It rejects API writes. The Weather timeline defaults to labeled demonstration data.

The signed regional terrain is real NOAA NCEI ETOPO 2022 (15 arc-second), with an EGM2008 vertical reference. It is coarse planning data, not a depth sounding or a reef clearance measurement. The regional dataset uses versioned XYZ Terrarium tiles. The demo raster is colored from the relief grid; your boatside raster would remain the separate chart draped over it.

## Start it on the Mac

1. In the integration checkout, build with `npm run build`.
2. Set `PALOMA_RELIEF_DIR` to the generated directory containing `provenance.json` and z7–9 tiles, then run `node tools/chart-preview.mjs`.
3. Browse to `http://127.0.0.1:4187/paloma-dashboard/`. Select **3D** in the chart toolbar. Regional view frames the pack; zoom and tilt remain interactive.
4. To recreate the pack, download the official ETOPO 2022 15-arc-second public ERDDAP NetCDF subset containing the `latitude`, `longitude`, and `z` variables, covering 1.8–15° N and 85–73° W. Then run `python tools/build-relief-tiles.py input.nc OUTPUT_DIRECTORY` with NumPy, SciPy and Pillow available. The script verifies extents, signs and every tile’s quantization. Serve the tiles same-origin only and review licences before adding a new source.

## Go/no-go checks before work on the Pi

- Verify private chart/profile parity, WAN-off and truly away-from-Pi offline states, and the restore path on a staging copy. The Pi is unchanged, and its EOX provider remains installed.
- With the actual raster, dry-run three locations in staging: the Cristóbal approach, Gatún Lake, and the Balboa approach. At each, record the chart edition/vertical reference and compare the same charted sounding and fixed geographic ruler endpoints in flat view and in 3D at two pitches. The sounding must stay legible and unchanged; distance and bearing must agree at displayed precision. The mesh is not a source of depth or clearance, and ownship/AIS must remain off the seabed view unless a verified water surface can place them correctly. The [NOAA relief reference](https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/docs/1.2%20ETOPO%202022%20User%20Guide.pdf#page=2) is not the [local chart reference](https://pancanal.com/en/tide-tables/); do not apply a single offset or infer a raster datum from location alone. Record missing coverage as untested rather than substituting the demo raster.
- Verify weather coverage and provider terms before connecting any observed or forecast feed. See [the weather feed and rollout notes](WEATHER-FEED.md).
- Anchor center/radius are preview-only pending atomic server authority validation. In-place route/waypoint mutations are not enabled in the new menu; a route can be edited as a copy.
- Test physical iPhone Safari/PWA and the actual Pi/display. Desktop Chromium/WebKit emulation does not establish GPU or real safe-area/touch performance.
