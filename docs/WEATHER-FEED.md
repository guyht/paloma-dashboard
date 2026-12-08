# Weather overlays

Open **Weather** from the chart controls. The default **Synthetic preview**
is a fixed Caribbean animation, not predictions or observations. Wind, peak
gusts, significant wave height and surface-current speed have separate
scales. Wind and currents use short animated trails pointing **toward** the motion;
reduced-motion, stale, offline or slow clients use static arrows. Particle
motion shows direction and relative speed, not travel time. Marine wind
reports name the direction wind comes **from**. Radar and Lightning are
disabled unless the feed includes them. Compare mode shows weather on the
primary MapLibre chart only. Weather does not change the chart camera,
route or anchor watch.

Open **Feed**, enter a manifest URL, then **Load feed**. The selection is stored
locally in this browser. **Use preview** returns to the demonstration. The
dashboard does not bundle a weather provider or send Signal K credentials.
Use a same-origin endpoint or HTTPS with CORS and no browser-facing secrets.
Load the feed again to get an updated manifest. Frames use a bounded memory
cache, not the chart's offline tile cache. Missing, offline and out-of-coverage
states don't silently fall back to the demonstration.

## Contract v1

A weather provider adapter can normalize data into this JSON interchange:

~~~json
{
  "v": 1,
  "source": "Your Forecast Provider",
  "maxAgeMinutes": 720,
  "layers": {
    "wind": {
      "run": "2026-12-01T00:00:00Z",
      "bounds": [-85, 4, -70, 17],
      "width": 2,
      "height": 2,
      "frames": [
        { "valid": "2026-12-01T00:00:00Z", "url": "wind-00.json" },
        { "valid": "2026-12-01T03:00:00Z", "url": "wind-03.json" }
      ]
    }
  }
}
~~~

Bounds are [west, south, east, north], EPSG:4326. Grids are inclusive at
the bounds, first row north, first cell west. For a first deployment use
regional windows away from the antimeridian and keep grid dimensions modest
(e.g. 80×50). The chart does not infer accuracy from interpolation. Frame
times are strictly ascending UTC; each forecast layer has exactly one model
run. Forecast frames blend within that run for gaps of at most six hours.
Observed layers step at the reported timestamps and do not blend.

| Layer | JSON frame |
| --- | --- |
| wind | values and north arrays: eastward and northward components in m/s |
| gust | values array: peak speed in m/s |
| wave | values array: significant wave height in m |
| current | values and north arrays: east/north components in m/s; mask all land cells upstream |
| pressure | values array: mean sea-level pressure in hPa (accepted 850–1100); drives the Isobars overlay at 4 hPa |
| precip | values array: precipitation rate in mm/h (accepted 0–200) |
| wavePeriod, swellPeriod | values array: period in seconds |
| waveDirection, swellDirection | values array: direction in degrees true (0–360) |
| swell | values array: significant swell height in m |
| radar | values array: reflectivity in dBZ; no run, valid time is observation time |
| lightning | points array of [longitude, latitude, UTC timestamp] for detections in the preceding 15 minutes; no grid or run |

Use JSON null for missing or masked cells, never zero. Grids support at
most 512×512 cells, each layer at most 144 frames, and lightning at most
3,000 points in one frame. URLs are resolved relative to the manifest;
frame URLs should be immutable and carry run or observation time.
Credentialled URLs and redirects are rejected. Pick a maximum age suitable
for the source cadence: forecast age uses the run and observation age uses
the latest frame. The panel shows the exact selected UTC frame and the
latest source age. Neither missing radar nor an empty lightning frame
establishes safe conditions.

## Field renderer

The drawn grid is one colourised raster, not a WMS layer. `src/weather-field.ts` bakes it as `chart × tint` per pixel, with alpha 0 wherever the chart underneath is land, and the map draws that texture at `raster-opacity`. Drawing `chart × tint` over the chart at opacity *a* is exactly a multiply at *a*, so:

- contours, soundings and coastline stay dark through the wash (a dark chart pixel times a tint is still dark);
- land is never tinted, because its alpha is 0;
- the opacity slider (0–100 %, default 55 %, remembered per browser) is a paint property, so no rebake is needed to change it;
- the chart sample is cached per view, and the baked texture per frame, so a time change cross-fades two cached textures over 200 ms instead of flashing.

Without a readable chart under the view the field is not painted at all — the drawer says it is waiting for the chart rather than tinting unverified land. While the timeline is being dragged the nearest frame is shown at half resolution and the particle flow pauses; the 260 ms settle repaints at full resolution.

## Panama feed rollout (not connected in this build)

1. Use the [Signal K Weather API](https://demo.signalk.org/documentation/Developing/REST_APIs/Weather_API.html) for its configured-provider point forecasts, observations and warnings, and normal Signal K data for actual ON-BOAT wind. Discover the provider list on the authorized Pi and verify where it covers before relying on it. It is not a regional gridded archive.
2. Pilot a regional 72-hour [NOAA GFS](https://nomads.ncep.noaa.gov/info.php?page=gribfilter) wind/gust grid. Evaluate [ECMWF WAM open data](https://www.ecmwf.int/en/forecasts/datasets/open-data) for significant wave height and [Copernicus Marine SMOC](https://data.marine.copernicus.eu/product/GLOBAL_ANALYSISFORECAST_PHY_001_024/description) for surface currents, subject to account and redistribution terms. Preserve real resolution, run and valid time. Use native east/north components and ocean masks; do not generate a grid from sparse station reports. Process raw GRIB/NetCDF off-Pi; publish atomic regional frame sets to a same-origin, read-only cache. Pilot budgets: two complete forecast runs, 200 MB Pi maximum and 50 MB browser for explicit saved packs (persistent weather packs are not implemented here).
3. Verify radar around Colón, Linton and San Blas against [ACP](https://pancanal.com/radar-meteorologico/) and [IMHPA](https://www.imhpa.gob.pa/es/radar-meteorologico). [RainViewer](https://www.rainviewer.com/api/transition-faq.html) offers limited observed raster tiles, not the dBZ JSON input shown above. Integrate as its own native tile source after verifying rights and coverage; don't reverse-engineer that palette into measurements. Evaluate NOAA GOES-19 [GLM](https://www.ncei.noaa.gov/products/goes-terrestrial-weather-abi-glm) for observed regional lightning. It is a satellite detector, not verified GPS ground strikes. Keep [IMHPA warnings](https://www.imhpa.gob.pa/es/avisos) independently available. Treat missing or old frames as unavailable, not clear skies. Do not claim live coverage until measured on real frames.
4. Next overlay: wave direction and swell period, with separate total-sea and swell metadata. Physical iPhone, PWA, Pi and WAN-off testing are required before making weather or 3D part of a boatside release.

## Isobars overlay

`Isobars` in the weather drawer is independent of the selected field. When it
is on, the pressure layer is contoured at 4 hPa intervals and drawn above the
colour field and below the wind/current glyphs; numbers are placed in screen
space, skipping any chip that would overlap an existing label or a centre
badge. An `L`/`H` badge is drawn only where the grid has a genuine closed local
extremum with a ring prominence of at least 0.05 hPa, so a slope or a flat cell
produces no marker. Toggling isobars never repaints the field raster.

## Pi and EOX runbook gate

The actual Pi catalogue and provider identity have not been reverified in this work. EOX was a provider in an earlier inventory, not application code. Once authorised and at a safe maintenance window: inventory only exact active provider/config/cache; back up its settings and identify shared tiles; verify the replacement, offline region restore, two remaining sources, boat alarms/position and the previous dashboard over trusted HTTPS (including a WAN-off rehearsal). Only then disable/remove the exact EOX provider, keep its cache for rollback unless separately cleared, and verify a fresh catalogue correctly changes old single and paired EOX selections. Do not purge shared chart storage or restart underway.
