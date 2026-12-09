# Paloma chart — interaction model and screen-shell audit

**Target:** https://paloma.manee-beaufort.ts.net:3000/anchor-watch-paloma/ (live), package `paloma-dashboard` 1.2.1.
**Source of truth for code refs:** `/Users/guyht/code/paloma-chart-overhaul-20261201/integration/` (branch `main`, 23dd6d6). The older `gennetay-dash` tree is a different product line and was ignored.
**Measured at:** 1024×768, DPR 1, Chrome, chart page, `data-chart-layout="split"`, `data-controls="dashboard"` — the helm-tablet case. Phone case measured at 390×844 (`data-controls="phone"`).
**Method:** every number below is a `getBoundingClientRect()` read from the live DOM at that viewport, plus the code line that produces it. All taps were real; no anchor, route or waypoint command was sent (read-only). Where a write path could not be exercised (pairing token absent), the tap count is derived from the rendered controls and the handler, and is marked *(not executed)*.

---

## 1. Inventory — every chart control and gesture

### 1.1 Persistent chrome (header, 27 px tall)

| Control | Position (x,y) | Size | What it does | Source |
|---|---|---|---|---|
| Page dot ×3 | 490,23 / 508,23 / 526,23 | **9×9** | Switch page (chart / energy / vessel). Only page navigation in the app. | index.html:21 |
| GPS chip | 593,16 | 87×24 | Switch boat ↔ iPad GPS | index.html:23 |
| Connection chip | 690,16 | 110×24 | Status only — a `<div>`, not focusable, not a button | index.html:24 |
| Clock | 810,18 | 48×19 | Time | index.html:25 |
| Theme | 868,14 | 62×27 | AUTO → DAY → NIGHT | index.html:26 |
| Setup | 940,14 | 68×27 | Opens setup sheet | index.html:27 |

### 1.2 Chart toolbar, dashboard/split (floats over the map)

The toolbar is `position:absolute; inset:12px` inside `#chartToolbar` (styles.css:853-857), so it reserves no space and the buttons sit **on top of chart content**.

| Control | Position | Size | Action | Source |
|---|---|---|---|---|
| `3D` | 31,96 | 44×44 | Toggle 3D relief; relabels to `2D`. Disabled (grey, no reason) when no MapLibre map | index.html:45, app.js:1791, 1903 |
| `Chart tools` | 81,96 | 90×44 | Opens the 5-item popover | index.html:46 |
| `Chart` (layout) | 539,96 | 77×44 | Full-chart ↔ dashboard | index.html:47, app.js:3560 |
| `Follow` | 557,570 | 56×44 | Re-centre + follow. Label flips to `Center` when not following | index.html:41, app.js:1496 |
| `−` zoom out | 557,614 | 56×44 | ×0.625 per tap | app.js:3820 |
| `+` zoom in | 557,658 | 56×44 | ×1.6 per tap | app.js:3820 |
| `⇄ SATELLITE` | 524,381 | 95×44 | 1-tap A/B swap between the two Setup-chosen sources | index.html:129, styles.css:916 |
| `Underway 1.2 kn` | 29,687 | 113×52 | Opens/closes the readings strip; doubles as mode readout | index.html:187, app.js:3620 |
| Scale bar | 546,721 | 69×21 | Static distance scale | index.html:203 |

### 1.3 Popover / drawer / sheet surfaces

| Surface | Position | Size | Contents | Source |
|---|---|---|---|---|
| `Chart tools` popover | 31,178 | 360×166 | Layers, Routes, Measure, Weather, Compact gauges — **one empty 166×44 cell** bottom-right | index.html:61 |
| `Chart layers` panel | 31,178 | 360×195 | `<select>` 230×44 (one truncated name), "Pi tiles + device cache", `Tide` 47×44, `Close` 54×44 | index.html:72-80 |
| `Routes & waypoints` | 27,180 | 360×525 | 158 rows, **13,228 px** of scroll (first row 102 px tall), one `Show on chart` 116×44 per row | index.html:81-100 |
| Long-press menu | at the finger | 204×236 | 4 rows × 202×44: Measure from here / Start route draft here / Set mark here / Close | index.html:207-215 |
| AIS details | 242,559 | 300×184 | Name, age, range, bearing, SOG, COG, `✕` 44×44 | index.html:206 |
| Measure chip | 27,150 | 411×58 | "31 m · 129° true" + Move start 93 / Move end 81 / Reset 56 / Done 52 (all 44 tall) | index.html:205 |
| Weather drawer | 92,587 | 464×121 | Wind select, time, Info, ✕, ▶, Now slider | weather.ts:131 |
| Route editor strip | 2,696 | 1024×70 | EDITING / points / hint / DELETE POINT / CANCEL / SAVE ROUTE | index.html:262-270 |
| Readings strip | −2,635 | 1024×131 | SOG COG TWS DTW BRG ETA DEPTH SEA + CLEAR MARK + DROP ANCHOR | index.html:217-259 |

### 1.4 Full-chart layout (`layout=full`)

Left rail `#chartToolRail` at x=15, five buttons **83×58** (Layers, Routes, Measure, Weather, Instruments) at y=17/78/139/200/261. `3D` 44×44 at 869,12; `Gauges` 89×44 at 921,12; `SATELLITE` + `Side by side` 95×44 at 919,339/386; camera column 56×44 at 953,587/631/675; watch summary 113×52 at 10,704; scale 69×21 at 940,738; status pill bottom-centre. **The 3D button, camera column and summary all move between the two layouts** (3D: 31,96 → 869,12).

### 1.5 Phone layout (390×844)

One row: `Following` 71×44 (3,5), `−` 44×44 (78,5), `+` 44×44 (126,5), `3D` 44×44 (174,5), `Tools` 46×44 (222,5), `Gauges` 81×44 (302,5). `SATELLITE` and `Side by side` 95×44 mid-right. **The header is `display:none`** (styles.css:775) — no clock, theme, setup or page dots in this layout.

### 1.6 Gestures (from handlers, not guesses)

| Gesture | Behaviour | Source |
|---|---|---|
| 1-finger drag | Pan; cancels follow; cancels long-press after 6 px | app.js:3410-3426 |
| 2-finger pinch | Continuous zoom × pan about the midpoint | app.js:3399-3408 |
| Long-press 550 ms | Opens map-actions menu — **touch only** (`pointerType !== 'mouse'`) | app.js:3373-3379 |
| Right-click | Same menu, mouse only | app.js:3478 |
| Shift+F10 / ContextMenu key | Same menu, keyboard | app.js:3301 |
| Tap AIS target | Select, open 300×184 card; hit radius 23 px | app.js:2780, 3441 |
| Wheel | Zoom about cursor (different maths from `+`) | app.js:3466-3476 |
| Arrow keys | Pan 24 px / 80 px with Shift | app.js:3305 |
| Enter/Space in measure | Place point at chart centre | app.js:3311 |
| Escape | Close surface / end measure | app.js:3655 |
| Double-tap | **nothing** | — |

---

## 2. Tap-count audit (cold start: chart page, split layout, all panels closed)

| # | Task | Taps / gestures | Surfaces passed through | Notes |
|---|---|---|---|---|
| 1 | **Set a waypoint (mark)** | **2** (550 ms hold + 1 tap) | context menu | Menu item is 3rd of 4. No visible affordance that a long-press exists. Mouse users need right-click or Shift+F10. |
| 2 | **Clear a waypoint (mark)** | **2** (summary + CLEAR MARK); **3** in anchor mode | readings strip | Not reachable from the map or from the mark itself — tapping the mark does nothing (`mapTargets` ignores `cfg.mark`, app.js:3171). |
| 3 | **Build a 3-point route** | **7** (hold+start, 2×(hold+append), SAVE) — 3 holds | menu ×3, editor strip | Via Routes instead: 4 taps + 6 gestures = **11**. SAVE is disabled without a pairing token (verified: `edSave.disabled=true`). |
| 4 | **Start navigation** | **3** (Chart tools → Routes → Activate) + scroll | popover, drawer | 158 rows / 13,228 px, no search. Unpaired: the Activate button is **not rendered at all**; only "Show on chart". |
| 5 | **Measure a distance** | **5** (Chart tools → Measure → A → B → Done); **4** via hold → Measure from here | popover, chip | Result chip appears top-left, 411 px wide, over the map. |
| 6 | **Change chart source** | **5** (Chart tools → Layers → select → option → Close); **4** if you tap the map | popover → drawer → native picker | Or **1** tap on `⇄ SATELLITE` for the A/B pair — a second, undocumented model for the same decision. |
| 7 | **Zoom in two levels** | **2** on `+` | — | Each tap is ×1.6, so "two levels" is ×2.56. No zoom-level readout anywhere. |
| 8 | **Follow on/off** | **1** on `Follow` | — | Label flips `Follow` ↔ `Center` (state vs command). Panning drops follow silently. |
| 9 | **Inspect an AIS target** | **1** tap (+1 to close) | details card | Card is bottom-centre, 300×184, not attached to the target. |

Target for the replacement spec: 2 / 2 / 5 / 2 / 2 / 2 / 1 / 1 / 1.

---

## 3. Ranked interaction defects

**D1 — Nothing on screen says you can long-press, and a mouse cannot.** The only way to create anything on the chart is a 550 ms hold (`if (e.pointerType !== 'mouse')`, app.js:3373). There is no crosshair, no "+", no hint on first use; the menu's own instructions live in `#edHint`, which is only visible *after* the editor opens. A desktop user gets the same menu only by right-click (3478) or Shift+F10 (3301); the "Map actions" button that would make it discoverable exists only inside the Chart tools popover (index.html:65). *Should be:* a visible placement mode — tap "+ Waypoint", tap the water, done; long-press reserved for acting on an existing object.

**D2 — One lost pointer-up leaves the chart permanently dead.** `touches` (app.js:3318) is only pruned by `pointerup/pointercancel/pointerleave/lostpointercapture` **on `#chart`** (3428-3462). If the finger lifts outside the element or the OS cancels without those events, the next single-finger press finds `touches.size === 2` and is consumed as a second pinch finger (3344) — pan, tap and long-press all stop, with no message. Reproduced twice in this audit: after a long-press whose `pointerup` was not delivered, every later press on the water was swallowed until reload. *Should be:* clear the map on window-level pointerup/cancel, on `visibilitychange`/`pagehide`, and after a 2 s idle timeout.

**D3 — Six floating clusters at five different edge offsets.** Toolbar inset **12 px**, camera column `right:0; bottom:36`, SATELLITE `right:8; top:50%`, watch summary `left:12; bottom:12`, scale `right:10; bottom:10`, status bar a full-width strip. Nothing shares a margin, nothing aligns with anything else, and the toolbar buttons sit on top of chart content — in the live capture an AIS target at (603,66) is painted under the `Chart` button (539–616, 66–110). *Should be:* one rail, one 12 px inset, one gap value; nothing floats free.

**D4 — Popover inside popover.** `Chart tools` opens a 360×166 card with 5 buttons and one **empty 166×44 cell**; choosing `Layers` replaces that card with a second 360×195 card in the same slot (app.js:3579-3582), so the tool list disappears the moment you use it. `Routes`, `Measure` and `Weather` all open panels that cover the part of the map they act on. *Should be:* one bottom sheet, one level, dismiss by swipe-down.

**D5 — Chart source lives under "Chart layers", and there are two of them.** The `Chart source` `<select>` (230×44) shows one truncated name — "Navionics SonarChart" — inside a panel titled "Chart layers", next to `Tide`. Separately, `⇄ SATELLITE` swaps a two-source pair configured in Setup, in one tap. Same decision, two places, 5 taps vs 1, and the button's label names the *destination*, not the current source. *Should be:* one "Source" control that always shows the current source name, opening a list of all sources.

**D6 — The routes list does not scale.** 158 rows producing **13,228 px** of scroll inside a 523 px panel: about 25 screens of scrolling, no search, no sort, no grouping, no map highlight on focus. Starting a route is scroll-and-hunt. Without a pairing token the primary action is missing entirely (only "Show on chart"), and `＋ NEW ROUTE` silently does nothing (`if (cfg.token) edStart(null)`, app.js:3695) while the map menu's "Start route draft here" opens the editor regardless — the same intent behaves two different ways. *Should be:* searchable sheet, recents first, Activate as the row's primary button, and one consistent "not paired" message.

**D7 — Measuring moves another control across the screen.** Opening Measure puts a 411×58 chip at the top-left and teleports the watch summary from (29,687) to (499,151) — `#chartWrap:has(#measurePanel:not([hidden])) .watch-summary{bottom:auto;top:65px;right:12px}` (styles.css:827). The user's hand is where the button used to be. The result ("31 m · 129° true") is a caption in a toolbar, not attached to the line it describes. *Should be:* readout pinned to the line's midpoint; the summary never moves.

**D8 — Zoom is the smallest, least-labelled control on the map.** `+` and `−` are 56×44 in a pill with Follow, ×1.6 per tap, no level readout, no presets, and wheel/pinch use different maths (×1.6 vs `exp(-deltaY*0.0018)`, app.js:3472). There is no "fit route" and no "own ship / north up" compass at all. *Should be:* discrete preset buttons plus a zoom readout, pinch for continuous zoom.

**D9 — Buttons that swap between naming a state and naming an action.** `Follow` when following, `Center` when not (app.js:1496); `3D` when 2D, `2D` when 3D (app.js:1903-1904). The pressed state is a 1 px border colour. Panning drops follow with no indication that it happened. *Should be:* stable labels plus an explicit on/off appearance, and a "Return to boat" pill when follow is dropped.

**D10 — AIS details are detached from the target.** Tap a target (the group's box is 46×46 including its 16 px name label; hit radius 23 px, app.js:2780) and a 300×184 card opens at the bottom of the chart, 200+ px away, covering the watch summary and the scale. No "centre on target", no next/previous, no bearing line. *Should be:* card anchored beside the target with a leader line, actions Centre / Details / Next.

**D11 — Night mode leaves the chart at full brightness.** The night theme only swaps CSS variables (`--bg:#060a11`, styles.css:27) and filters `.chs-raster` (styles.css:120). The live renderer is a MapLibre canvas with `alpha:true` and no night treatment (chart.ts:104-112), so the chrome goes black and the chart stays a white field — exactly what the reference capture `dash_05_theme2.png` shows. *Should be:* `raster-brightness-max: .45` on the raster layer (or a canvas filter) when `.night` is set.

**D12 — The layout jumps 30 px after load.** `.chart-status` is hidden until it has text (styles.css:830) and then appears, pushing `#chartWrap` from y=54 to y=84 — measured on the live page. Every on-map control moves 30 px after the data arrives, often while the user is already reaching for it. *Should be:* reserve the row, or move status into the chrome.

**D13 — Header controls are 9–27 px tall.** Page dots 9×9, GPS 87×24, connection 110×24, theme 62×27, setup 68×27. The only page navigation in the product is three 9 px dots with no labels. *Should be:* 44 px tabs with text.

**D14 — Instrument values are cut at the panel edge.** `#ohumTxt` ends at x=1011 and its `%` glyph spans 1013–1021 in a 1024 viewport, past the card's 992 px content edge; `VOLTS 28.20` right edge is 1010 against a card edge of 1008. Cause: `.midnum`/`.air-reading` are `nowrap` with default `min-width:auto` inside a 144 px flex child (styles.css `.air-reading`). *Should be:* right-align values with a 16 px gutter and let the unit wrap to its own line.

---

## 4. Replacement interaction spec

### 4.1 Where controls live

One **right-hand rail**, 88 px wide, pinned to the panel edge with a 12 px inset, full height, 8 px gaps, buttons 72×72. Top to bottom: `Own ship` (compass), `+ Zoom` / `− Zoom` stack, `Source`, `Layers`, `Routes`, `Measure`, `More`. Nothing else floats. Left edge holds only the mode chip and the watch summary; both are pinned and never move.

Everything on a 12 px grid. The camera column, the SATELLITE button, the scale and the summary all join the rail or the bottom bar — no element may sit at its own edge offset.

**Bottom bar** (72 px, always present in every layout): mode chip (left), the live numbers that matter for that mode (middle), and the mode's primary action (right, 56 px tall). The readings strip becomes this bar — it is no longer hidden by default.

**Bottom sheet** for lists and settings: 60 % height, drag handle, one level deep, dismiss by swipe or Escape. Layers, Routes, Source, Tools and Setup all open here. No popover may open another popover.

### 4.2 What gestures do

| Gesture | Result |
|---|---|
| Tap | Select the object under the finger (target, waypoint, leg); in placement mode, drop a point |
| Long-press 500 ms | Context for the object under the finger **only** — never on empty water |
| Drag | Pan; drops follow, and a "Return to boat" pill appears |
| Pinch | Continuous zoom about the midpoint |
| Double-tap | Zoom in one preset level |
| Two-finger tap | Zoom out one preset level |
| Wheel | Zoom about the cursor |
| Swipe down on a sheet | Dismiss |

Pointer bookkeeping must be window-level and time-bounded (D2), so a lost finger can never leave the chart inert.

### 4.3 Persistent chrome

Always visible in all three layouts (dashboard, full chart, phone): mode chip, own-ship control, zoom presets, source name, scale bar, anchor-status pill, and one 44 px row of page tabs. In full-chart mode the header collapses to those tabs plus the clock; it does not disappear (today the phone layout hides the header completely, leaving no route to Setup or the theme).

### 4.4 Modes

A single `ANCHOR / UNDERWAY / PLAN` chip, 32 px tall, at the left of the bottom bar, colour-coded (anchor = amber, underway = teal, plan = violet). Tapping it opens a 3-row sheet; the mode changes what the bottom bar shows and what a tap does:

- **Anchor** — bottom bar shows distance / radius / track window; tap = select; long-press = anchor actions.
- **Underway** — bottom bar shows SOG / COG / TWS / DTW / BRG / ETA; tap = select; the active leg is drawn amber.
- **Plan** — bottom bar becomes the route editor: `POINTS 3 · 2.4 nm · UNDO · SAVE`; every tap drops a point, no long-press needed.

The mode is never a toggle buried in a collapsible strip (today `modeBtn` lives inside `#chartReadings`, which is hidden until you find the watch summary).

### 4.5 Tap-count targets this spec produces

| Task | Today | After |
|---|---|---|
| Set a waypoint | 2 (hold + tap) | 2 (tap `+`, tap water) |
| Clear a waypoint | 2–3 | 2 (tap mark → Remove) |
| 3-point route | 7–11, three holds | 5 (Plan → 3 taps → Save) |
| Start navigation | 3 + 26 screens of scroll | 2 (Routes → Activate), searchable |
| Measure | 5 | 2 (Measure → A → B, auto-finish) |
| Change source | 5 | 2 (Source → pick) |
| Zoom two levels | 2 (×2.56, unlabelled) | 2 preset taps with a level readout |
| Follow on/off | 1 (ambiguous label) | 1 (Own ship toggle) |
| Inspect AIS | 1 | 1 |

### 4.6 Concrete deletions

`#chartToolbar{position:absolute;inset:12px}` (styles.css:853-857) — the source of the floating toolbar.
`.map-sources{position:absolute;right:8px;top:50%}` (styles.css:916) — fold into the rail.
`.watch-summary` reposition rule (styles.css:827) — delete; the summary never moves.
`#chartWrap>:is(#chartTools,#mobileChartTools,#instrumentsDrawer,#rteScrim)` absolute drawer block (styles.css:871-875) — replace with the bottom sheet.
`exploreChart` disabled state without a reason (app.js:1791) — either explain it in place ("3D needs the chart to finish loading") or hide it.
