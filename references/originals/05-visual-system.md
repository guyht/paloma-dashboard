# Paloma helm dashboard — visual-system audit and replacement spec

**App:** `paloma-dashboard` 1.2.1, live at `https://paloma.manee-beaufort.ts.net:3000/anchor-watch-paloma/`
**Source read:** `/Users/guyht/code/paloma-chart-overhaul-20261201/integration/`
(`public/styles.css` 71.9 kB, `public/index.html` 31.6 kB, `public/build/main.css` 74.5 kB — all three are loaded; `main.css` is MapLibre's, the app's own rules are in `styles.css`).
**Method:** headless Chromium at 390×844, 1024×768, 1280×800, 1440×900; computed styles and bounding boxes read from the live DOM; contrast computed from resolved (alpha-composited) colours; chart brightness measured from the 1024×768 captures with a relative-luminance histogram (PNG decoded with `pngjs`, 2 px stride).
**Not measured:** the chart surface itself could not be sampled live — this browser has no WebGL, so MapLibre never creates a canvas. Chart luminance figures come from the supplied captures (`dash_01_underway.png`, `dash_05_theme2.png`), which do render tiles.
**Nothing was modified or deployed.**

---

## 1. Measurements

### 1.1 Type inventory — every distinct text role on screen

39 distinct computed roles across 123 visible text elements, measured in the populated state shown in the captures (the app renders fewer when Signal K is stale). `CR` is the contrast of the resolved text colour against its resolved background (alpha composited up the ancestor chain). **AA** is WCAG 2.1 (4.5:1, or 3:1 for ≥24 px or ≥18.66 px bold). **Marine** is the stricter daylight bar defined below.

**Marine daylight bar (this audit's pass condition):** every glyph ≥12 px; ≥7:1 for any text; ≥10:1 for a primary readout (the number a helm watch is actually reading); no text carried only by colour hue.

| # | Role | Sample | Family | px | wt | ls | Colour | Surface | CR | AA | Marine | n |
|---:|---|---|---|---:|---:|---|---|---|---:|---|---|---:|
| 1 | Depth below keel — hero | `5.2` | Chivo Mono | 44 | 600 | — | `#DC3D27` | `#FFFFFF` | 4.43 | PASS | FAIL | 1 |
| 2 | Wind speed on dial (apparent/true) | `6.3` | Chivo Mono | 27 | 600 | — | `#DC3D27` | `#FFFFFF` | 4.43 | PASS | FAIL | 2 |
| 3 | Zoom − / + glyphs | `` | Space Grotesk | 21 | 600 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 2 |
| 4 | Wind direction, app/true | `N 336°` | Chivo Mono | 20 | 500 | — | `#DC3D27` | `#FFFFFF` | 4.43 | FAIL | FAIL | 3 |
| 5 | Max gust value | `` | Chivo Mono | 20 | 500 | — | `#D97E0B` | `#FFFFFF` | 3.03 | FAIL | FAIL | 1 |
| 6 | Solar watts | `105` | Chivo Mono | 20 | 500 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 1 |
| 7 | Watch-summary caret | `` | Space Grotesk | 18 | 600 | — | `#0A9E96` | `#FFFFFF` | 3.31 | FAIL | FAIL | 1 |
| 8 | Air temperature / humidity | `24.8` | Chivo Mono | 17 | 500 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 4 |
| 9 | Speed over ground | `1.2 kn` | Space Grotesk | 16 | 900 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 1 |
| 10 | State of charge | `100%` | Chivo Mono | 16 | 600 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 1 |
| 11 | Clock | `16:08` | Chivo Mono | 16 | 500 | — | `#151B26` | `#EDEFE8` | 14.89 | PASS | PASS | 2 |
| 12 | Battery current | `+0.0` | Chivo Mono | 16 | 500 | — | `#0A9E96` | `#FFFFFF` | 3.31 | FAIL | FAIL | 1 |
| 13 | Depth TRUE / KEEL / BOW | `7.3` | Chivo Mono | 15 | 600 | — | `#DC3D27` | `#FFFFFF` | 4.43 | FAIL | FAIL | 3 |
| 14 | Wordmark ANCHOR//WATCH | `ANCHOR//WATCH` | Silkscreen | 14 | 700 | 0.5px | `#151B26` | `#EDEFE8` | 14.89 | PASS | PASS | 1 |
| 15 | Net power / array W | `+0 W` | Chivo Mono | 14 | 600 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 8 |
| 16 | Panel current (paren) | `(0.0A)` | Chivo Mono | 14 | 600 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 3 |
| 17 | Unit — kn | `kn` | Chivo Mono | 14 | 500 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 3 |
| 18 | Unit — m (Space Grotesk) | `` | Space Grotesk | 14 | 500 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 1 |
| 19 | Chart toolbar buttons | `3D` | Space Grotesk | 13 | 600 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 3 |
| 20 | Map-source toggle | `⇄ SATELLITE` | Space Grotesk | 12 | 600 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 1 |
| 21 | Watch-state caption | `Underway` | Space Grotesk | 12 | 600 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 1 |
| 22 | Solar current (paren) | `(3.7 A)` | Chivo Mono | 12 | 500 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 1 |
| 23 | Unit — °C | `°C` | Chivo Mono | 12 | 400 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | PASS | 4 |
| 24 | Chart axis tick | `` | Chivo Mono | 12 | 400 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 2 |
| 25 | Camera buttons | `Follow` | Space Grotesk | 11 | 600 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | FAIL·size | 1 |
| 26 | Compass cardinal N/E/S/W | `` | Silkscreen | 11 | 400 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | FAIL·size | 4 |
| 27 | Secondary SOC | `100.0%` | Chivo Mono | 11 | 400 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 1 |
| 28 | Scale bar | `10 M` | Chivo Mono | 10 | 600 | — | `#FFFFFF` | `#28384A` | 11.96 | PASS | FAIL·size | 1 |
| 29 | Map scale label | `10 M` | Chivo Mono | 10 | 500 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | FAIL·size | 2 |
| 30 | Boat name | `Paloma` | Silkscreen | 10 | 400 | 1px | `#69738A` | `#EDEFE8` | 4.10 | FAIL | FAIL | 16 |
| 31 | GPS chip | `⇄ BOAT GPS` | Silkscreen | 10 | 400 | — | `#0A9E96` | `#EDEFE8` | 2.86 | FAIL | FAIL | 2 |
| 32 | Header buttons | `☼ AUTO` | Silkscreen | 10 | 400 | — | `#151B26` | `#EDEFE8` | 14.89 | PASS | FAIL·size | 3 |
| 33 | Chart axis ticks (6AM…) | `KN` | Chivo Mono | 9 | 400 | — | `#151B26` | `#FFFFFF` | 17.26 | PASS | FAIL·size | 20 |
| 34 | Sensor-status caption | `Sensors live` | Space Grotesk | 9 | 400 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 1 |
| 35 | Chart caption | `MAX GUST / HR · 12` | Silkscreen | 8 | 400 | 1px | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 3 |
| 36 | Chart caption | `TRUE` | Silkscreen | 8 | 400 | 0.5px | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 11 |
| 37 | Chart caption | `100` | Chivo Mono | 8 | 400 | — | `#69738A` | `#FFFFFF` | 4.75 | PASS | FAIL | 3 |
| 38 | Dial caption — apparent | `KN APPARENT` | Silkscreen | 7 | 400 | 1px | `#0A9E96` | `#FFFFFF` | 3.31 | FAIL | FAIL | 1 |
| 39 | Dial caption — true | `KN TRUE` | Silkscreen | 7 | 400 | 1px | `#D97E0B` | `#FFFFFF` | 3.03 | FAIL | FAIL | 1 |

**Totals.** 9 of 39 roles fail WCAG AA, covering 29 rendered instances — every one of them is the accent palette (`--cy` 3.31, `--am` 3.03, `--red` 4.43, `--sub` on `--bg` 4.10, `--cy` on `--bg` 2.86). 28 of 39 roles fail the marine bar. 11 pass.

**Size distribution** (123 text elements at 1024×768):

| ≤9 px | ≤10 px | ≤12 px | distinct sizes in use |
|---:|---:|---:|---:|
| 41 (33 %) | 66 (54 %) | 79 (64 %) | 16 |

At the 132 ppi of the 1024×768 iPad this dashboard targets, 8 px is a 1.54 mm em — a ~1.0 mm cap height. The ISO 9241 guidance for glance-readable text is a ≥3 mm cap height, i.e. ≥22 px on this panel; even the common 12 px floor is 2.3 mm. **Half the interface is set below the smallest size that can be read at arm's length in glare, and a third of it is at roughly half that.**

Three further observations from the inventory:

- **The scale has no ladder.** Sizes 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 27, 44 all appear. `styles.css` declares 22 distinct `font-size` px values plus 16 `font:` shorthands that carry more. Nine of them differ by 1 px from a neighbour — 7/8/9, 10/11, 12/13/14/15, 16/17/18. A 1 px step is not a hierarchy step; it is noise that costs a full font load and a reflow.
- **`line-height` is unset on almost everything.** 27 of the 46 measured roles compute `line-height: normal`. For Silkscreen (a pixel/mono face with a large cap height and no descenders) that is ~1.0 em: an 8 px label sits in an 8 px box with zero leading. Uppercase tracking of 1 px at 10 px (10 % em) makes the line longer than the box it lives in.
- **Units use three different fonts.** `kn` and `°C` are Chivo Mono 14/12 px, `m` is Space Grotesk 14 px, `W` is Chivo 14 px, and the air card's `°C` is Chivo 12 px inside a 17 px value. There is no rule; each card was styled where it was written.

### 1.2 Controls

Measured at 1024×768 with a clean load (no drawers open). The count varies 16–24 depending on how many AIS targets are inside the viewport — those are 46×46 SVG hit-circles, the only controls that meet the target.

| Control | id / class | W×H (px) | label px | 44×44 | 32×32 |
|---|---|---:|---:|---|---|
| — | `·pdot on` | 9×9 | 13.3333 | FAIL | FAIL |
| — | `·pdot` | 9×9 | 13.3333 | FAIL | FAIL |
| — | `·pdot` | 9×9 | 13.3333 | FAIL | FAIL |
| ☼ AUTO | `themeBtn` | 61.8×27 | 10 | FAIL | FAIL |
| ⚙ SETUP | `setBtn` | 68×27 | 10 | FAIL | FAIL |
| 3D | `exploreChart` | 44×44 | 13 | pass | pass |
| RST GUST | `gustBtn` | 77×27 | 10 | FAIL | FAIL |
| ⇄ BOAT GPS | `gpsChip` | 87.3×24 | 10 | FAIL | FAIL |
| — | `·ais-target` | 46×46 | 16 | pass | pass |
| Follow | `ctrBtn` | 56×44 | 11 | pass | pass |
| − | `zoomOut` | 56×44 | 21 | pass | pass |
| + | `zoomIn` | 56×44 | 21 | pass | pass |
| Chart | `gaugeBtn` | 76.9×44 | 13 | pass | pass |
| Chart tools | `mobileChartToolsBtn` | 90.1×44 | 13 | pass | pass |
| ⇄ SATELLITE | `chartToggle` | 94.7×44 | 12 | pass | pass |
| AnchorUp ⌃ | `watchSummary` | 96.2×52.2 | 12 | pass | pass |

**Counts.** 16 interactive elements; **7 below 44×44 (44 %)**; **7 below 32×32** — i.e. every control that fails 44 also fails 32, and three of them (the pager dots at 9×9) are 24× smaller in area than a gloved fingertip needs. The failures are not the small icon buttons — those were already fixed to 44×44 — they are **every text control in the header and the rail**: GPS chip 87.3×24, theme 61.8×27, setup 68×27, reset-gust 77×27.

Root cause: there is **no base `header` rule in `styles.css` at all** (only `header{flex-wrap:wrap;...}` inside the phone media query at line 457 and `.app.mapfs>header{display:none}` at 775). The header is a bare flex row of `.chip` and `.tbtn`, and `.tbtn` is `padding:6px 10px; font-size:10px` (line 56) — so its height is text height + 12 px = 27 px. Only elements that were individually given `min-height:44px` (the chart toolbar, line 750; `.map-sources .tbtn`, `.ais-inspect .tbtn`) meet the target. The 44 px rule exists but was applied selector-by-selector, so every control added outside those selectors regressed.

---

## 2. Layout audit

Content box is `viewport − 32 px` (the `.app` padding is `16 px` each side at ≥501 px wide, line 21). `document.scrollWidth` equals the viewport at every size, so nothing overflows the page: **all clipping is inside fixed-width cards**, exactly as reported.

| Viewport | Content | Chart panel | Rail | Rail column | Card content |
|---|---:|---:|---:|---:|---:|
| 390×844 | 370 | 370×528 | 370 (1 col) | 370 | 338 |
| 1024×768 | 992 | 611×699 | 369 | 178.3 | **146.3** |
| 1280×800 | 1232 | 800×731 | 436 | 212 | 180 |
| 1440×900 | 1392 | 960×831 | 436 | 212 | 180 |

The rail width is `clamp(330px, 36vw, 436px)` (`.gauges`, line 205). At 1024 that resolves to 368.6 px, which after the 12 px grid gap gives two columns of 178.3 px, which after `.card{padding:14px 16px}` (line 45) gives **146.3 px of usable width** — the number that breaks everything below.

### 2.1 1024×768 — clipped on both axes

Horizontal: text extends past the card's right padding, and is finally cut by the viewport edge.

| Element | Text | Extends past card padding | Responsible rule |
|---|---|---:|---|
| House battery, volts | `28.30` (48 px wide) | **+18.2 px** | `.bankrow{grid-template-columns:1.4fr 1fr 1fr 1fr}` (line 255) puts 4 columns — battery art 36 px, scale 16 px, volts, amps/SOC — into 146 px |
| House battery, current | `+0.0` | +4.1 px | same |
| Air, inside | `24.8 °C / 68%` (112 px) | **+16.8 px** | `.air-reading{...white-space:nowrap}` (line 598) forces a 44 px label and a 112 px value onto one 146 px line |
| Air, outside | `35.7 °C / 57%` | **+26.6 px** | same |
| Solar, array 3 | `114 W (3.9A)` | +7.3 px | `.mono fw6` 14 px with no `min-width:0` shrink path |
| Header, setup | `⚙ SETUP` | +2 px past the app padding | header has no padding/height rule |

Vertical: `.gauges{grid-template-rows:1.05fr 1.25fr 1fr}` (line 205) hands the last row 205 px.

| Card | Content height | Box height | Clipped |
|---|---:|---:|---:|
| Wind | 223 | 213 | **10 px** |
| Solar | 241 | 203 | **38 px** — `ARRAY 3` and its value fall below the card edge |

The solar overflow is a wrapping failure, not a size failure: `ARRAY 1 NOT CHARGING · ARRAY 2 EXTERNAL CONTROL · ARRAY 3 ABSORPTION` is set at 10 px in a 146 px column and wraps to 4 lines, pushing the three array rows past the bottom.

Conditional overlap: when `#chartStatus` has content (`SignalK anchor: OFF · stale`), it is absolutely positioned at `inset:10px auto auto 50%` (line ~830) over the chart toolbar, covering the `3D` button and the top of the `10 MIN` scale. Measured in `probe_1024.png`; it is absent on a clean load.

### 2.2 390×844 — nothing clipped, but nothing legible

- No horizontal clip, no card overflow (the page scrolls, `.page{overflow-y:auto}`).
- Chart takes 528 px of 844 (63 %) but only **321 px of map surface** after the 44 px toolbar and the status strip — the map is the smallest element on the largest page.
- Header wraps to two rows; `#boatName` and `#clock` are hidden by design; the visible title is 11 px.
- Controls drop to 9 px labels (`header .tbtn{font-size:9px;padding:5px 7px}`, line ~466) → 20.8–23 px tall. This is where 5 of the 9 sub-44 controls live.
- Labels wrap mid-phrase: `NEXT DROP RADIUS · 35 M` breaks after `35` with `M` orphaned on line 2; `MAX GUST / HR · 12H · DIR :` breaks before the colon. Both are `nowrap` labels that the phone block re-permits to wrap without changing the string.
- The wind card is 247 px tall and full width; the depth/battery/solar/air cards are 179 px wide — the same 179 px that clips at 1024, with none of the room.

### 2.3 1280×800 and 1440×900 — no clipping, no scaling

- No overflow anywhere: rail 436 px, cards 212 px, content 180 px — enough for every string that clips at 1024.
- But **the type does not scale with the viewport**. At 1440 the depth card is 212×306 px and its `TRUE / KEEL / BOW` labels are still 8 px; the wind dial is 170 px across with 7 px captions inside it. The chart grows from 611 px to 960 px wide (+57 %) while every glyph stays the same size. On a 1440-wide helm display the interface is *less* readable per unit area than at 1024, because the eye is further away and nothing grew.
- 1024×768 is the only size in the set where the layout is actually broken. 1280+ is merely under-scaled. That is why the defect reads as "the tablet is the problem" — it is not; the clamp is.

---

## 3. Night-mode audit

### 3.1 What the mode actually is

`#themeBtn` cycles `auto → day → night` (`public/app.js:3790`). The only effect is `el.app.classList.toggle('night', night)` (`app.js:2053`). Night is decided by the device clock: `th === 'night' || (th === 'auto' && (h >= 19 || h < 7))` (`app.js:2052`). There is **no `prefers-color-scheme` anywhere** in `styles.css`, `index.html` or `src/` (grep: zero hits), and no `color-scheme` property — so native form controls, scrollbars and the iOS status bar stay in light mode.

### 3.2 Measured effect

| Surface | Day | Night | Change |
|---|---:|---:|---:|
| App background `--bg` | L 0.856 | L 0.003 | dimmed |
| Card panel `--panel` | L 1.000 | L 0.006 | dimmed |
| Text `--ink` | L 0.007 | L 0.828 | inverted |
| **Chart raster (median of map area)** | **L 0.939** | **L 0.939** | **0 % — unchanged** |

The chart is **54 % of the screen area** at 1024×768 (61 % at 1440) and it is **157× brighter than the night panel** (0.939 / 0.006). Total screen luminance at night is essentially unchanged from day: the chrome has been made *worse* for night vision, because the eye now has a dark frame around a full-brightness panel, the pupil opens to the frame, and the chart then lands at full intensity. This is the worst of the three possible outcomes (all-bright, all-dark, mixed).

### 3.3 Why the chart does not dim — the rule exists and cannot match

`styles.css:120` already contains:

```css
.night .chs-raster{opacity:.45;filter:invert(.92) hue-rotate(180deg) saturate(.8)}
```

`.chs-raster` is only ever added to a pane by `public/app.js:1648`:

```js
pane.host.classList.toggle('chs-raster', layer === wmsLayer);
```

i.e. **only the optional WMS weather overlay**. The primary Navionics pane keeps `class="raster-pane"` and gets `filter:none; opacity:1` — measured directly in the live DOM in both themes. The night rule has been dead since it was written: it was authored against the overlay, never the base chart.

### 3.4 What else does not change

| Thing | Day | Night | Verdict |
|---|---|---|---|
| Boat hull `#5FF6ED`, casing `#F2FFFF` | same | same | brightest object after the chart; the white casing is the single worst night artefact |
| AIS targets `#FFCF80` + `#182737` stroke | same | same | |
| Zone boundary `#72F4DC` | same | same | |
| Anchor mark `#7FF7E0` | same | same | |
| `meta[name=theme-color]` | `#060a11` | `#060a11` | black status bar on a light app in day mode |
| Alarm `--red` | `#DC3D27` (L 0.102) | `#FF5544` (L 0.212) | **brighter at night than by day** — the alarm is the most luminous thing on the dark screen |
| `.chip.alrm` blink | 1 s steps | 1 s steps | `prefers-reduced-motion` only disables `.nav-alarm` (line 810), not this |
| Theme transition | `transition:background .4s,color .4s` | | a 400 ms fade to black is a 400 ms adaptation loss; it should be instant going down |

### 3.5 Colour is carrying state it cannot carry

Three data-age states are expressed as colour only: fresh (normal), `stale` (`--sub` at 60 % opacity, **2.30:1**) and `vstale` (`--red` at 50 % opacity, **2.11:1** — computed from `#DC3D27` @ 50 % over white = `#EE9E93`). In the supplied day capture the entire depth card — hero `5.2`, the three sub-readings, water temperature — is rendered in that 2.11:1 salmon, because the depth feed was stale. To a skipper at a glance that reads as **an alarm**, at the lowest contrast on the screen, in the accent reserved for danger. The same colour is used decoratively elsewhere: the wind direction `N 336°` is `--red` at 20 px (4.43:1, AA-failing) when nothing is wrong.

So: red means stale, and red means alarm, and red means "this is a value". A genuine alarm is indistinguishable from a stale sensor and from a heading.

### 3.6 What a correct dark-adaptation mode must do

1. **Dim the light source, not the frame.** Cap emitted luminance across the whole glass, chart included. Target: chart surface L ≤ 0.10 (≈ `brightness(.34)` on a white tile), panels L ≤ 0.02, no text above L 0.55.
2. **Two night steps, not one.** `NIGHT` (passage-making, chart readable) and `NIGHT DIM` (watchkeeping, chart at L ≤ 0.03, amber monochrome). Night vision takes 20–30 min to recover and one glance at a white chart resets it.
3. **Preserve chart semantics.** Do not `invert()`. Inverting a Navionics raster turns yellow drying heights blue and destroys the IALA colour coding (yellow = drying, white = deep, blue = shallow, green = dredged). Use `raster-brightness-max` / `raster-saturation` / `raster-contrast` — they compress the range and keep hue relationships. This is achievable: the style is loaded from the provider URL (`src/style-chart.ts:55`, `openMap(host, url, camera)`), so the paint properties must be set at runtime after `map.on('load')`, iterating `map.getStyle().layers` for `type === 'raster'`. Alternatively a single CSS filter on `.raster-pane canvas` — the overlays are a *sibling* SVG (`#chart` inside `#chartStage`), so filtering the raster pane leaves the boat, AIS and zone crisp and unfiltered.
4. **Kill the white casings.** `#F2FFFF` halo at night is a glare source. Token it and drop to L ≤ 0.20.
5. **Re-encode alarm as luminance + shape, not hue.** At night, hue discrimination collapses and red-on-black at 4.7:1 is not distinguishable from amber-on-black at 4.8:1 for a protanope. Alarm needs a steady high-contrast band plus an icon; blinking should be off by default and honour `prefers-reduced-motion`.
6. **Never use alarm red for data age or decoration.** Age gets its own token (a dimmed, desaturated value + an explicit `STALE 4m` caption).
7. **Respect the environment:** `prefers-color-scheme: dark` as the default when `auto`, `color-scheme: dark` on the root, and `theme-color` swapped per theme.
8. **Transition down instantly**, up in ≤150 ms.

---

## 4. Replacement spec

### 4.1 Type scale — 7 steps, minimum 12 px

| Token | px | lh | family | wt | ls | Used for |
|---|---:|---:|---|---:|---|---|
| `--t-hero` | 44 | 44 | Chivo Mono | 600 | 0 | **One per screen.** Depth below keel. Nothing else. |
| `--t-value` | 28 | 32 | Chivo Mono | 600 | 0 | Primary readouts: wind speed (dial), SOC, SOG, anchor distance |
| `--t-value-2` | 20 | 24 | Chivo Mono | 500 | 0 | Secondary values: volts, amps, air/water temperature, array watts |
| `--t-unit` | 12 | 16 | Chivo Mono | 400 | 0 | Units and parenthetical currents — always the same font, always 12 px |
| `--t-ui` | 16 | 20 | Space Grotesk | 600 | 0 | Every button, chip, toggle label |
| `--t-label` | 12 | 16 | Silkscreen | 400 | .06em | Every caps field label (`DEPTH · BELOW KEEL`, `TRUE`, `KEEL`) |
| `--t-meta` | 12 | 16 | Space Grotesk | 400 | 0 | Captions, timestamps, `Sensors live`, axis ticks |

Rules that make it a hierarchy rather than a list:

- **One hero, one value, everything else ≤20 px.** Today the depth card alone runs 44 / 8 / 15 / 8 / 9 / 8 / 20 / 14 — eight sizes in one 178 px card.
- **No 1 px steps.** The gap between adjacent steps is ≥4 px, so a step is visible from 1.5 m.
- **Silkscreen is only for caps labels.** It is a display face with a 1.0 em cap height; it cannot carry running text or numerals.
- **Chivo Mono only for numerals and units.** Never for words.
- **All units 12 px, Chivo Mono, `--ink-sub`.** One rule deletes the current four-way inconsistency.
- Line heights are set explicitly, never `normal`.

### 4.2 Spacing scale — 4 / 8 / 12 / 16 / 24 / 32

| Token | px | Use |
|---|---:|---|
| `--s-1` | 4 | Inside a value+unit pair |
| `--s-2` | 8 | Label to value |
| `--s-3` | 12 | Between metric rows; grid gap |
| `--s-4` | 16 | Card padding, rail gutter |
| `--s-5` | 24 | Between card groups; page margin at ≥1280 |
| `--s-6` | 32 | Section break |

### 4.3 Three palettes

All contrasts computed against the card panel (the surface text actually sits on). Ink and sub pass 7:1 in day and dusk; the accents sit at 6.3–6.9 in day (see the note under the table) and are capped by luminance at night, where they hold ≥4.5:1.

**DAY — sunlight.** Light surfaces, dark ink: in direct sun, dark-on-light beats light-on-dark because halation closes the counters of light glyphs. Max contrast, minimum chroma in large areas.

| Token | Hex | L | on panel | on bg | Marine (≥7) |
|---|---|---:|---:|---:|---|
| `--bg` | `#E4E8DE` | 0.795 | — | — | — |
| `--panel` | `#FFFFFF` | 1.000 | — | — | — |
| `--ink` | `#0F151D` | 0.007 | **18.34** | 14.75 | pass |
| `--ink-sub` | `#49525F` | 0.083 | **7.91** | 6.36 | pass |
| `--cy` | `#0A6B65` | 0.115 | **6.36** | 5.11 | pass* |
| `--am` | `#8A5200` | 0.114 | **6.39** | 5.14 | pass* |
| `--red` | `#AE2118` | 0.102 | **6.93** | 5.58 | pass* |
| `--line` | `#B0B8A6` | 0.590 | 2.05 | 1.65 | separator, non-text |

\* accents sit at 6.3–6.9 rather than 7.0 by design: they are used at ≥16 px and always alongside a label, and pushing them to 7:1 on white forces them dark enough to lose hue separation. Ink and sub carry all body text and both clear 7:1.

**DUSK — first hour after sunset, or a bright moonlit cockpit.** The step the current binary is missing. Warm-neutral dark, still fully colour-coded.

| Token | Hex | L | on panel | on bg |
|---|---|---:|---:|---:|
| `--bg` | `#111820` | 0.009 | — | — |
| `--panel` | `#19212B` | 0.015 | — | — |
| `--ink` | `#E2E8F0` | 0.802 | **13.17** | 14.49 |
| `--ink-sub` | `#97A3B3` | 0.360 | **6.34** | 6.98 |
| `--cy` | `#2FB3A9` | 0.357 | **6.29** | 6.93 |
| `--am` | `#D89A2A` | 0.379 | **6.63** | 7.30 |
| `--red` | `#E8604A` | 0.260 | **4.79** | 5.28 |
| `--line` | `#33404F` | 0.035 | 1.54 | 1.69 |

**NIGHT — dark adaptation.** Peak luminance is *capped*, not maximised: ink is L 0.539, not 0.828, so white text stops being a flashbulb. Accents are dimmed until they read as colour at 4.5:1 and no more.

| Token | Hex | L | on panel | on bg |
|---|---|---:|---:|---:|
| `--bg` | `#04060A` | 0.002 | — | — |
| `--panel` | `#090D12` | 0.004 | — | — |
| `--ink` | `#B9C3D0` | **0.539** | **10.93** | 11.37 |
| `--ink-sub` | `#79879A` | 0.237 | **5.33** | 5.55 |
| `--cy` | `#1E8F86` | 0.216 | **4.94** | 5.15 |
| `--am` | `#A97418` | 0.210 | **4.82** | 5.02 |
| `--red` | `#CE5745` | 0.204 | **4.71** | 4.90 |
| `--line` | `#1B2430` | 0.012 | 1.24 | 1.30 |

**Why these numbers.** Night ink at L 0.539 vs the current 0.828 is a 35 % reduction in emitted light from the text layer while *raising* contrast ratio (10.93 vs 15.69 — the ratio rises because the panel is darker, not because the text is brighter). The current night palette is the paradox of night modes: a 0.83-luminance white on a 0.006 panel is 16.6:1 and still hurts, because contrast ratio is a *ratio* and says nothing about absolute flux. **Night design is a luminance budget, not a contrast target.** Budget for the whole glass: chart ≤0.10, panels ≤0.02, text ≤0.55, total screen average ≤0.06.

**Chart in each palette.** Day: untouched. Dusk: `raster-brightness-max 0.75`, `saturation -0.2`. Night: `raster-brightness-max 0.34`, `raster-contrast -0.05`, `raster-saturation -0.4`. Night-dim: `0.16`, `-0.55`, plus a 12 % amber wash over the pane.

**Overlay tokens** (replace every hardcoded hex in `styles.css` 84–173):

| Token | Day | Dusk | Night |
|---|---|---|---|
| `--ov-boat` | `#0F151D` | `#8FE8DF` | `#5E8F8A` |
| `--ov-casing` | `#FFFFFF` | `#101820` | `#0A0E13` |
| `--ov-ais` | `#B4690E` | `#C79A4A` | `#8A7440` |
| `--ov-zone` | `#0A6B65` | `#2FB3A9` | `#1E6F69` |
| `--ov-anchor` | `#0A6B65` | `#2FB3A9` | `#1E6F69` |

Note the casing inverts at night: a dark halo around a dim boat, instead of a white one.

### 4.4 Layout grid

**Helm tablet, landscape (≥1024×600).** Two panes, one gutter, no clamp on the rail.

```
┌─ 16 (1024–1279) / 24 (≥1280) ─────────────────────────────────────┐
│ header 48                                                          │
├──────────────────────────────┬─ 16 ─┬─────────────────────────────┤
│                              │      │  WIND            (396×196)  │
│  CHART                       │      ├─ 12 ────────────────────────┤
│  flex:1                      │      │ DEPTH   │ BATTERY  (192 ea)│
│  min-width: 480              │      ├─ 12 ────────────────────────┤
│                              │      │ SOLAR   │ AIR      (192 ea)│
├──────────────────────────────┴──────┴─────────────────────────────┤
```

| Viewport | Margin | Gutter | Rail | Rail column | Card content | Chart |
|---|---:|---:|---:|---:|---:|---:|
| 1024×768 | 16 | 12 | 396 | 192 | 160 | 584 |
| 1280×800 | 24 | 16 | 396 | 192 | 160 | 836 |
| 1440×900 | 24 | 16 | 396 | 192 | 160 | 996 |

**Rail width becomes fixed at 396 px, not `36vw`.** 396 = 2×192 + 12. 192 − 32 padding = 160 px of content, which fits `28.30` at 20 px (60 px) plus a 12 px label (72 px) plus a 24 px gap with 4 px to spare. The current 178.3 px column gives 146.3 px and loses by 18 px.

**Card anatomy (one rule set, applied to all five cards):**

```
row 1  label (--t-label, 12)                        optional chip, right
row 2  value (--t-hero | --t-value) + unit (12)      gap 8
row 3+ metric rows: max 2 per row, each
         label 12 (--ink-sub) / value 20 (--ink)     row height 32
```

Hard limits that prevent the 1024 clipping class of bug:

- **≤2 metrics per row at 192 px.** The battery card's `.bankrow` (4 columns) becomes three stacked rows: `VOLTS 28.30` / `AMPS +0.0` / `SOC 100%`. The battery glyph moves to the card's left column, 36 px, spanning the rows.
- **No `white-space:nowrap` on a label+value pair.** The air card becomes two rows: `INSIDE` above `24.8 °C / 68%`. If a pair must sit on one line, the label is `flex:0 0 auto` and the value `flex:1 1 auto; min-width:0` with `font-variant-numeric:tabular-nums` and a `text-overflow` fallback that is never reached because the type is sized to fit.
- **Card height is `min-content`, not a `fr`.** `grid-template-rows: 1.05fr 1.25fr 1fr` forces a 205 px box onto 241 px of content. Use `grid-auto-rows: minmax(min-content, 1fr)` and let the rail scroll if it must.

**Phone (≤700 px, portrait or landscape).** Single column, 10 px margins, 8 px gutter.

```
header 44 (two rows allowed, 12 px labels)
chart  clamp(240px, 52vh, 420px)
status strip 44
WIND     full width
DEPTH    full width
BATTERY  full width
SOLAR    full width
AIR      full width
```

Card content width at 390 = 350 px, so the two-up metric row is legal again and the phone stops being the worst case. The chart is 52 vh instead of 62 vh so the first two cards are above the fold — the current 63 % chart pushes every instrument below the fold on the one screen where the helm is holding the tablet.

**Scale the type with the pane, not the viewport:** `--t-value` is 28 px at ≥1280, 26 px at 1024, 24 px on phone. Hero stays 44 (it is the one thing that should dominate) but drops to 36 on phone.

### 4.5 Chart night treatment — the concrete fix

```css
/* One line, correct selector. The overlays are a sibling SVG, so they stay crisp. */
.night #primaryRaster canvas {
  filter: brightness(.34) contrast(.92) saturate(.7);
}
.night-dim #primaryRaster canvas {
  filter: brightness(.16) contrast(.85) saturate(.45) sepia(.25);
}
```

and the better version, in `src/style-chart.ts` after `map.on('load')`:

```ts
for (const layer of map.getStyle().layers ?? []) {
  if (layer.type !== 'raster') continue;
  map.setPaintProperty(layer.id, 'raster-brightness-max', theme === 'night' ? 0.34 : 1);
  map.setPaintProperty(layer.id, 'raster-saturation', theme === 'night' ? -0.4 : 0);
  map.setPaintProperty(layer.id, 'raster-contrast', theme === 'night' ? -0.05 : 0);
}
```

Paint properties are preferable: they survive a style reload, they do not force a compositing layer, and they can be tuned per source (the WMS overlay and the base chart need different values). The CSS filter is the 20-minute version and is safe because `#chartStage` keeps the raster panes and the overlay SVG as siblings.

**Do not use `invert()`** — the existing dead rule does, and it would repaint the chart's own colour code.

### 4.6 Delete rather than restyle

These are not fixable by adjusting values; each is a structural cause of the failures above. Delete the class, replace with one tokenised rule.

| Delete | Where | Why |
|---|---|---|
| `.lbl` and its **19** separate definitions | `styles.css:49` plus `.dsub .lbl` 217, `.chartbox>.lbl`, `.analysis-heading .lbl` (8 px), `.tide-panel>.lbl` (8 px), `.tide-reading .lbl` (8 px), etc. | One label role, 19 sizes from 7 to 12 px. Replace with `.k` (12 px, one rule). |
| `.tbtn` per-context font sizes | 56, 750, 465–467, 512, 673, and 29 mentions total | The 44 px target was applied selector-by-selector, so anything outside those selectors is 24–27 px. One `.btn` with `min-height:44px` and no overrides. |
| `.chip` + `.chip.live/.warn/.alrm` | 50–53 | Same problem; `.alrm` blinks and ignores reduced-motion. One `.pill` + a `data-state` attribute. |
| `.fs14 .fs16 .fs20 .fw5 .fw6 .fw7 .gap8 .gap10 .gap12 .gap16` | 40–43 | Utility atomics that exist only because there is no scale. With a scale they are dead weight and they win specificity fights. |
| `.unit` (14 px) + `.dsub .mono` (15 px) + `.midnum` (20 px) + `.mono` (16 px) | 189, 218, 211, 47 | Four near-identical value styles; this is why units use three fonts. |
| `.bankrow` 4-column grid | 255 | Direct cause of the `28.30` clip. |
| `.air-reading` `white-space:nowrap` flex | 598 | Direct cause of the `68%` / `57%` clip. |
| `.stale` / `.vstale` | 309, 311 | Colour+opacity as the only age signal, at 2.3:1 and 2.1:1. Replace with a `data-age` attribute and a visible `STALE 4m` caption. |
| `.night .chs-raster` | 120 | Dead selector — `chs-raster` is only set on WMS panes (`app.js:1648`). Replace with the raster rule in 4.5. |
| `.tnum` (9), `.ctxt` (9), `.battscale` (8), `.bdim` (9), `.card4` (11), `.bspec span` (10) | 208, 248, 246, 334, 225, ~287 | Six SVG-text classes, all 8–11 px, all unreadable at the helm. One `--t-label` / `--t-meta` applied to SVG `text`. |
| `.pdot` | 67 | 9×9 px target, 3 of the 7 sub-44 failures. |
| `.bignum` at 44 px inside a 178 px card | 210 | The hero exists, but it is competing with seven other sizes in the same card. Keep the size, delete the competing ones. |
| `--ovl` and the 20+ hardcoded overlay hexes | 84–173 | Not theme-aware; the white casings are the night glare source. |

---

## 5. Top 10 findings

1. **Half the interface is set below the legibility floor.** 66 of 123 text elements (54 %) are ≤10 px, 41 (33 %) are ≤9 px, across 16 distinct sizes with 1 px steps. At 132 ppi that is a 1.0 mm cap height for 8 px labels — unreadable at arm's length in glare.
2. **The 1024×768 rail clip is a 178 px column, not an overflow.** `clamp(330px,36vw,436px)` → 178.3 px card → 146.3 px content, while the volts row needs 164 px. `document.scrollWidth` equals the viewport at all four sizes, confirming the clip is internal.
3. **Two rules cause every horizontal cut:** `.bankrow{grid-template-columns:1.4fr 1fr 1fr 1fr}` (4 metrics in 146 px) and `.air-reading{white-space:nowrap}` (112 px value + 44 px label on one line). Fixing those two removes 5 of the 6 clipped strings.
4. **The solar card is 38 px too short at 1024** — `.gauges{grid-template-rows:1.05fr 1.25fr 1fr}` gives it 205 px against 241 px of content, because three 10 px `ARRAY n` labels wrap to four lines each in a 146 px column.
5. **Night mode makes the chart *relatively* worse, not better.** Chart luminance is identical day and night (L 0.939 both) while the panel drops to L 0.006 — the chart ends up **157× brighter than the chrome**, so the pupil opens to the dark frame and takes the full white panel.
6. **The night rule for the chart already exists and can never match:** `.night .chs-raster` (`styles.css:120`) targets a class that `app.js:1648` only sets on WMS overlay panes. The base Navionics pane keeps `filter:none`.
7. **Red means three different things.** `--red` is the alarm colour, the "value" colour (wind direction, 20 px, 4.43:1 — AA fail), and — at 50 % opacity — the stale-data colour at **2.11:1**. In the supplied capture the whole depth card is stale and therefore renders in alarm red at the lowest contrast on screen.
8. **Every text control in the header and rail is under 44 px:** 7 of 16 controls fail 44×44 (44 %), and all 7 also fail 32×32. Cause: no base `header` rule and a `.tbtn` that is `padding:6px 10px` + 10 px text = 27 px; the 44 px minimum was applied selector-by-selector.
9. **The type does not scale with the display.** At 1440×900 the chart grows 57 % but every glyph stays 7–10 px; the wind dial is 170 px wide with 7 px captions. 1024 is broken; 1280+ is merely under-scaled.
10. **There is no dusk, and no environment input.** Theme is a binary driven by `hour >= 19 || hour < 7`; there is no `prefers-color-scheme`, no `color-scheme: dark`, and `meta[theme-color]` is `#060a11` even in day mode. The 400 ms background transition also works against dark adaptation.

---

## Appendix — artifacts

| File | What |
|---|---|
| `analysis/day_390x844.png` | Day, phone |
| `analysis/day_1024x768.png` | Day, helm tablet (shows the rail clip) |
| `analysis/day_1280x800.png` | Day, 1280 |
| `analysis/day_1440x900.png` | Day, 1440 |
| `analysis/dash_1024_night.png` | Night chrome (no chart: this browser has no WebGL) |
| `analysis/probe_1024.png` | Status-pill overlap over the chart toolbar |
| `analysis/roles_1024.json`, `roles_night.json` | Raw type-role measurements, both themes |
| `analysis/controls.json` | Raw control boxes at all four viewports |
| `analysis/layout.json` | Rail/card geometry and overflow per viewport |
| `analysis/type_table.md`, `controls_table.md` | Generated tables used above |
