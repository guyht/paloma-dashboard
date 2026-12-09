# 03 — Weather experience: audit and redesign spec

Read-only audit of the Paloma helm dashboard weather feature.
Live: `https://paloma.manee-beaufort.ts.net:3000/anchor-watch-paloma/`
Evidence: `analysis/weather-reference-capture.png`, `analysis/weather-drawer-default-preview.png`

---

## 0. Source-of-truth note (read this first)

Three trees disagree about what "the weather feature" is:

| Tree | Weather UI | Point forecast | Build bytes |
| --- | --- | --- | --- |
| `paloma-chart-overhaul-20261201/integration` (Dec 1) | tab row `Wind/Gusts/Waves/Currents/Radar/Lightning`, `Feed`/`Close`, Play, slider, legend row, status line | **no** | 1,214,593 |
| `gennetay-dash/.off8-private/candidate` (Dec 4–5) | `Wind ▾` layer menu, `Info`, `×`, marker, `Now`, spot-forecast panel | **yes** (`weather-point.ts`) | 1,256,557 |
| **what the Pi actually serves** | matches the candidate generation | **yes** | **1,256,557**, sha256 `704ba00f…` |

Verification: `curl …/build/dashboard.js` returns 1,256,557 B containing `Spot forecast`,
`Tap chart for a spot forecast`, `pickPoint`, `weather-layer-menu`, `Weather color strength`,
`ECMWF attribution and licence`. The same bytes are byte-identical to
`.off21/local/package-rc1/build/dashboard.js`. The integration checkout is an earlier
revision of the same feature and does **not** contain the point forecast.

Caveat: the browser harness in this session proxies the live URL to a local mirror at
`127.0.0.1:8099` that serves the **older** (integration) build, so interactive clicks here
exercise the old drawer. The code paths below are cited from the deployed generation
(`.off8-private/candidate/src/weather*.ts`), cross-checked against the deployed bundle, and
the visual judgement is from the captured reference (`dash_02_weather.png`), which shows the
deployed UI.

---

## 1. What renders today

### 1.1 Data source

`weather/manifest.json` (contract v1, `docs/WEATHER-FEED.md`). Live contents, fetched
2026-12-07 21:08Z:

```
source: "Paloma marine forecast"   maxAgeMinutes: 720
wind    61×53  bounds [-85, 4, -70, 17]  run 2026-12-07T12Z  25 frames @3h  → +72h   NOAA/NCEP GFS 0.25°
gust    61×53  same bounds                run 2026-12-07T12Z  25 frames @3h  → +72h   NOAA/NCEP GFS 0.25°
wave    61×53  same bounds                run 2026-12-01T12Z  25 frames @3h  → +72h   ECMWF IFS 0.25° Open Data
current 61×53  same bounds                run 2026-12-01T12Z  25 frames @3h  → +72h   ECMWF IFS 0.25° Open Data
variants: wave + current × 11 regions (caribbean, NE Pacific, central-america-pacific,
          west-atlantic, 6 world tiles, world)
```

* **Wind and gust are fresh** (run 12Z today, 9 h old, inside the 12 h `maxAgeMinutes`).
* **Wave and current are six days stale.** `20261201T12Z` is the last adaptive run that
  exists — every later probe (`20261202T12Z`, `20261205T12Z`, `20261206T12Z`,
  `20261207T00Z`, `20261207T12Z`) returns 404. The manifest was rewritten today (Last-Modified
  17:06Z) and still points at the Dec 1 run, so the ECMWF producer has been failing silently
  for six days while the NOAA producer kept working. The UI correctly labels these
  `Stale forecast` (`status()`, `weather-data.ts:126`), but nothing surfaces *why*.
* **No pressure/isobar, rain, visibility, sea temperature or radar/lightning layer exists.**
  `layerIds = ['wind','gust','wave','current','radar','lightning']`; radar and lightning are
  disabled unless a custom feed supplies them, and the Paloma feed does not.
* Values are metres/second east/north components for wind and current, m/s scalar for gust,
  metres for wave (`parseFrame`, `weather-data.ts:72-96`). Conversion to knots happens at
  paint/read time (`toKn = 1.94384449`).

There is no Windy iframe and no Open-Meteo call anywhere in the deployed bundle
(`grep -c windy|iframe|open-meteo` → 0). The older `gennetay-dash/dash/app.js` did call
Open-Meteo for a separate "Environment" page; that page is gone (`// Only tides remain after
removing the weather page`, `dash/app.js:1245`) and is not part of this build.

### 1.2 Update cadence

* The client fetches the manifest on every drawer open (`load()`, `weather.ts:379`), on
  `online`, and on `Feed → Load feed`. There is **no timer and no polling**; a drawer left
  open all watch keeps its manifest until reopened.
* Each layer has exactly one model run; frames are immutable URLs carrying run and hour
  (`model-v2/noaa/runs/20261207T12Z/wind-012.json`).
* Fetches use `cache:'no-store'`, `credentials:'omit'`, `redirect:'error'`, a 12 s deadline,
  a 1 MB manifest cap and a 12 MB frame cap (`fetchJSON`, `weather.ts:409`).
* Playback advances over a fixed **12 s wall clock regardless of frame count**
  (`clock = performance.now() - position*12_000`, `start()`, `weather.ts:756`): 72 h of
  forecast in 12 s, i.e. 6 h per second, with the label repainting every 65–115 ms.

### 1.3 What is cached

* **Browser: memory only.** `frames: Map`, key `layerKey:url:valid`, LRU capped at **8**
  frames (`getFrame`, `weather.ts:435-445`). Cleared on `load()`/`clear()`; survives
  open/close. No IndexedDB, no Cache API, no service-worker entry — the docs are explicit
  that weather uses "a bounded memory cache, not the chart's offline tile cache"
  (`WEATHER-FEED.md:19`). Offline = no weather at all.
* **Pi: static read-only `model-v2/` tree.** This is the only copy of the frames; the fetcher
  is not in any of the three repos (the docs still call the Panama feed "not connected in
  this build", `WEATHER-FEED.md:73`). Nothing in the repo documents the directory, its
  retention, or how to rebuild it — a wipe means waiting for the next model run, and for the
  ECMWF side that is currently never.

### 1.4 Layers that exist

`labels = {wind, gust, wave, current, radar, lightning}` (`weather.ts:19`). Selection is a
`<details>` menu captioned with the active layer; disabled entries are titled "Not supplied
by this feed". A separate **Measured wind** tab swaps the pane for Signal K station
observations (`weather-observation`), which is the only observed data in the feature.

### 1.5 What the timeline scrubber actually controls

`input[type=range] 0…1000` → `position` → `timeline(layer, position)` (`weather-data.ts:183`):

1. Map `position` linearly onto `[firstFrame.valid, lastFrame.valid]`.
2. Find the bracketing frames `a`, `b`.
3. If the layer is a forecast, the gap is ≤ 6 h and the target is past `a`, return
   `{a, b, mix}` — the renderer samples **both grids and lerps per pixel**
   (`vectorAt`, `weather.ts:539`). So the scrubber resolves to any minute, not just the
   3-hourly steps.
4. Observed layers (`radar`, `lightning`, and any `kind:'observed'`) step, never blend.

So: the scrubber selects an **absolute forecast valid time**, interpolated between 3-hourly
GFS frames, and both the raster and the streamline field follow it. Play sweeps the same
axis. `Now` clears the selection and returns to wall clock.

### 1.6 Is there a point forecast on tap?

**Yes, in the deployed build.** Path: `chartStage` pointer handler in `public/app.js` →
`window.PalomaWeather.pickPoint(x, y)` → `PointForecast.choose()` (`weather-point.ts:116`) →
`map.unproject` → `setPoint` → `refresh()`.

The panel shows:
* coordinates to 5 dp, and the selected hour as `Mon 4:02 PM`;
* **Wind** (`12.1 kn from NNE (22°)`), **Gusts**, **Wave height** (`1.4 m`), **Current**
  (`0.4 kn toward SW`), each sampled bilinearly at that point and hour, with the same
  a/b blend as the raster;
* a `24h outlook` `<details>` with Wind & gusts / Sea state tabs, fetching up to 4 native
  steps × 2 parameters into a table.

It refuses to read while the timeline is playing ("Pause the timeline to read this point"),
in 3D, or while another tool panel is open, and it does **not** fetch a point forecast from a
provider — everything is interpolated out of the same two grids already in memory.

---

## 2. Why it reads weak

Reference capture: 1024×768, chart pane ≈ 610×645 px, 35 m anchor radius filling the pane
(≈ 40 m across), 10 nm scale bar.

### 2.1 The root cause: the viewport is smaller than one model cell

The grid is 0.25° ≈ **28 km** per cell. The chart at anchor zoom spans **~40 m**. The entire
viewport therefore sits inside a single cell: one flat colour, one wind vector, every
streamline identical. No amount of palette tuning fixes this — at anchor zoom the field
carries no spatial information at all. The teal wash in the capture *is* that one cell's
colour, and the "small blue arrows" are 160 streamlines all pointing the same way.

This is why Windy looks rich and Paloma looks broken: Windy is read at 100–1000 km, where a
0.25° field has 4–40 cells across the screen.

### 2.2 Colour: low wind makes the chart dirtier, not clearer

`scales.wind` (`weather.ts:15`) starts at `#112348` (near-black navy) for 0 kn, with
`colorize` writing alpha **109/255** below the second stop and **154/255** above
(`weather.ts:62`), multiplied by `raster-opacity 0.66` (`colorOpacity`, `weather.ts:124`,
`canvas()`, `weather.ts:340`). Effective alpha over the chart: **≈28%** at 0–5 kn, ≈40% above.

Consequences:
* Calm and light air paint a **dark navy scrim** over a mid-teal chart. There is no
  "calm = transparent" rule — radar has one (`if(id==='radar' && value<stops[0]) return`),
  wind does not.
* Mid-ramp `#23b9ab` (teal, 10 kn) is within a few percent of the chart's own water colour,
  so the 8–12 kn band is invisible.
* `#c6d756` (yellow-green, 20–30 kn) collides with the chart's land fill, so strong wind over
  land reads as land.
* No luminance floor and no outline, so the field has no edge anywhere.

### 2.3 Marks: sub-pixel, uncoloured, speed-blind

* Streamlines are a filled tapered ribbon with half-width `max(.38, .65*scale)` px
  (`paintStreamline`, `weather.ts:489`) — **0.65 px half-width, 1.3 px total** at DPR 1,
  over a 3.5 px near-black halo. At 1.5–2 m from a 10" iPad that is a grey hairline, and the
  halo is what the eye actually resolves.
* Colour is constant `#f8fff1` with an alpha ramp 0.16 → 0.96. **Speed is not encoded in the
  mark** — only length, 15 + 13·phase + min(9, speed/2) px, so 8 kn and 25 kn differ by a few
  pixels.
* Density: `flowBudget` caps at **160 particles** for the whole pane (`weather-flow.ts:7`),
  ~1 per 4,000 px², ≈90 px mean spacing at 1024×768. The capture shows roughly one mark per
  60–80 px.
* Static fallback (reduced motion, 3D, slow device) is worse: 64–76 px spacing, 7–13 px
  arrows, 1.45 px line, 0.72–1.0 opacity (`drawVectors`, `weather.ts:708`).

### 2.4 No legend, no units, no scale on screen

The legend (6 colour swatches + `kn · direction of flow`) exists but lives inside the
**Info** panel, hidden by default (`infoHost.hidden = true`, `weather.ts:187`). At the helm
the visible furniture is: `Wind ▾`, one timestamp, `Info`, `×`, `▶`, a track, `Now`. Nothing
states knots, nothing maps colour to speed, nothing says whether the frame is forecast or
observed. The freshness badge only appears inside the same panel.

### 2.5 Timeline is a bare slider

One centred label (`Mon 4:02 PM`, 13 px). No day boundaries, no 6-hourly ticks, no sunrise/
sunset, no distinction between the 3-hourly model steps and interpolated minutes, no ±1 h
nudge, no "now" tick on the track. Play is a `▶` glyph with no scrub feedback; a 72 h sweep
takes 12 s and cannot be slowed. The capture's track is a plain 300 px groove with a 24 px
thumb — the only cue that it is a timeline is the single time string.

### 2.6 Gesture conflict

The whole chart is the spot-forecast target (`pickPoint` on stage click) while the same
surface is pan/zoom. The only affordance is the transient hint "Tap chart for a spot
forecast." (`refreshCoverage`, `weather.ts:812`), which disappears once a point is set. In
practice a pan that ends on a tap drops a pin.

### 2.7 Summary of legibility failures

| Failure | Measured | Effect |
| --- | --- | --- |
| Viewport < 1 model cell | 40 m view vs 28 km cell | field is one flat colour; no information |
| Calm paints dark | 28% navy at 0–5 kn | chart dimmed, weather unreadable |
| Mid-ramp ≈ chart water | ΔE small at 8–12 kn | field invisible in the common case |
| Mark width | 1.3 px + 3.5 px halo | reads as grey dashes, not flow |
| No speed in marks | length varies ≤9 px | 8 kn ≈ 25 kn |
| Legend hidden | behind Info | no units at a glance |
| Sparse density | 160 particles/pane | confetti, not a field |
| Bare timeline | 1 label, 0 ticks | can't find "tomorrow morning" |

---

## 3. Windy reference bar vs Paloma capability

| Windy element | Feasible on Paloma? | Data needed | Status |
| --- | --- | --- | --- |
| Full-bleed colour-ramped field | Yes | wind u/v grid | **exists**, needs ramp + zoom logic |
| Isobar / pressure layer | Yes | GFS PRMSL 0.25°, 1 grid/frame (~15 KB) | **new fetch**, same provider |
| Discrete time scrubber + play + day/time labels | Yes | frame timestamps | **exists**, needs ticks |
| Tap-anywhere popup: wind/gust/dir/waves/rain at that point+hour | Mostly | wind/gust/wave/current exist; **rain missing** | 4/5 exists |
| Saved favourite spots | Yes | none (localStorage) | **UI only** |
| Legend stating units | Yes | scale table | **exists**, hidden behind Info |
| Rain/precip layer | Yes | GFS APCP or ECMWF tp (~14 KB/frame) | **new fetch** |
| Radar / lightning | Not now | new provider (RainViewer / ACP / GOES GLM), rights review | **new data + licence** |
| Swell period + direction | Blocked | ECMWF WAM mwd/mwp | **producer dead since Dec 1** |

So: **five of seven** Windy elements are presentation work on data already on the Pi; two
need one extra GFS field each; radar/lightning are a new provider decision.

---

## 4. Redesign spec

### Tier 1 — must-have this season (no new fetch)

1. **Zoom-aware field.** Do not paint the raster when the viewport spans < 1.5 grid cells.
   Replace it with an "area forecast" chip: the cell value (`14 kn E · 0.25° cell`), the
   model name and the run age. *Data: existing grid + `map.getBounds()`; no new fetch.*
2. **A ramp that works over a chart.** Calm → fully transparent; luminance-floored 7-stop
   ramp (transparent, `#2f7fa8`, `#25b0a6`, `#9fd45c`, `#f2c53d`, `#e8703f`, `#b03fa0`);
   minimum 45% alpha only above 10 kn; draw the field **under** chart linework, never over
   soundings. *Data: palette only.*
3. **Persistent legend.** 12 px minimum, 4 named bands with unit (`0–5 calm`, `5–12`,
   `12–20`, `20+ kn`), always visible under the timeline, plus `Forecast · run 12Z · 9 h old`.
   *Data: existing `scales` + `status()`.*
4. **Marks that encode speed.** Colour each streamline from the same ramp (sample the palette
   per particle) and scale width 1–3 px with speed; floor at 2 px at DPR 2; keep the halo only
   on the head. *Data: existing field.*
5. **A real timeline.** Day-boundary ticks with `Tue`/`Wed` labels, 6-hourly minor ticks,
   a `now` marker, tap-to-step one model frame, and Play speed 12 s / 24 s / 48 s. *Data:
   existing frame timestamps.*
6. **Anchored spot popup.** Move the reading to a callout at the tapped point (offset, flip at
   edges) instead of a fixed panel; require a 250 ms press-and-release with <8 px travel so
   pans don't drop pins; keep the 24 h table. *Data: existing.*
7. **Stale honesty.** When a layer is stale, say `Wave · model run 6 d old — not current` in
   the legend band, not only in the badge. *Data: `status()`.*

### Tier 2 — next (one extra GFS field or producer fix)

8. **Isobars.** Add `pressure` (MSLP, hPa) to the manifest and paint 4 hPa contours with
   labels every 8 hPa. *Needs: one new 61×53 grid per frame from the same NOMADS GFS filter,
   ~15 KB/frame, ~375 KB per run.*
9. **Rain.** `precip` layer (mm/h), 6-stop transparent ramp, stepped not blended. *Needs: one
   new GFS APCP grid per frame (~14 KB).*
10. **Wave direction + period.** Two more grids per wave frame. *Needs: the ECMWF adaptive
    producer fixed first — it has produced nothing since 2026-12-01.*
11. **7-day horizon.** Extend wind/gust to +168 h at 6 h steps (25 → 29 frames). *Needs: a
    longer GFS range in the same fetch; +4 frames ≈ +180 KB per layer.*
12. **Saved spots.** Star the current point, keep `{name, lat, lon}` in `localStorage`, render
    each as a one-line 24 h summary from the in-memory grids. *Needs: no server work.*
13. **Colourblind/motion fallback.** Static arrows coloured by the ramp (not white) so the
    reduced-motion path carries the same information. *Needs: existing field.*

### Tier 3 — later (new providers or storage)

14. **Radar** as a native raster tile source (RainViewer limited tiles, or ACP/IMHPA for
    Colón/Linton/San Blas). *Needs: new provider, rights check, separate tile pipeline; not a
    dBZ JSON layer.*
15. **Lightning** from GOES-19 GLM, as an observed points layer with the existing 15-minute
    window contract. *Needs: new provider.*
16. **Higher-resolution currents** for anchorage swing planning (Copernicus SMOC). *Needs: a
    new model + account; much larger Pi footprint than the current 3 MB/run.*
17. **Offline weather packs.** IndexedDB pack per region, ~50 MB budget already named in
    `WEATHER-FEED.md`. *Needs: a new storage layer + eviction policy.*

---

## 5. The numbers

### 5.1 Payload (measured on the live origin)

| Frame | Bytes | Grid | Notes |
| --- | --- | --- | --- |
| `wind-000.json` | 44,341 | 61×53, u+v | 6,466 numbers, ~6.9 B each |
| `gust-000.json` | 13,835 | 61×53, scalar | |
| `wave-000.json` | 18,160 | 61×53, scalar | |
| `current-000.json` | 38,603 | 61×53, u+v | |

* One complete run set (4 layers × 25 frames) ≈ **2.9 MB**; the 11 wave/current variants add
  ≈ **10 MB**. Against the documented 200 MB Pi budget this is 6%, and ~12 MB/day at a 6 h
  refresh.
* Resolution is already native (0.25° = 61×53 over 15°×13°). Going to 0.05° would be 301×261
  = 78,600 cells → ~530 KB/frame, 13 MB per layer-run (4.5×), for detail the 28 km model does
  not contain. **The grid is right; the presentation is wrong.**
* Compression is available: the same server returned 355,768 B for a 1,256,557 B JS file when
  `Accept-Encoding` was offered. Gzipping the JSON would take 44 KB → ~18 KB per wind frame.

### 5.2 Draw cost (measured, Chromium, Apple Silicon, 1024×768 pane)

Benchmarked with the actual inner loops (`sample` + `colorize`, `traceTail` + tapered fill):

| Operation | Time |
| --- | --- |
| Colour raster 272×196 = 53,312 px, bilinear sample + palette LUT | **1.84 ms** |
| 160 tapered gradient streamlines on an 864×456 canvas | **1.11 ms** |
| 300 stroked arrow glyphs, one path | **0.53 ms** |
| Whole weather frame (raster + flow) | **≈3 ms** |

Per-particle work: 3 field samples per advance + an 8-step tail × 2 samples = **19 bilinear
samples/particle**, 160 × 19 = **3,040 samples per frame** ≈ 91k samples/s at 30 fps.

Scaling: an iPad A-series is ~3× this machine → ~9 ms/frame, comfortably 30 fps. A Pi 4
(Cortex-A72, ~10× slower single-core) browsing the dashboard → ~30 ms/frame, i.e. **20–25
fps**, which is exactly why `flowBudget` caps the canvas area at 485,000 px and why the tier
logic drops to 66% particles and 20 fps after six slow frames (`weather.ts:669-676`).

Memory: 8 cached frames × 2 Float32 arrays × 3,233 cells × 4 B ≈ **207 KB**; at the 512×512
contract maximum a single frame is 2 MB, so the worst case cache is ~16 MB.

### 5.3 Cost of adding isobars (the one new field with the best payoff)

One extra 61×53 scalar grid per frame: ~15 KB JSON, 25 frames = **375 KB per run**, and a
marching-squares pass over 3,233 cells at 4 hPa intervals — well under 1 ms, drawn as a
GeoJSON line layer so MapLibre handles it in the same frame. This is the cheapest single
upgrade available and it is the element that makes a wind field explain itself.

---

## 6. Risks / things that will bite

* **Wave and current have been dead for six days** and the UI only whispers it. Fix the
  producer before designing anything that depends on sea state.
* The **weather fetcher is not in any repo**. No one can rebuild `model-v2/` from source, and
  the runtime directory must not be wiped — it is the only copy.
* **At anchor zoom the feature cannot work.** Any redesign that doesn't gate on
  viewport-vs-cell size will look broken no matter how good the palette is.
* The harness mirror serves a stale bundle; verify UI claims against `build/dashboard.js`
  bytes, not against a proxied page.
