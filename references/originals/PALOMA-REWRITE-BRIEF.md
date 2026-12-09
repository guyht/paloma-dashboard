# Paloma helm — rebuild plan

Status: proposed
Scope: replace the shell, state and styling of the helm dashboard with a clean,
library-backed Svelte 5 application; port the working chart, weather and Signal K
behaviour rather than re-imagining it.

The current app is a 5,400-line `public/app.js` that builds HTML as strings and
re-finds it by ID, plus a 1,443-line `public/styles.css` holding 699 rules that
describe the same components twice at different breakpoints. Neither is testable
in any meaningful way. The plan below replaces both.

---

## 1. Decision

**Rewrite the shell, port the hard parts.**

Keep (read carefully, port faithfully, do not redesign):

- MapLibre setup, the C-MAP raster source, the chart catalogue fetch
  (`/signalk/v2/api/resources/charts`), layer switching.
- Signal K semantics: which endpoints answer, which 404 anonymously, how deltas
  and SSE arrive, the history API usage.
- The weather field bake behaviour (chart × tint, water only) as the *spec* for
  the new overlay, not necessarily its implementation.
- Design tokens, card spec and the mockups in `paloma-helm-signoff`.
- Signal K plugin packaging, the `/paloma-dashboard/` mount and the kiosk URL.

Delete:

- `public/app.js` entirely.
- `public/styles.css` down to zero, except the token definitions worth moving
  into `lib/theme/tokens.css`.
- Every hand-rolled SVG icon.
- The `.pages` transform pager (replaced by tab panels).

---

## 2. Stack

| Concern | Choice | Version | Why |
| --- | --- | --- | --- |
| Framework | Svelte 5 + Vite | 5.x / 7.x | Already proven here; runes remove the need for a store library |
| Language | TypeScript, `strict` | 5.x | Deltas and units are where type errors actually cost |
| Styling | Tailwind CSS | 4.3 | Utilities for layout; `@theme` holds the tokens once |
| Variants | tailwind-variants + clsx + tailwind-merge | — | Component variants without bespoke CSS, wrapped by `cn()` |
| Primitives | bits-ui | 2.24 | Focus trap, Escape, aria — the things we hand-rolled badly |
| Icons | lucide-svelte | latest | Replaces dozens of hand-written paths |
| Map | maplibre-gl | keep current | It already renders C-MAP correctly |
| GPU layers | deck.gl core/layers/extensions/maplibre | 9.4 | Field raster, masking, blending as library features |
| Contours | d3-contour | 4.x | Marching squares → GeoJSON; replaces hand-written isobars |
| Geo helpers | d3-geo, @turf/turf | 7.x | Bounds, interpolation, point-on-line for labels |
| Colour | d3-scale-chromatic, d3-interpolate | 3.x | Layer ramps instead of hand-picked hex arrays |
| Wind particles | mapbox/webgl-wind (or astrosat/windgl) | git/vendored | GPU particles; the only mature option |
| Sparklines | uPlot | 1.6 | Fast, framework-agnostic; LayerChart 2.0 is the Svelte-native alternative |
| Units | convert-units, wrapped by `lib/units` | 3.x | One tested conversion surface |
| Time | date-fns (or Temporal where available) | 4.x | No hand-written interval maths |
| Validation | zod | 4.x | Deltas and settings validated at the boundary |
| Fonts | @fontsource/space-grotesk, @fontsource/chivo-mono | — | Self-hosted so the helm renders offline |
| Offline | vite-plugin-pwa (Workbox) | latest | Helm must boot with no network |
| Unit tests | vitest, @testing-library/svelte, jsdom | — | Components tested as components |
| E2E | @playwright/test | latest | Runs against `dev/signalk` + voyage simulator |
| A11y | @axe-core/playwright | — | Fails the build on contrast/role regressions |
| Lint/format | Biome | — | One tool; no ESLint/Prettier drift |
| Types | svelte-check, tsc | — | CI gate |
| Dead code | knip | — | Keeps the "delete old code" promise honest |
| Bundles | rollup-plugin-visualizer | — | Evidence for bundle-size decisions |

Deliberately **not** included: a router (tabs are the whole navigation model),
Storybook/Histoire (Playwright visual baselines against the mockups cover the
same need), an HTTP client (native fetch plus one typed wrapper), MSW (the real
dev Signal K server is a better fixture).

---

## 3. Layout

```
src/
  app/
    App.svelte            shell: chrome, tabs, status bar
    state.svelte.ts       mode, page, connection, theme (runes)
  lib/
    ui/                   Button, Chip, Tabs, Dialog, Popover, Sheet (bits-ui + tv)
    theme/tokens.css      the only global stylesheet
    signalk/
      client.ts           fetch + SSE/WS, typed
      schema.ts           zod schemas for paths we consume
      history.ts          /signalk/v2/api/history
    units/format.ts       speed, depth, distance, temperature, pressure
    geo/turf.ts           shared geo helpers
  features/
    chart/                MapView.svelte, layers.ts, tools/
    instruments/          RailCard.svelte, Spark.svelte, cards/*.svelte
    weather/              FieldLayer.ts, Isobars.ts, TimeAxis.svelte
    anchor/               Band.svelte, watch.svelte.ts, alarm.svelte.ts
    history/              History.svelte, playback.svelte.ts
    settings/             Settings.svelte, sources.svelte.ts
  main.ts
e2e/
  helm.spec.ts            shell, modes, tabs
  chart.spec.ts           chart paints, tools present
  anchor.spec.ts          arm/disarm, alarm visibility
  weather.spec.ts         field, isobars, time scrub
  visual/                 screenshot baselines per mockup
dev/signalk/              unchanged; the test fixture
```

Rules: a feature owns its components, state and tests. Cross-feature access goes
through `lib/`. No file imports another feature's internals.

---

## 4. Data layer

- One client, typed, wrapping fetch and the SSE/WS delta stream.
- zod parses at the boundary: unknown paths are dropped and logged, not rendered.
- A single subscription model: components declare the paths they need; the client
  fans out. No module-level `state` object mutated from six places.
- Units conversion happens once, in `lib/units`, at render time. Values stored in
  SI/base units; display units come from Signal K unit preferences.
- History comes from the Signal K history API only — no local ring buffer as the
  primary source.

---

## 5. Weather subsystem

Field:

- `deck.gl` `BitmapLayer` (or `TileLayer` when the grid outgrows one texture),
  mounted through `@deck.gl/maplibre`'s `MapLibreOverlay`.
- Land clipping via `MaskExtension` and a mask layer built from the chart's water
  polygon, instead of baking alpha into every texture.
- Blend against the chart with deck.gl's blend parameters. This is the one piece
  with no drop-in library: it must be owned and tested.

Isobars:

- `d3-contour` over the pressure grid → GeoJSON MultiPolygons → MapLibre line
  layer.
- Pressure labels via `symbol-placement: line`, so text follows the curve.

Particles:

- `webgl-wind` as a MapLibre custom layer, layered above the field and below
  isobars.

Acceptance criteria:

1. Contours match the hand-written implementation within one contour interval on
   the same grid — compared by rasterising both and diffing, not by eye.
2. Field renders with land fully transparent and no chart bleed at coastlines.
3. Opacity slider 0–100 % with the per-mode default (sail → wind, anchor → swell).
4. **Frame time measured on the actual Pi** at 1024×768 under 8 ms with the field
   plus isobars plus chart. This is a gate, not a nice-to-have.

---

## 6. Testing

| Level | Tool | Gate |
| --- | --- | --- |
| Unit | vitest | units, contour generation, geo helpers, state transitions |
| Component | vitest + Testing Library | RailCard renders values, empty and stale states |
| E2E | Playwright vs `dev/signalk` | modes, tabs, anchor arm/disarm, weather scrub |
| Visual | Playwright `toHaveScreenshot` | each mockup page at 1024×768 and 390×844, day and night |
| A11y | axe-core in Playwright | contrast, roles, focus order |
| Perf | a Playwright timing probe on the Pi | chart + field frame budget |

The visual baselines are the answer to "does it match the design": the mockups
are already in the repo as the source of truth, so the test compares against
them instead of against my memory of them.

---

## 7. Phases

1. **Scaffold** — repo hygiene, Vite/Svelte 5/TS strict, Tailwind, tokens, Biome,
   Vitest, Playwright, dev server. Exit: an empty shell boots on the helm and the
   e2e smoke test passes against `dev/signalk`.
2. **Shell** — header, mode switch, tabs, status bar, connection chip. Exit:
   visual baseline matches the mockup header; axe clean.
3. **Chart** — port MapView, catalogue, layers, tools. Exit: C-MAP paints,
   soundings visible, tools present, frame budget met.
4. **Instruments** — RailCard, Spark, six cards. Exit: six cards fit 1024×768
   with overflow 0 and match the mockups.
5. **Anchor** — band, watch state, alarm outside any transform. Exit: alarm
   visible over an open dialog (the regression the old code had).
6. **Weather** — field, isobars, time axis, history playback. Exit: the four
   acceptance criteria in §5.
7. **Settings, menu, dialogs** — bits-ui Dialog/Popover. Exit: settings no longer
   appear under the anchor band.
8. **Cut over** — delete `app.js` and `styles.css`, ship PWA, verify on the helm
   from a separate client, keep the plugin packaging.

---

## 8. Risks

- **deck.gl on the Pi.** The current bake is cheap; deck.gl plus masking may not
  be, on a Pi's GPU. Mitigation: spike at phase 1, measure on the device, and be
  prepared to keep the baked-texture path with `d3-contour` isobars.
- **Chart port.** The working chart code is the least documented in the repo.
  Mitigation: port it in one sitting with the old file open; do not paraphrase.
- **webgl-wind maintenance.** Vendored, not depended on. Mitigation: pin a fork,
  keep our adaptor thin.
- **Visual drift during the rebuild.** Mitigation: build behind the existing URL
  with a feature flag, so the old helm remains the fallback until phase 8.


---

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
