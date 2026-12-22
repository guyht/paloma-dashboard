# Paloma Helm on a recreational sailboat

A helm you can glance at with a hand on the tiller. Start on the chart, see the boat and the next leg, check depth and wind, look ahead for traffic or changing conditions, and return without losing your place. Daylight, night, wet hands, rotation, a slow onboard network and interrupted data are normal operating conditions.

## Approaches

Use one living MapLibre chart for navigation, weather and plotting. This fits the owner's choice of full pages for detailed work with a single action back to the exact chart view. Keeping a different camera for each mode would allow independent framing, but make comparing the same spot cumbersome. A permanent instrument column plus stacked drawers costs too much phone space. Keep the existing Svelte and Signal K stack and its explicit split-chart comparison.

Interaction references include [finding a saved route on the map in Navionics](https://support.garmin.com/en-GB/navionics/faq/alKnnburZg4o7E8B3G8a17/), [the direct ruler, layers and instruments in TZ iBoat](https://userguide.mytimezero.com/tz-iboat/GettingStarted/Interface_Overview.htm) and [keeping a Windy picker in place while scrubbing](https://community.windy.com/topic/26793/please-bring-back-the-weather-picker-as-before/16). Give Paloma its own visual identity.

## Helm layout

Proposed phone, underway, with an active leg. Values are illustrative.

```
┌─────────────────────────────────┐
│ Next  Breakwater   049°T  1.8 nm│
│ XTE 0.02 nm port           GPS ✓│
│                                 │
│  Layers                     N ↑ │
│                    ◇            │
│                 ╱               │
│              ▲                  │
│                                 │
│  Measure                 Locate │
│ SOG      Below keel   Apparent  │
│ 5.7 kn     8.2 m    42°P  16 kn │
│ Chart  Weather  Routes  AIS  More│
└─────────────────────────────────┘
```

Use in-flow instrument and navigation rows. Keep the center clear. One tactile bottom bar with icon and short name replaces the duplicate Pages and More pickers and the extra Show controls step. More offers secondary destinations directly in a compact strip. In weather the timeline takes the place of the instrument row. In plotting the row holds edit actions. Keep Chart one tap away. On wider displays, put additional live instruments beside the chart and give detailed tasks room for related columns. Use the same order, terms, icons, actions and unit conventions. Preserve pinch and drag, mouse, keyboard and visible focus. Don't turn chart drags or table scrolls into page changes.

Use deep marine blue #102940, porcelain #F7FAFC, slate #405D70, signal blue #075DA8, amber #FFBC47 and danger red #B32632. Apply a dim high-contrast night palette throughout. Preserve chart-provider colours and the meaning of navigation symbols. Local Space Grotesk with tabular numbers, short mixed-case labels, prominent numeric values and smaller units. Align labels left, comparable values right, and navigation icons centrally above their labels. Use a restrained outline and a distinct active indicator. Minimum 44 CSS pixel touch controls. A previous concept with a separate floating control for every action competed with the chart. Group related actions at the edges, keep warnings legible, and let the wind and boat motion draw the eye.

## One interaction model

- Only one overlay menu at a time. On phones in either orientation the combined visible menu area must stay within 20% of the visual viewport area. Count headers and close buttons. No full-screen scrim. Use a horizontally scrollable row with a fixed dismiss action in short landscape. Do not bury controls in small vertical scroll boxes. A deliberate chart or weather long press or right click is the only menu exception. Keep safety status, the fixed navigation and instruments in layout, clear of menus.
- Chart tap inspects. Hold or right click acts on a geographic point. Keep direct access to center, measure and chart layers. Show GPS quality and the age of stale values. Retain scale, sources, coverage and offline indicators. Never substitute heading for course over ground, true for apparent wind or another depth reference for depth below keel. Show wind side with a letter and direction. With no active leg give the area back to the chart. While following, returning tracks fresh vessel position. Otherwise restore center, bearing, pitch, zoom, layer, split and selection. Explicit locate or fit actions intentionally change the view.
- Routes and passage review use a page for saved routes, leg order, speed, weather, and explicit activation review. Plot on chart with undo, a selected point and a return to details. Preserve drafts. Waypoints and notes use lists and forms with deliberate map placement. Put transfers and destructive actions with their objects. Retain confirmation and undo semantics.
- AIS tap shows a compact name, closest approach, time and details action. Use a page for the priority roster, watch list, filters, target detail and alert log. Keep active alarms available throughout and the external anchor watch read-only. Preserve existing alarm logic and freshness thresholds.
- Weather has a layer strip, a fixed point probe and one UTC playhead. Tap to sample, drag to explore time, play, pause or return to now. Show time, units, source, age and coverage. Forecast details and comparison use pages. Radar and lightning have their own scan clocks. Tides has station, next extrema, height, clearance and station location. History separates recorded replay and its return to live from the forecast clock.
- Instruments on Boat give wind, COG, true heading, next leg, ETA, depth and trends precedence underway. Energy holds house charge, load, generation and history. Vessel holds system detail and sensors. Keep unit, missing data, source and age presentation consistent. Show contextual details on demand. Keep functions reachable and remove duplicate paths and redundant text.

## Weather and charts

Start a background check at app mount on every page, independent of opening Weather. Request current wind first, then current data for every available local forecast layer including directional and period companions, latest local radar and lightning, local station data and visible local satellite coverage. Fill the forecast horizon in proximity order, favouring the scrub direction. Recheck while open, on reconnect and return to foreground. Retry with bounded backoff. Deduplicate with visible requests and yield to visible map and weather work. Use the configured onboard feed for automatic downloads. Keep opt-in external requests that reveal an area user initiated. Respect provider freshness, timestamps, storage policy and permissions. Separate observations from forecasts and stale from current. Preserve offline access to validated data.

Keep a single particle canvas alive through scrubs and playback. Interpolate east and north components at the continuous playhead between compatible adjacent grids in the same run, including reverse motion. Synchronize colour, motion, point and time. No interpolation across gaps, land masks, different geometry, model runs, observation scans or missing samples. Show loading or missing coverage explicitly. Pause animation while hidden and respect reduced motion. Target smooth 60 Hz interaction with a 30 fps minimum benchmark on a warm representative device, reporting actual measurements and device limits separately.

Expand the current 128-tile cache into a bounded persistent store for eligible local charts. Prioritize visible tiles, then pan direction, neighbouring edges, likely zoom levels and near-term course. Deduplicate work and cancel obsolete speculation. Keep source identity, native bounds, existing zoom safeguards, response validation and expiry. Evict in batches and recover from storage denial or quota pressure. Never bulk-download third-party imagery or represent an expired tile as current.

## Behaviour at boundaries

- Opening Weather or requesting passage review retains the current labelled public fallback using the rounded area when the onboard forecast fails. Startup downloading stays local. No background request sends the boat position or route to public providers.
- Save the original chart camera and follow state once when leaving Chart, including when entering Weather or plotting. Chart returns to that view even after exploring or fitting elsewhere. Explicit actions such as Locate or Center override it. Returning from details to Weather or editing restores that activity's own point, view and time. Keep the map mounted.
- Use declared forecast cadence if present. Otherwise infer the shortest normal positive interval in the current series and allow a change in spacing only where consecutive intervals confirm the new cadence. A lone wider interval is a gap. Interpolate only within one validated layer and publication, with adjacent timestamps and compatible grids. If no run ID exists, limit reuse to the same manifest instance. Use exact samples at endpoints. Keep the last valid frame labelled with its actual time during loading and mark missing data unavailable.

## Acceptance

Check small and large phones in both orientations, iPad portrait and landscape and desktop. Exercise chart, every menu, full pages, day and night, keyboard and touch, route plotting, active alerts, dropped data and recovery. Assert overlay geometry, focus return and camera restoration. Measure cold and repeated tile requests and verify eviction, offline and interrupted loads. Prove downloads start with Weather unopened and new runs supersede old ones. Test interpolation across north, calm and masked cells, retained particles during forward and reverse drags, selector responsiveness, and frame timing. Replace the obsolete test requiring wind to vanish during a scrub. Run type checks, targeted unit and browser tests, inspect rendered layouts, and report remaining regressions and untested hardware. Work against the simulator only. No deployment, new boat commands, chart reauthoring or change to alarm thresholds.

The builder chooses exact breakpoints, cache and memory budgets, particle density, tuning and component boundaries based on measured behaviour. The proposed visual system and reading order can be refined after inspection.
