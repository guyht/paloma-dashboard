# Parity spec — gennetay/paloma dash, Freeboard-SK, Windy

Goal: the helm does everything the previous dashboard did, plus the chart
features Freeboard-SK users rely on, plus weather that reads like Windy.

Three reference points, and they mean different things:

- **gennetay/paloma dash** — the previous generation of this helm. Parity here is
  a list of pages and panels.
- **Freeboard-SK** — parity here is *chart features*: what you can do on the
  chart, not configurable dashboards.
- **Windy** — parity here is *weather rendering*: layers, timeline, motion.

Everything below is grounded in what this boat actually serves. Where a feature
needs data the boat does not publish, that is stated rather than assumed.

## Data the boat already serves

| Source | What it gives |
| --- | --- |
| `/signalk/v1/api/vessels/self` | 95 electrical paths, navigation, environment, tanks, propulsion |
| `/signalk/v2/api/resources/charts` | 13 chart sources incl. C-MAP, Navionics, satellite, **eumetsat-lightning**, **nws-radar-caribbean**, **rainviewer-radar** |
| `/signalk/v1/api/vessels/self/track` | recorded track with timestamps |
| `/signalk/v2/api/history/values` | historical series per path (used by History) |
| `/signalk/v2/api/resources/{routes,waypoints}` | route and waypoint resources (writable) |
| baked weather manifest | wind, swell, rain, pressure frames |

Two asks in the brief are therefore **UI-only**: lightning and radar are already
served as chart sources.

## 1. Chart — Freeboard parity

| Feature | State | Work |
| --- | --- | --- |
| Base chart selection | done | — |
| Vessel marker with heading | done | — |
| Own track | done | — |
| AIS targets | done | static list; needs CPA/TCPA and a target panel |
| Lightning overlay | **done** | toggles from the Overlays control |
| Radar overlay | **done** | toggles from the Overlays control |
| Range and bearing measure | not built | new tool: two taps, distance + bearing readout |
| Course predictor / heading line | partial | vessel has a stub; needs NIC (course made good) |
| Laylines | not built | needs polar or a fixed TWA; simplest is a fixed angle option |
| Waypoint and route display | done | draws from resources |
| **Route editing** | not built | create/insert/move/delete waypoints, write to resources |
| Notes / marks | not built | waypoint resources with a `notes` field |
| Chart notes (paper-chart style) | not built | local store keyed by position |
| Anchor circle and drag alarm | done | band, radius, drift |
| Tides on chart | partial | station prediction exists; needs chart overlay |

Chart feature order: measure → route editing → AIS target panel → laylines.

## 2. Weather — Windy parity

| Feature | State | Work |
| --- | --- | --- |
| Layer selection | done | wind, swell, rain, pressure |
| Field tint per layer | done | single-texture raster |
| **Full layer set** | partial | add temperature, cloud, gust, waves, currents to the feed |
| **Timeline scrub and playback** | partial | frames exist; needs play/step control and time label sync |
| **Particle motion (wind streamlines)** | not built | `webgl-wind`; the visual signature of Windy |
| Isobars with labels | not built | `d3-contour` + line-placed labels |
| Wind barbs / arrows at grid points | not built | symbols styled per speed |
| Forecast vs observed | not built | observations from boat sensors, forecast from the field |
| Radar/lightning time match | not built | tie overlay frames to the timeline |

Weather order: particle motion → isobars → full layer set → playback.

## 3. Energy

| Feature | State |
| --- | --- |
| House bank: SOC, V, A, W, temperature | done |
| Time remaining / charging state | done |
| Three MPPT controllers, live power and today/yesterday yield | done |
| Solar totals, shore source | done |
| Shunt: consumed, discharged, since full, lifetime | done (units corrected: coulombs, joules, kelvin) |
| Overnight projection to sunrise | done |
| **24 h history chart of bank power and SOC** | not built |
| **Per-circuit consumption breakdown** | not buildable — the boat publishes no per-circuit metering |
| Inverter/charger detail | partial — Venus publishes AC source only |

## 4. Vessel

| Feature | State |
| --- | --- |
| Identity, dimensions, tanks, engine | done |
| **Systems: pumps, generator, watermaker** | not built |
| **Sensor list with freshness** | not built |
| **Alarms and notification settings** | not built |

## 5. Records and planning

| Feature | State |
| --- | --- |
| History panel (uPlot, per-path) | done |
| Tides: station prediction and validation | done |
| **Trip log / distance run** | not built |
| **Route from a planned track, ETA per leg** | partial |

## Build order

1. **Energy history chart** — the page's last hole, and the data is one call away.
2. **Chart measure** — smallest Freeboard feature that is genuinely missing.
3. **Route editing** — the largest chart gap, and it writes real resources.
4. **Weather particle motion** — the Windy signature; highest visual payoff.
5. **Full weather layer set** — feed work, then it appears automatically.
6. **AIS target panel** — CPA/TCPA and details on tap.
7. **Vessel systems and alarms**.
8. **Laylines, notes, trip log** — the long tail.

## Rules that do not change

- Every number is a real path. A missing value renders a dash; it never becomes a
  zero, because a zero reads as a healthy reading.
- Units are explicit at the boundary: kelvin, joules and coulombs arrive from
  Signal K and are converted once, in `features/*/model.ts`, with tests.
- Absolute API paths only. A relative one resolves against `/paloma-dashboard/`
  and 404s — which is exactly how AIS, routes and track were silently empty.
- No feature is called done until it is deployed and seen on the helm.
