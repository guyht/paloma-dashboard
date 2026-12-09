# 06 — Competitive teardown: chartplotter & weather-map UIs

**Purpose:** extract implementable patterns for the Paloma helm dashboard redesign (Signal K on a Pi, tablet browser, chart-first, fixed right rail of instrument cards, floating edge buttons, popover tools, anchor mode, weather overlay + scrubber, purple-diamond AIS).

**Method:** README + source + issue tracker for the open-source projects (strongest evidence — the code is the UI); vendor help pages and long-form reviews for the closed products; one live look at windy.com. Every claim carries a URL. Claims I could not verify are in §9, not in the body.

**Confidence tags used inline:** `[src]` = read in source/docs · `[issue]` = user report in a tracker · `[review]` = third-party hands-on · `[help]` = vendor documentation · `[obs]` = observed live, no citable URL.

---

## 1. Freeboard-SK (SignalK/freeboard-sk)

The closest thing to Paloma's peer: same data source, same deployment model, same "open it in a browser on the boat" constraint. Its information architecture is the main thing to learn from — mostly as a list of what *not* to accumulate.

### 1.1 Chart control placement

Chrome is four independent zones, all floating over the chart `[src]`:

| Zone | Contents (current `master`) | Source |
|---|---|---|
| Top-left | Single 40 px FAB, hamburger, opens the main menu. Top-left corner is *reserved* — third-party widgets cannot go there. | `app.component.html` L447–468; README "Screen Widgets" |
| Left vertical toolbar (from y=60 to bottom) | **Alarms** (badge = count, pulses while unacknowledged) · **Layers** (menu: routes, waypoints, notes, regions, charts, weather, resource groups, layouts, tracks, GPX export) · **Draw/Measure/Select** (menu: measure line, bearing+distance, draw route, route-builder console, waypoint at vessel, draw waypoint, note, region) · **North-up / heading-up toggle** · **Follow vessel** · **More** (overflow) · **MOB**, pinned to the bottom | `app.component.ts` `leftToolbarItems()` L639–731 |
| Right vertical toolbar | Widgets · audio-off warning · fullscreen · constrain-zoom · invert label colour · split view · experiments · video PiP · autopilot · radar · extension buttons | `app.component.ts` `rightToolbarItems()` L741–876 |
| Bottom | Course/nav data panel: course settings, autopilot, restart XTE, reverse route, stop navigating | `app.component.html` L858–960 |
| Top status strip | Wake-lock lost, course data hidden, vessels hidden, notes hidden, "no server messages" (red wifi icon) | `app.component.html` L600–656 |

Count it: **~13 permanent controls on the left and right rails, plus a bottom bar, plus a status strip, plus a hamburger menu, plus long-press context menu.** The toolbar can be hidden wholesale by one button (`toggleToolbarButtons`) — an admission that it is too much. `More` is an explicit overflow anchor, i.e. the rail is already overflowing its own design.

Widgets are a separate, elegant mechanism: **press and hold an empty spot in a corner/edge zone for 1.5 s** (or right-click) and a list of widgets that fit that zone appears; press and hold a placed widget to configure or remove it; layout persists `[src]` (README, "Screen Widgets"). Widgets stack from the edge inward.

The instrument drawer is a bottom drawer that cycles through installed Signal K instrument webapps when more than one is selected `[src]` (README, "Instruments").

### 1.2 Gesture vocabulary

- Tap an object → properties; **long-press (or right-click) → context menu at the pointer** `[src]` (`fb-map.component.ts` `onContextMenu`, `contextMenuContent`).
- Double-click zoom is a config flag (`dblClickZoom`); wheel/pinch zoom via OpenLayers; `+`/`-` keys routed through the same zoom path as the on-screen buttons so the follow offset is preserved `[src]` (`fb-map.component.ts` L1182, L3809–3835).
- Panning while "Follow vessel" is on exits follow; there is a resume/idle path back to follow `[src]` (`exitMovingMap`, `resumeMovingMap`; issue #714 requested a timed return).
- Draw modes are modal: `drawMode`/`measureMode` flags on the map component, exited via the toolbar `[src]`.

The touch gaps are documented by users, not by me: **text selection and page pinch-zoom were fighting the map, and route creation needed a touch delay** `[issue]` — https://github.com/SignalK/freeboard-sk/issues/98. And on iOS home-screen mode, **long-press on the chart does not produce the context menu at all**, so there is no "go to here" `[issue]` — https://github.com/SignalK/freeboard-sk/issues/219. That is the single most damaging gesture bug for a touch helm: the primary "act on this place" gesture is unavailable.

### 1.3 Navigation model

No pages, no tabs: one chart plus **menus that open lists in a left panel** (`leftMenuPanel`: route list, waypoint list, chart list, note list, region list, track list, AIS list, anchor watch, layouts) `[src]` (`app.component.html` L480–560, `mainmenu` L273–343). Objects open a properties dialog. There is a split view with two chart panes, a draggable divider, swap-sides and close `[src]` (L188–223, `splitView`).

So the model is: *chart → menu → list panel → dialog*. Three levels for "edit this waypoint". Paloma's popover tools are already one level shallower.

### 1.4 Weather / timeline

Freeboard treats weather as a **resource list** (`weatherList`) and a menu item (`showWeather('forecast')`), not as a first-class layer with a timeline `[src]` (L30, L160). There is no scrubber in the core UI; forecast display depends on a plugin. Meteo stations are drawn as a windsock icon, and a user request to render them as **standard wind barbs (5/10/50 kn) with a size setting** is open `[issue]` — https://github.com/SignalK/freeboard-sk/issues/490. Verdict: Freeboard is not a model for the weather/timeline problem at all. Windy and Isomar are.

There *is* a time machine, but for the past: **History Playback** replays recorded Signal K time-series via the playback API, with a red "exit playback" button that appears in the left rail `[src]` (README "History Playback"; `leftToolbarItems` PLAYBACK branch).

### 1.5 AIS / traffic

Targets are selectable; AIS list is a left panel; "focus vessel" recolours the target red so you can follow it `[issue]` (#165 — the reporter says red does not stand out in a crowded harbour and asks for a flag). Collision alerting exists (CPA/TCPA, buddy notifications) `[src]` (README "Alarms").

The most useful evidence in the whole repo is a user comparing it to a Raymarine Lighthouse 4 and a "TZ Pro": **"if there are many dangerous targets … blinking red is much better than a little white static icon"**, and asks for **laylines to each dangerous target showing where you will meet** `[issue]` — https://github.com/SignalK/freeboard-sk/issues/246. That is the bar Paloma's purple diamonds are being measured against, whether or not the owner says so.

### 1.6 Alarm presentation

Alarms are a **list you open** (badge on the left rail, pulsing when unacknowledged) plus Signal K notifications; you can raise MOB, sinking, etc. from the UI; anchor watch, depth and CPA alarms are supported `[src]` (README "Alarms and Notifications"; `leftToolbarItems` alarms item with `badge` + `pulse`). Presentation over the chart is a notification banner/toast, not a viewport-level treatment. There is no documented severity hierarchy, no distinct shape per level, no frame, no acknowledgement protocol beyond dismissing.

Anchor watch UX complaint worth stealing: **the "set rode" step is unnecessary and the default radius should be 50–70 m or last-used** `[issue]` — https://github.com/SignalK/freeboard-sk/issues/248. Paloma has an anchor mode; this is a direct warning about a two-step anchor drop.

### 1.7 Mobile / one-hand / gloves / sun

The phone experience is the weakest part, by the maintainers' own issue titles: "Using the freeboard with mobile device is quite difficult" `[issue]` (#98); "Little space on a phone with route bar … the route bar takes a lot of space … and the same with lateral icons, is there a way to only show the hamburger menu and show all the icons if we push in it?" `[issue]` — https://github.com/SignalK/freeboard-sk/issues/131. The answer the project eventually took: collapse **two** follow/centre buttons into one three-state button (off / centred / lookahead), because screen real estate on mobile is the binding constraint `[issue]` — https://github.com/SignalK/freeboard-sk/issues/541 (closed).

No sun/glare provisions beyond an "invert feature text colour" toggle and S-57 day/dusk/night palettes `[src]` (README; right toolbar `invertColor`).

---

## 2. Windy.com

Not a plotter — a **weather map whose entire design problem is "show a coloured field without losing the map"**. That is exactly Paloma's weather overlay problem, and Windy has solved it more thoroughly than anyone.

### 2.1 Layer model and where the controls are

Windy's own API documentation describes its UI anatomy in one sentence: visualisations are controlled by **"the menu on the right, progress bar, legend, or picker"** `[help]` — https://api.windy.com/map-forecast/docs. So the canonical desktop layout is:

- **Right edge: vertical layer menu** (icon + label list; ~50 layers, grouped), not a horizontal tab bar and not a dropdown.
- **Bottom: progress bar / timeline** (the "progress bar" in their wording).
- **Bottom-right: legend** — users refer to "the legend in the lower right corner" `[issue]` — https://community.windy.com/topic/40078/weather-radar-legend/10.
- **On the map: the picker** (crosshair) with a values panel.

Three visualisation primitives are **separately toggleable**, which is the readability trick: *layers* (the colour field), *particles* (animated flow), *isolines* (pressure/contours) `[help]` (same API page, "layers, particles, and isolines"). You can run the wind colour field without particles, or particles without the field, or add isobars on top of either.

Layer selection is curated rather than exhaustive: v39 added **pinning** — long-press a layer in the menu (or a POI in "Display on map"), and it appears under a pin icon; on desktop you enter an "Arrange layers" mode where labels shake and you drag them into your quick menu `[help]` — https://community.windy.com/topic/27232/windy-39-is-here-learn-how-to-masterclass-new-features and https://community.windy.com/topic/32409/how-to-customize-your-layers-menu/7. That is the pattern for "50 layers, 6 of which this skipper ever uses".

### 2.2 The picker (point forecast)

- Tap/click the map → a **crosshair picker** with a small arrow handle; you can **drag the picker to fine-tune the location and the displayed value updates live** `[issue]` — https://community.windy.com/topic/43179/forecast-view-disappears.
- In v39 the picker became "the centerpiece": its values are shown in a **strip along the top of the screen**, with a menu on that strip for *Detailed forecast*, *Distance and planning*, *nearest Sounding measurement* `[help]` (masterclass URL above). The stated reason is "so you have more space on the actual map" `[issue]` — https://community.windy.com/topic/26793/please-bring-back-the-weather-picker-as-before/11.
- The picker **auto-closes after 3 / 6 / 9 / 12 s, or "Always on"**, configurable in Settings `[help]` (masterclass).
- Users hate both halves of that: values auto-hide and "don't return", and with "Always on" the map becomes "slow and heavy" on a tablet `[issue]` — https://community.windy.com/topic/27897/new-ui-is-very-frustrating/2.

### 2.3 Timeline

- Bottom strip, **draggable to scrub**; a **play button (white circle, red arrow) advances the timeline and animates the layer** `[issue]` — https://community.windy.com/topic/43179/forecast-view-disappears; users confirm "you can move the timeline manually by dragging" `[issue]` — https://community.windy.com/topic/25907/changed-interface/7.
- **1 h / 3 h step toggle** sits on the timeline itself, and the Android app has a **bottom bar with three segments: Time · mode · model** `[issue]` — https://community.windy.com/topic/21399/confusing-menu-time-span-android/8. Note the user complaint: "time shows what happens when you click the label" while mode/model show the current value — i.e. a control that is also a label is ambiguous. That is a naming/affordance lesson, not a layout one.
- Forecast **model** is a first-class timeline control (ECMWF/GFS/ICON…), not buried in settings `[help]` (masterclass; users ask for a default model — same thread).
- Route planning rides on the same timeline: choose departure time on the timeline and speed at the bottom-left, and the app computes the passage `[help]` (masterclass).

### 2.4 Colour ramp, legend, readability

- Ramps are **semi-logarithmic / non-uniform** by design for accumulation layers, and the legend shows the discrete steps `[issue]` — https://community.windy.com/topic/31402/snow-accumulation-legend-is-hard-to-read/2. Complaint pattern: the step spacing does not match the user's range, so the legend becomes unreadable at the ends.
- **Users can customise the colour scale** (Settings → Customize color scale → per layer), and the exported format is the same one the API's `changeColor()` accepts `[help]` — https://api.windy.com/map-forecast/docs.
- The legend is **fixed, not dynamic**: users ask for a legend that rescales to what is on screen `[issue]` — https://community.windy.com/topic/38509/enhance-with-dynamic-or-configurable-scale-legend-bottom-of-screen. And a long-standing bug: the legend shows the *default* ramp even when a custom one is active `[issue]` — https://community.windy.com/topic/42174/wind-speed-legend-does-not-match-custom-wind-speed-color-scale.
- Units are switched per-layer via a metric cycle (`cycleMetric()`, `listMetrics()`, `convertValue()` returning "label with units") `[help]` (API docs) — i.e. the unit is a property of the layer, not a global setting.
- Live observation: at 1440×900 the field is a soft continuous wash, place labels and their temperatures sit **on top of** the field and stay legible, and no chart-like detail competes underneath `[obs]`.

### 2.5 Mobile pattern

Windy's phone layout keeps the map full-bleed with a **right-hand vertical icon rail** (home, search, route planner, favourites) and a **red circular menu button at bottom-right** that opens the layer chooser; the timeline sits along the bottom with a time chip centred `[obs]`. The Android app additionally has the Time/mode/model bottom bar `[issue]` (21399). Whether the layer chooser is a true bottom sheet or a full-height panel I could not confirm on the live site — see §9. What *is* documented: the layer menu on mobile is where you long-press to pin, and pinning is the intended answer to "too many layers on a small screen" `[help]` (masterclass).

### 2.6 What Windy gets wrong (and Paloma must not inherit)

The v39 redesign generated a textbook list of complaints that all reduce to *chrome that hides itself*: timeline disappears and cannot be brought back without restarting the app; values auto-hide; the crosshair is "off in some random place on the screen"; the whole thing is "laggy" on Android `[issue]` — https://community.windy.com/topic/27232/... (comment thread), https://community.windy.com/topic/27897/new-ui-is-very-frustrating/2. On a helm you cannot restart the app to get the timeline back.

---

## 3. Isomar (jfoucher/isomar)

New (Nov 2026), GPL, Rust/GTK, explicitly "a clean-sheet rewrite of what OpenCPN does" `[src]` — https://github.com/jfoucher/isomar. Its `design/` folder is a complete, implementable spec — tokens, IA, alert hierarchy, overlay spec, 107 screen mockups. This is the single most useful document set in this teardown, and it is directly aimed at the problem Paloma has.

### 3.1 Chart control placement

From `design/ia.md` — https://github.com/jfoucher/isomar/blob/main/design/ia.md:

```
Header bar: sidebar toggle · title + SOG/connection · New route · Weather · Layers · activity · menu
Sidebar (left, overlays the chart below 1000 px)
  [ alarm / warning banners, full width ]
  [ task card ]                     [ object popover ]
  CHART CANVAS                        [ map control cluster ]
  [ instrument dashboard ]            [ ]
  [ timeline: forecast time and router clock ]
  Footer: scale bar · credits · "Planning only" · position
```

- **One left sidebar, five pages** — Passage, Weather, Traffic, Charts, Instruments. Explicitly **"no right inspector"**; objects (aids, vessels, tides, waypoints) open in a **popover on the chart**, and full detail is *pushed inside the page that owns them* `[src]` (ia.md; HANDOFF "Decisions already made").
- **Map control cluster bottom-right**, one round button per control: zoom ±, follow, course-up/north-up, layers, measure — 40 px planning, **56 px under way** `[src]` (`tokens.json`: `map-control` 40, `map-control-underway` 56 "cold or wet hands").
- **Instrument dashboard bottom-left**, floating, configurable, pinnable `[src]` (ia.md capability table).
- **One timeline** docked over the bottom of the chart for *both* the forecast time and the router clock `[src]` (HANDOFF).
- **Footer strip** holds scale bar, credits, "Planning only" pill, pointer position/depth — nothing overlaps; credits truncate first `[src]` (`overlay-spec.md` "Map furniture").

### 3.2 Planning vs under way — the mode switch

The strongest idea in the whole document set: **the layout changes with the task, automatically.**

| | Planning | Under way |
|---|---|---|
| Sidebar | Open on last page | **Hidden**; opens as an overlay |
| Instruments | Instruments page, or pinned floating dashboard | Dashboard docked bottom-left: depth + SOG in 56 px, COG + wind in 40 px |
| Task card | Router preview, route editing, measure | Navigating card: next WP, BTW, DTW, XTE, VMG, TTG, ETA, Skip, Stop |
| Follow boat | Off | On, course-up if last used |
| Control sizes | 34 / 40 px, hit-min 24 | 48 / 56 px, hit-min 44 |
| Header | New route, Weather, Layers | Stop navigation, Layers |
| Right-click menu | Full | Navigation actions first: Navigate here, Set anchor watch, Tides here |

`[src]` ia.md ("Planning and under way"), tokens.json. Under way starts **automatically when a route is started** and ends when navigation stops; a manual toggle holds until the next route start/stop `[src]` (ia.md; HANDOFF).

### 3.3 Gesture vocabulary

From ia.md "Gestures" `[src]`:

- **Long-press = right-click**: opens the actions for that place or object (context menu on iOS Day/Dusk, the app's own list at Night and Android).
- **Tap an object** → sheet (phone) or popover (tablet).
- **Pinch and double-tap** zoom.
- **Dragging the chart turns Follow off.**
- **Two-finger rotate is off by default**; the compass control sets north-up/course-up.
- Single-letter keyboard shortcuts work only while the chart has focus `[src]` (ia.md menus).

Hit areas: every chart object has a hit area of at least 24 px (planning) / 44 px (under way); every control 44 pt on iOS, 48 dp on Android `[src]` (`tokens.json` `hit-min*`).

### 3.4 Alarm presentation — the four-level model

From `design/design-system/alert-hierarchy.md` — https://github.com/jfoucher/isomar/blob/main/design/design-system/alert-hierarchy.md:

| Level | Colour | Glyph | Placement | Motion | Sound | Ends |
|---|---|---|---|---|---|---|
| **Alarm** | `alarm-bg` red | octagon + ! | full-width banner pinned top of chart **and** a 6 px frame around the chart viewport; the object on the chart turns danger colour | frame + banner edge pulse at 1 Hz; dangerous target blinks | repeating tone every 4 s until acknowledged | Acknowledge or Snooze (2 min collision, 5 min anchor) |
| **Warning** | amber | triangle + ! | banner below any alarm, or inline in the owning panel | none | one chime | clears itself; Dismiss for session |
| **Info** | blue | circle + i | toast bottom-centre above timeline | slide | none (soft tick on arrival) | auto |
| **Hint** | neutral | tool icon | inline small card | none | none | when the mode ends |

Rules that matter: **one alarm banner at a time; further alarms stack as a count ("2 alarms")**; warnings never cover an alarm; hints never use banner colours ("so the old problem of 'Drawing a route' looking like a collision is gone") `[src]`. Collision alarms **do not retrigger for the same target once acknowledged unless CPA worsens by half** `[src]`. In Night, red is reserved for alarms and is the only element above the brightness ceiling; after acknowledgement the banner dims while the condition stays visible `[src]`.

Tokens: `stroke-alarm-frame` 6 px (pulses 4→8 px at 1 Hz), `alarm-pulse` 1000 ms, `alarm-repeat` 4 s, snooze 2/5 min `[src]` (`tokens.json`).

### 3.5 Weather, timeline, and honesty about data age

- Weather is fetched **for a chosen area**: right-click → *Get weather here / for this view / for an area*, shows the download size first, then draws wind barbs, speed colours, isobars and waves **with a timeline** `[src]` (README).
- **One timeline for forecast time and router clock**; appears only when a forecast is loaded or a router preview is open `[src]` (ia.md).
- Timeline carries a **run badge: "Run 06 UTC · 5 h old"**; a stale forecast gets a warning banner past its useful life, and a stale field is **hatched at 45°** rather than recoloured `[src]` (ia.md status table; overlay-spec "Weather").
- Rendering rules that keep the chart readable: field at **55 % opacity, smooth-banded, never stroked**; **only one field at a time** (wind *or* waves *or* currents); **barbs on a 48 px grid** with standard 5/10/50 kn feathers; **gusts as a number under the barb, "never a second colour field"**; isobars 1 px every 4 hPa with labels on the line; currents as arrows in three weights by speed, nothing under 0.1 kn `[src]` (overlay-spec).
- Keyboard: ⌘→ / ⌘← = next/previous time step `[src]` (ia.md menus).

### 3.6 AIS / traffic

From overlay-spec `[src]`:

| State | Symbol |
|---|---|
| Class A under way | outline isosceles triangle pointing to COG/heading + COG vector |
| Class B | same, 20 % smaller |
| At anchor / moored | **outline circle** |
| AtoN / SART | diamond / circle-with-cross in alarm colour |
| Dangerous (CPA/TCPA in limits) | **filled** triangle, blinking, CPA line drawn from both vessels to the CPA points, name in bold |
| Acknowledged danger | filled, **steady**, no blink |
| Lost | dashed outline with a cross; removed after 10 min |

Plus two hard rules: **every overlay stroke and label sits on a 1.5 px halo** so it never reads as a chart object, and **no overlay may use a hue between 280° and 340°** because that is chart magenta `[src]` (HANDOFF "Hard constraints"; overlay-spec). Label priority is a 9-rank ladder — alarm objects, own ship, active route, AIS names, selected/hovered, other waypoints, weather labels, chart text, grid — lower priority is **hidden, never moved onto a symbol** `[src]` (overlay-spec).

Traffic gets its own sidebar page (list of targets) in addition to chart symbols `[src]` (ia.md).

### 3.7 One hand / gloves / sun

- Control sizes by mode (34/40 → 48/56 px) and hit areas (24 → 44 px), both cited above.
- **Day uses near-black on white** because of glare; alarms, depth and stale data are "designed first and checked in Day glare and Night" `[src]` (ia.md principle 2).
- Night is dim blue-grey with red reserved for alarms; **no blur or animation behind panels over the live chart**, floating cards use an opaque `card-bg`, and the canvas keeps a budgeted redraw of slow layers `[src]` (HANDOFF "Hard constraints"). That is a Pi-class performance rule written by someone who hit the same wall.
- Phone: bottom sheet with **three heights — peek 112 px (grabber, page switcher, one status line), half, full**; under way portrait = navigating card top, 2×2 dashboard bottom, sheet hidden behind a swipe from the bottom edge; landscape = readouts + Stop in a left column, controls 56 pt, screen stays on `[src]` (ia.md "Phones, foldables and tablets"; tokens `sheet-peek` 112).
- Under way, alarm Snooze/Acknowledge are at least 52 tall `[src]` (ia.md).

---

## 4. Orca (getorca.com)

The mainstream product a cruising sailor would actually compare Paloma to. Its reviews give concrete, verifiable UI facts — more useful than its marketing.

### 4.1 Chart controls and instrument model

- Chart is deliberately **simplified**: "light, gray, white and blue", subdued depth contours, one setting for the depth at which white turns blue; reviewers call it "extremely clear — navigation marks, buoys and AIS targets can be spotted at a glance" `[review]` — https://yacht.de/en/sailing-knowledge/navigation/navigation-orca-put-to-the-test-clear-map-display-and-powerful-weather-routing.
- **Instruments are a bottom tab that opens preset display pages** ("from water depth to time to destination, heel angle to tank level") `[review]` — https://floatmagazin.de/en/things/orca-in-sight?all=1/.
- Panels are **configurable by long-press on an instrument** (add/remove/rearrange), the screen can be **split chart + instruments and swiped to full-screen instruments**, and in landscape small instruments form a 2×2 block **on the left of the chart** (portrait: top on tablet, bottom on phone); "larger instruments may cause the instrument panel to take up the whole screen" `[help]` — https://getorca.com/blog/orca_instrument_panels/.
- Heading-up/north-up is a **single toggle** `[review]` — https://getorca.com/community/sailing-with-orca.

### 4.2 AIS

- Targets show **name or MMSI, speed and a heading vector without opening a menu**; **tapping a target** shows CPA and TCPA, distance, course/speed, and a plain-language collision assessment, plus a MarineTraffic photo `[review]` (yacht.de). That is the "glanceable label, detail on tap" split Paloma needs.
- AIS CPA/TCPA visualisation is a paid-tier feature `[review]` (same page, pricing table) — worth noting as a product decision, not a UI one.

### 4.3 Weather and time

- Forecast drawn **directly on the nautical chart** with **animated particles** for wind, waves or currents; values and a **time series for a selected location**; the reviewer's own comparison is "similar to Windy … but combined directly with your route" `[review]` (yacht.de).
- **Departure time is the time control**: once you set a departure time, Orca computes timings along the route and you **scroll through to see conditions at any point of the journey** `[review]` — https://pbo.co.uk/reviews/gear/is-the-upgraded-orca-navigation-system-better-than-a-traditional-chartplotter-we-test-it-over-450-miles-to-find-out.
- Model choice is hidden on cheap tiers ("you cannot see which model is being used") and manual only on the top tier `[review]` (yacht.de). Paloma should do the opposite — see Isomar's run badge.

### 4.4 Routing

Routes are **auto-routed, not hand-drawn**: set destination, start point, departure time, motor/sail; it uses polars, marks motor legs with an engine icon, and flags hazards (bridge, shallow) `[review]` (yacht.de). Waypoints can still be dragged afterwards `[review]` — https://oldboatsailor.com/orca-navigation. Paloma on a Pi cannot do this client-side; it belongs on the server or not at all.

### 4.5 Night / sun

Night mode is singled out as "one of the clearest I have seen … particularly in that awkward period when your night vision hasn't fully developed" `[review]` (PBO). No glare/sun specifics beyond that.

---

## 5. Navionics Boating (Garmin)

The incumbent every owner has used on a phone. Included because its **crosshair-first interaction** is the convention cruisers bring with them — and because it is the anti-pattern Paloma should beat.

### 5.1 Chart controls

- **Map Options button in the lower-left of the map** (or Menu → Map Options): chart layer (Nautical / SonarChart / US Govt), overlay (satellite, relief shading, sonar imagery), and **chart orientation (North up / Head up / Course up)** all in one panel `[help]` — https://support.garmin.com/en-US/navionics/faq/47L24qWLzaA2tlTO82odZ5 and https://support.garmin.com/en-US?faq=lbf2TwzwtI2huG6MX8efs5.
- Overlays are described as things you "superimpose" — relief shading, satellite, terrain — chosen from the same Map Options panel `[help]` — https://navionics.com/fin/blog/post/the-best-tools-for-sailing-in-the-boating-app.

### 5.2 The crosshair modal

Tap the map → a **crosshair with a vertical stack of action buttons on its left side** (weather, and others). Weather is reached either that way or via Menu → Weather & Tides `[help]` — https://support.garmin.com/en-GB/navionics/faq/Bz6qUY8RBi4mtjZDhE2Nb6.

This is a **two-step modal**: enter crosshair mode, then pick an action from a floating stack, then (for weather) a third step — scroll to the bottom of the weather panel and tap the Wind icon `[help]` — https://support.garmin.com/en-GB/navionics/faq/lgv58z4sFl1OZFZdFRgR9A. Three taps minimum to see wind. Paloma's "tools in popovers" is already better; the lesson is to keep it that way.

### 5.3 Weather / timeline

- 72 h wind forecast downloads for the area and is cached for offline use; **"you will see the wind forecast play on your screen … you can move the slider at the bottom"** `[help]` (same page). So: download → auto-play loop → bottom slider, one unit of work.
- Weather detail is a **panel you swipe left through** (daily ↔ hourly), with **wind / buoy / tides / current buttons** to switch category `[help]` — https://navionics.com/fin/blog/post/the-best-tools-for-sailing-in-the-boating-app.

### 5.4 Alarms / AIS

Not covered by the vendor pages I could reach; see §9. (Navionics' AIS is a paid add-on and its alarm UI is not documented in the pages fetched — I will not guess.)

---

## 6. Pattern table — what Paloma should adopt

Numbered for reference; each row is implementable as described. "From" links to the evidence, not to a marketing page.

| # | Pattern | One-line description | From | Paloma mapping |
|---|---|---|---|---|
| 1 | **Chart-first single window** | Chart fills the viewport; every panel overlays it and never resizes it; sidebar collapses to an overlay below ~1000 px | Isomar `ia.md` | Make the right rail an overlay that slides over the chart instead of a flex sibling; chart width never changes |
| 2 | **Two-mode layout (Planning / Under way)** | Layout, control size and menu order change automatically when a route starts and revert when it stops | Isomar `ia.md` | Under way: rail collapses to a 2×2 dashboard (depth, SOG, COG, wind) + 56 px controls; planning: full rail |
| 3 | **Five-page left rail, no right inspector** | One sidebar with 5 destinations; tapped objects open a popover, full detail is pushed inside the owning page | Isomar `ia.md` | Replace scattered floating buttons with a 5-item rail: Chart · Passage · Weather · Traffic · Instruments |
| 4 | **Bottom-right map control cluster with a stateful follow button** | One vertical cluster: zoom ±, one follow button cycling off → centred → lookahead (pan turns it off, icon shows state), orientation, layers, measure | Isomar `overlay-spec.md`; Freeboard #541 | Replaces the edge-scattered buttons and the separate centre/follow/north-up controls; 56 px under way |
| 5 | **Long-press = context menu at the point** | Long-press anywhere on the chart opens actions for that place: Navigate here, Anchor watch here, Measure from here, Tides here | Isomar `ia.md`; Freeboard #219 (the failure when absent) | Add a long-press action sheet; fixes the "clunky" feeling of hunting for a tool first |
| 6 | **Four-level alert hierarchy** | Alarm / warning / info / hint differ in colour, glyph *shape*, placement, motion and sound, so one missing channel still identifies the level | Isomar `alert-hierarchy.md` | Replace ad-hoc popovers; hints (e.g. "drawing a route") must never look like alarms |
| 7 | **Alarm frame, one banner at a time, repeating tone** | 6 px frame around the chart viewport pulses 4→8 px at 1 Hz; newest alarm owns the top banner, the rest collapse to "2 alarms"; tone every 4 s until acknowledged; snooze 2/5 min | Isomar `tokens.json`, `alert-hierarchy.md` | CSS-only border pulse on the chart container — cheap on a Pi; stops banner pile-up in bad weather |
| 8 | **Footer furniture strip** | One bottom strip: scale bar, credits, position/depth at pointer, "planning only" pill | Isomar `overlay-spec.md` | Absorbs the scale, position and disclaimer floating bits; frees the chart edges |
| 9 | **Overlay legibility rules: halo, reserved hue, label priority** | Every overlay stroke/label gets a 1.5 px halo; overlays may not use the chart's magenta hue band; colliding labels are hidden by a fixed 9-rank priority, never moved onto a symbol | Isomar `overlay-spec.md` | Directly fixes purple AIS diamonds vanishing into chart magenta and AIS names colliding with soundings |
| 10 | **AIS symbol encodes state** | Triangle = under way, circle = anchored, filled+blink = dangerous, dashed+cross = lost; CPA line drawn to the meeting point | Isomar `overlay-spec.md` | Replace uniform diamonds; shape carries the state, colour is secondary |
| 11 | **Glanceable AIS label, detail on tap** | Name/MMSI + SOG + heading vector visible without opening anything; tap → CPA/TCPA, distance, plain-language risk | Orca (yacht.de review) | Two-line label at zoom ≥ 12; tap opens the existing popover |
| 12 | **Weather: one field at 55 %, barbs and isobars as separate toggles** | Field never fully opaque; gusts are a number under the barb, not a second colour field; only one field at a time | Isomar `overlay-spec.md`; Windy API docs (layers/particles/isolines separate) | Weather overlay becomes 3 independent toggles: field / barbs / isobars — the chart stays readable |
| 13 | **One timeline for forecast time and route clock, with run age** | A single bottom scrubber drives both the forecast frame and the route/router clock, and shows "Run 06 UTC · 5 h old"; stale field is hatched, not recoloured | Isomar `HANDOFF.md`, `ia.md` | Merge the weather scrubber and the route ETA strip; age matters because a Pi caches GRIBs |
| 14 | **Play / pause / step / 1h-3h on the scrubber** | Play button animates the layer; drag to scrub; ←/→ steps one frame; step-size toggle on the timeline | Windy (play button, 1h/3h); Navionics (auto-play loop + bottom slider) | Keep the play button on the scrubber itself, not in a popover |
| 15 | **Pinned layers + "all layers" sheet** | A short row of pinned layers for daily use, with the full list behind one sheet; long-press to pin | Windy v39 masterclass | Six pinned: wind, gusts, waves, rain, pressure, currents; the rest behind "All layers" |
| 16 | **Point-forecast card anchored to the tap** | Tap-hold a spot → card with wind dir/speed/gust, waves, pressure, current, forecast time + age; draggable to re-sample | Windy picker; Isomar pointer readout; Navionics crosshair | Replaces "tap chart, then find the weather tool" — one gesture, one card |
| 17 | **Configurable instrument dashboard, long-press to edit** | Instruments live in one grid; long-press an instrument to add/remove/rearrange; 2×2 minimum beside the chart | Orca instrument panels | The right rail becomes one configurable dashboard; long-press edits a card instead of a hidden settings page |
| 18 | **Hero readouts at 56/40 px, tabular figures** | Depth and SOG at 56 px, COG/wind at 40 px, tabular numerals, unit as a suffix | Isomar `tokens.json` | Readable at 2 m in sun; units switch without re-laying-out the card |
| 19 | **Freshness/status dot in the header** | Connection dot: ok / stale (no data 10 s) / none; fix age beside own ship when stale | Isomar `ia.md` | Turns silent Signal K failures into a visible state |
| 20 | **Three-detent bottom sheet for narrow screens** | Peek 112 px (page switcher + one status line), half, full; object details open in the same sheet | Isomar `ia.md` | Fallback layout when the tablet is portrait or the window is < 600 px |

---

## 7. Do not copy

Things these products do that are wrong for a Pi-hosted, sunlit, gloved, chart-first tablet dashboard.

1. **Windy's animated particle field.** Continuous canvas animation over a raster chart on a Pi-class GPU means dropped frames and a hot tablet; it also hides exactly the depth contours a helm needs. Static barbs + a 55 % field give the same information for a fraction of the cost. (Windy itself draws particles as a separate toggle — https://api.windy.com/map-forecast/docs.)
2. **Windy's self-hiding chrome.** Timeline that disappears, values that auto-close after 3–12 s, crosshair that "auto-hides and doesn't return" — documented user revolt at https://community.windy.com/topic/27897/new-ui-is-very-frustrating/2. On a helm, a control that hides is a control that is gone.
3. **Windy's 50 layers and per-layer colour-scale editor.** A skipper uses 4–6 layers. The colour-scale editor is a power feature that adds a settings tree, a legend-consistency bug class (https://community.windy.com/topic/42174/wind-speed-legend-does-not-match-custom-wind-speed-color-scale) and a whole second vocabulary. Pin six, ship fixed ramps.
4. **Freeboard's four chrome zones at once** (left rail + right rail + bottom course bar + top status strip). Its own users report the phone screen is unusable with the route bar and side icons showing (https://github.com/SignalK/freeboard-sk/issues/131). Paloma's "floating buttons scattered along the chart edges" is the early stage of the same disease.
5. **Freeboard's split view / second chart pane / radar overlay / video PiP.** Two OpenLayers maps plus a radar image on a Pi in a browser is a frame-rate and memory cliff, and on a 10" tablet a split chart is two useless charts.
6. **Freeboard's 1.5 s press-and-hold to add a widget.** It collides with long-press-as-context-menu (which the same app also wants), it is undiscoverable, and 1.5 s is an eternity with cold hands. Use an explicit "Edit layout" mode instead.
7. **Hover-dependent affordances.** Freeboard's tooltips, Isomar's hover discs, Windy's hover labels. There is no hover on a tablet; every tooltip must have a visible label or a tap equivalent.
8. **Isomar's GTK/libadwaita chrome and translucency.** Their own spec bans blur and animation behind panels over the live chart (https://github.com/jfoucher/isomar/blob/main/design/HANDOFF.md). `backdrop-filter` in a tablet browser over a tiled chart is the single biggest jank source available — keep cards opaque.
9. **Navionics' crosshair-then-menu-then-icon flow.** Tap map → crosshair with a side stack → scroll → tap Wind icon: three steps to answer "how much wind tomorrow?" (https://support.garmin.com/en-GB/navionics/faq/lgv58z4sFl1OZFZdFRgR9A). Paloma should be one gesture + one card.
10. **Orca's auto-routing and server-side weather routing.** Polars + isochrones + ensemble comparison needs compute and a network the Pi does not reliably have at sea. If wanted, it is a server-side job with a cached result, never a client-side interactive.
11. **Orca's hidden forecast model.** Reviewers note you cannot see which model is being used on cheap tiers (https://yacht.de/en/sailing-knowledge/navigation/navigation-orca-put-to-the-test-clear-map-display-and-powerful-weather-routing). On a self-hosted boat the model *and its age* must be on screen.
12. **Windy's fixed legend that ignores the active ramp, and its non-uniform step spacing.** Both are documented complaints (https://community.windy.com/topic/38509/..., https://community.windy.com/topic/31402/...). If Paloma draws a ramp, the legend must be generated from the same array the renderer uses.
13. **A second navigation metaphor (tabs + sidebar + bottom sheet + popovers) on one screen.** Pick one primary (rail or sheet) and let the viewport width choose it, as Isomar does; do not ship both at once on a 10" tablet.

---

## 8. Verdict — whose information architecture should Paloma copy?

**Isomar's, decisively — with Windy's weather/timeline mechanics grafted on and Orca's instrument-editing gesture.**

Reasoning, in order of weight:

1. **It is the only one of the five designed for a fixed, always-on helm display rather than a phone in a hand or a desktop.** Its principles are ordered ("the chart comes first", "safety over style", "calm until it matters"), and the ordering resolves real conflicts: the sidebar overlays the chart rather than shrinking it, cards float and never push, and nothing is modal except an alarm or a dialog the sailor opened.
2. **It solves Paloma's exact complaint — "clunky and unintuitive" — at the level where clunkiness actually lives: the number of places a control can be.** Paloma today has floating buttons on chart edges, tools in popovers, a fixed right rail and a weather scrubber, i.e. four competing chrome systems. Isomar reduces that to: one left rail (5 pages), one map cluster (bottom-right), one instrument dashboard (bottom-left), one timeline (bottom), one footer strip, and objects in popovers. Every capability has exactly one home and at least one visible entry point; the context menu is a shortcut, never the only way in.
3. **The Planning/Under-way mode switch is the highest-value single idea in this teardown for a helm.** It changes control size (34/40 → 48/56 px), hit area (24 → 44), which instruments are visible and how big, whether the sidebar exists, and the order of the context menu — automatically, on route start. That is precisely the "one hand, gloves, sun" adaptation Paloma lacks, and it is a CSS class plus a state flag, not an architecture.
4. **Its alert model is the only one specified well enough to implement.** Four levels differentiated on five channels, one banner at a time with a count, acknowledgement that suppresses retriggering until CPA worsens by half, a viewport frame, a 4 s repeating tone, and a Night rule where red belongs to alarms alone. Freeboard's "badge + toast" and Paloma's popovers are not in the same league.
5. **Its performance constraints were written for the same hardware class.** No blur or animation behind panels, opaque card backgrounds, budgeted redraw of slow layers, token-generated colours. A Pi-hosted browser dashboard can adopt this wholesale.

Where Isomar is *not* the model, and the others win:

- **Weather and time: Windy.** Isomar specifies the weather *rendering* beautifully (55 % field, 48 px barbs, isobars every 4 hPa, one field at a time, hatching for stale) but its timeline is described in one line. Windy's scrubber with play/pause, 1 h/3 h step, model selector on the timeline and a draggable point picker is the mature interaction; take the mechanics, drop the self-hiding chrome and the 50 layers.
- **Instrument editing: Orca.** Long-press an instrument to rearrange, 2×2 small-instrument block beside the chart, swipe to full-screen instruments. That is a better answer for Paloma's fixed right rail than either Isomar's pinned dashboard or Freeboard's separate instrument drawer — it makes the rail *the* instrument surface and lets the owner shape it without a settings page.
- **AIS at a glance: Orca** (name + SOG + vector always visible; tap for CPA/TCPA and a plain-language risk verdict) **rendered with Isomar's state-encoded symbols and CPA lines.**

Concretely, the target IA for Paloma:

```
[ alarm banner, full width, only when active ]
[ chart, full bleed ]                      [ 5-icon rail, overlay ]
[ point-forecast card (on tap) ]           [ map cluster: zoom/follow/orient ]
[ instrument dashboard, bottom-left ]      [ object popover (on tap) ]
[ ONE timeline: forecast frame · route clock · play · 1h/3h · run age ]
[ footer: scale · position/depth · credits ]
```

The fixed right rail does not disappear — it becomes the **instrument dashboard**, docked right in Planning (where the owner wants his five cards) and collapsing to a 2×2 block or hiding entirely Under way. That keeps what is fast and well-cached about Paloma today and removes the four-systems-for-one-job problem that makes it feel clunky.

---

## 9. Unverified / not checked

- **Windy mobile layer chooser**: whether it is a true bottom sheet with detents or a full-height panel. Observed a right-hand icon rail and a red bottom-right menu button, but the panel itself was not captured.
- **Windy field opacity value** and whether place labels are composited above the field by design or by z-order accident. Observation only.
- **Navionics alarm and AIS presentation**: no vendor page reached that documents it; not guessed.
- **Freeboard-SK's CSS breakpoints** (`app.component.scss` returned empty at the path tried); the mobile claims rest on issue reports, not on stylesheet inspection.
- **OpenCPN toolbar / right-click conventions**: the wiki page names I tried (`toolbar_buttons`, `getting_started:toolbar`, `context_menu`) all return "This topic does not exist yet"; skipped rather than invented. If wanted, the current manual is at opencpn.org and worth a separate pass.
- **Isomar live app**: design docs and 107 mockups read; the app itself not run.
- **Orca instrument panel screenshots**: described from the vendor blog text and two independent reviews, not from the app.

---

## 10. Sources

**Freeboard-SK**
- README (features, widgets, instruments, alarms, playback): https://github.com/SignalK/freeboard-sk
- Toolbar composition: https://github.com/SignalK/freeboard-sk/blob/master/src/app/app.component.ts (`leftToolbarItems` L639, `rightToolbarItems` L741)
- Template (menus, status strip, course bar): https://github.com/SignalK/freeboard-sk/blob/master/src/app/app.component.html
- Map gestures/context menu: https://github.com/SignalK/freeboard-sk/blob/master/src/app/modules/map/fb-map.component.ts
- Issues: #98 https://github.com/SignalK/freeboard-sk/issues/98 · #131 .../issues/131 · #165 .../issues/165 · #219 .../issues/219 · #246 .../issues/246 · #248 .../issues/248 · #490 .../issues/490 · #541 .../issues/541

**Windy**
- API/UI anatomy (menu right, progress bar, legend, picker; layers/particles/isolines; custom colour scale): https://api.windy.com/map-forecast/docs
- v39 masterclass (pinned layers, picker, auto-close, route planning on timeline): https://community.windy.com/topic/27232/windy-39-is-here-learn-how-to-masterclass-new-features
- Pinning layers: https://community.windy.com/topic/32409/how-to-customize-your-layers-menu/7
- Picker drag + play button: https://community.windy.com/topic/43179/forecast-view-disappears
- Picker "always on" rationale: https://community.windy.com/topic/26793/please-bring-back-the-weather-picker-as-before/11
- Timeline drag: https://community.windy.com/topic/25907/changed-interface/7
- Time/mode/model bar and 1h/3h: https://community.windy.com/topic/21399/confusing-menu-time-span-android/8
- Self-hiding chrome complaints: https://community.windy.com/topic/27897/new-ui-is-very-frustrating/2
- Legend lower-right: https://community.windy.com/topic/40078/weather-radar-legend/10
- Legend vs custom scale bug: https://community.windy.com/topic/42174/wind-speed-legend-does-not-match-custom-wind-speed-color-scale
- Fixed legend / dynamic request: https://community.windy.com/topic/38509/enhance-with-dynamic-or-configurable-scale-legend-bottom-of-screen
- Non-uniform steps: https://community.windy.com/topic/31402/snow-accumulation-legend-is-hard-to-read/2

**Isomar**
- Repo/README: https://github.com/jfoucher/isomar
- IA, modes, capability map, gestures, phone/tablet: https://github.com/jfoucher/isomar/blob/main/design/ia.md
- Alert hierarchy: https://github.com/jfoucher/isomar/blob/main/design/design-system/alert-hierarchy.md
- Overlay spec (own ship, routes, AIS, weather, labels, furniture): https://github.com/jfoucher/isomar/blob/main/design/design-system/overlay-spec.md
- Handoff (decisions, constraints, phases): https://github.com/jfoucher/isomar/blob/main/design/HANDOFF.md
- Tokens (sizes, hit areas, alarm timing, sheet): https://github.com/jfoucher/isomar/blob/main/design/tokens.json

**Orca**
- Instrument panels (long-press edit, 2×2 block, swipe full screen): https://getorca.com/blog/orca_instrument_panels/
- Yacht.de long-term test (chart style, AIS tap, weather particles, models, pricing): https://yacht.de/en/sailing-knowledge/navigation/navigation-orca-put-to-the-test-clear-map-display-and-powerful-weather-routing
- Float Magazin (Instruments tab at the bottom): https://floatmagazin.de/en/things/orca-in-sight?all=1/
- PBO 450-mile test (departure time + scroll conditions, night mode): https://pbo.co.uk/reviews/gear/is-the-upgraded-orca-navigation-system-better-than-a-traditional-chartplotter-we-test-it-over-450-miles-to-find-out
- Community review (heading-up toggle, instrument pages): https://getorca.com/community/sailing-with-orca

**Navionics**
- Map options / layers / orientation: https://support.garmin.com/en-US/navionics/faq/47L24qWLzaA2tlTO82odZ5
- Map options access: https://support.garmin.com/en-US?faq=lbf2TwzwtI2huG6MX8efs5
- Weather access points: https://support.garmin.com/en-GB/navionics/faq/Bz6qUY8RBi4mtjZDhE2Nb6
- Wind forecast: 72 h download, auto-play, bottom slider: https://support.garmin.com/en-GB/navionics/faq/lgv58z4sFl1OZFZdFRgR9A
- Overlays and weather panel (swipe daily/hourly, wind/buoy/tides/current): https://navionics.com/fin/blog/post/the-best-tools-for-sailing-in-the-boating-app
