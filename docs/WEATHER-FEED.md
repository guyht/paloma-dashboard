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
