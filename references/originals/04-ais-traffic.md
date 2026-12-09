# 04 — AIS / traffic audit and redesign

**Product:** Paloma Helm (`paloma-dashboard`), live at `https://paloma.manee-beaufort.ts.net:3000/anchor-watch-paloma/`
**Source audited:** `/Users/guyht/code/paloma-chart-overhaul-20261201/integration/` (`public/ais.js`, `public/app.js`, `public/index.html`, `public/styles.css`, `src/instruments/AisInspector.svelte`, `public/build/dashboard.js`)
**Mode:** read-only; no files in the product tree were changed.
**Evidence:** live UI screenshots in this folder; live SignalK REST/WebSocket probes; source inspection.

---

## 0. Build provenance — read this first

The deployed bundle is **not** the same revision as the checked-out source. This matters because AIS drawing changed between them.

| Check | Deployed (`/anchor-watch-paloma/app.js`, 219,121 B) | Checkout (`public/app.js`, 213,128 B) |
|---|---|---|
| Target label | `var label = selected ? name : '';` — only the selected target is named | `var label = name;` plus a 138×30 px collision cell — every target can be named |
| Symbol | `<path class="ais-rim">` + `<path class="aisT">` | single `<path class="aisT">`, no rim |
| Palette | appended overrides: `.ais-target .aisT{fill:#6517a7;stroke:#2c1046}` (purple) | `.aisT{fill:#ffcf80}` (amber) |
| Shell | two shells were observed during the audit (SVG chart and a Leaflet/map shell); the audit browser also loaded a lab proxy at `127.0.0.1:8099`, so shell switching is **not** reliable evidence about production | SVG `#chart` only |

`ais.js`, the subscription, the inspector fields and the interaction code are materially the same in both. Findings are written against the **deployed UI** (what the skipper sees) and the shared code; where the checkout behaves differently it is called out.

> Deployment hygiene defect: the AIS palette/label policy in production cannot be reproduced from the stated source checkout, and no AIS documentation exists in the integration README. Treat “what the code says” and “what the boat shows” as two different truths until the build is reconciled.

---

## 1. What is implemented today

### 1.1 Receipt path

```
SignalK AIS receiver / signalk-aiscast
        │  deltas, context = vessels.urn:mrn:imo:mmsi:<MMSI>
        ▼
WebSocket  wss://<skHost>/signalk/v1/stream?subscribe=none
        │  subscription (public/build/dashboard.js → createSignalKStream):
        │    vessels.*  navigation.position              5 s
        │                navigation.courseOverGroundTrue  5 s
        │                navigation.speedOverGround        5 s
        │                name                             60 s
        ▼
app.js receivePacket()
  · ignores own context (selfCtx) and unknown streams
  · every other vessels.* delta → aisDelta(d, t)
        ▼
PalomaAIS.ingest(a, updates, receivedAt)      public/ais.js:14–43
  · keeps newest-by-source-time position, COG (rad→deg), SOG (m/s)
  · rejects timestamps >5 s in the future or >10 min old
        ▼
AIS[context] = { label:MMSI, name, type, lat, lon, t, cog, cogT, sog, sogT, lastT }
        ▼
renderAis() every animation frame (gated to 1 s)  public/app.js:2718–2774
```

Static data:

* On every connect, `aisNames()` fetches the **whole** `/signalk/v1/api/vessels` tree to backfill `name` and `design.aisShipType.name` (`public/app.js:1010–1029`).
* Every 5 minutes it re-fetches the whole tree **if any** live target still has no name (`public/app.js:1032–1035`).
* On this boat that tree is **5.8 MB / 562 vessels**. A single unnamed MMSI-only target (common for small craft/tugs) triggers a 5.8 MB fetch every 5 minutes.

Fields actually retained and used: **name, ship-type name, position, COG, SOG, MMSI (as label), position time**. Nothing else. Callsign, destination/ETA, heading, rate of turn, AIS class, length/beam/draught, navigational status are present in the SignalK tree (verified: `navigation.headingTrue`, `navigation.rateOfTurn`, `navigation.state`, `design.length`, `design.beam`, `design.draft`, `navigation.destination.commonName`, `sensors.ais.class`, `communication.callsignVhf`) but are **not ingested**.

### 1.2 How targets are drawn

All targets live in one SVG group `#aisG` (`public/index.html:163`), below `#markG`, `#ancG` and `#boatG`, so the boat and anchor always paint on top. Each target is one `<g transform="translate(x y)">` with a 23 px invisible hit circle, a rotated symbol group, an optional vector, a selection bracket and an optional label. (Paths below are the checkout values; the deployed build draws the same shapes slightly larger — 9 px diamond, 13.9 px triangle — with a light rim. Shape/status mapping is identical.)

| State (`data-status`) | Shape | Path / size | Fill | Vector | Label |
|---|---|---|---|---|---|
| `moving` (SOG ≥ 0.5 kn **and** COG fresh) | isosceles triangle | `M0 -11 7 8 0 5 -7 8Z` (11 px tall) | solid; deployed purple `#6517a7`, source amber `#ffcf80` | dashed line, `sog × 60 s`, capped 300 m, only if ≥ 8 px | name, 12 px, offset x=19 |
| `stationary` (SOG < 0.5 kn) | **diamond** | `M0 -6 6 0 0 6 -6 0Z` (6 px) | solid | none | name |
| `unknown` (no fresh SOG/COG) | **diamond — identical to stationary** | same path | hollow, light stroke | none | name |
| `stale` (position ≥ 180 s old or socket closed) | X | `M-4 -4 4 4 M4 -4 -4 4` | hollow | none | name |

* Rotation: `rotate(COG)` only for `moving`; otherwise 0°. **Heading is never used**, so a vessel with heading ≠ COG (current, crabbing) is drawn pointing the wrong way.
* Vector: **one minute** of travel (`sog × 60`), not the 3/6/12-minute vectors used by plotters; hard cap 300 m. At 16.8 kn the vector was 45 px on a 900 px chart (measured live, `ais-moving-vector.png`) — too short to read a crossing.
* Label: 12 px `Space Grotesk`, white with a 3 px dark halo, truncated to 20 chars. Deployed build labels **only the selected target**; checkout labels all but suppresses collisions on a fixed 138×30 px grid. No zoom threshold, no priority for threat targets.
* Colour: **one colour for all targets**, independent of CPA, TCPA, type or status (hollow for unknown/stale). Deployed purple clashes with the magenta route/track annotations.
* Draw order: nearest-to-chart-centre first, **capped at 40** (`list.sort(d).slice(0,40)`), so the 40 nearest dock mates are drawn and the 41st vessel — possibly the ferry at 2 nm — is silently dropped. Threat is not part of the sort.
* Hit testing: 23 px radius in view coordinates (`hitAis`, `public/app.js:2778–2786`), nearest wins. Tap or long-press selects; Enter/Space works when the SVG target has focus; `✕`/Escape closes.

### 1.3 CPA / TCPA — absent

**There is no CPA or TCPA computation anywhere in the product.** Verified three ways:

1. `public/ais.js:1–2` states: *“This passive display does not calculate CPA/TCPA or act on any target.”*
2. A whole-tree regex for `\bcpa\b|\btcpa\b` over `public/`, `src/`, `tests/`, `docs/`, `README.md`, and the 1.2 MB minified `public/build/dashboard.js` returns **only that comment** — zero implementation. The deployed 219 KB `app.js` likewise contains **zero** occurrences of `cpa`/`tcpa`/`approach`.
3. No relative-motion, closest-approach, bearing-rate, alarm or threat code exists; `PalomaAIS` exports only `ingest`, `state`, `relative`, `coordinate`, `EXPIRE_MS`, `KN`, `norm`.

Consequences: no “is anything a problem?” answer, no threat colour, no CPA-sorted list, no CPA alarm, no “passing ahead/astern” wording. The inspector shows range and bearing, leaving the mental projection to the skipper.

### 1.4 Inspector

`<aside id="aisInspect">` is filled by Svelte `AisInspector.svelte` through `window.PalomaInstruments.ais(...)` (`public/app.js:2791–2808`).

Shown:

* Title: name, else MMSI, else “AIS target”
* Meta: ship-type name · “Last position Ns/Nm ago” · status word (`Moving` / `Stationary` / `Stale position` / `Motion unknown`)
* 2×2 grid: **Range, Bearing true, SOG, COG true**

Not shown: **MMSI** (it is the `label`, but never displayed when a name exists), **CPA**, **TCPA**, heading, rate of turn, AIS class, length/beam/draught, destination/ETA, callsign, navigational status, data source, motion age. No “Watch/Acquire”, no centre-on-target, no next/previous, no history.

Measured live (`ais-inspector-live.png`): `ALCHEMY`, *Last position 1m 38s ago · Motion unknown*, Range **20 m**, Bearing **43°**, SOG **—**, COG **—**. A neighbour 20 m away is displayed with no motion because its last COG/SOG was >60 s old.

### 1.5 Stale and lost targets

Thresholds (`public/ais.js:8`):

* `POSITION_STALE_MS = 180 000` — position older than 3 min → `stale`, drawn as an X, no vector.
* `MOTION_STALE_MS = 60 000` — COG/SOG older than 1 min → motion set to null, status `unknown` (diamond), vector removed.
* `EXPIRE_MS = 600 000` — target deleted 10 min after its last accepted position (`public/app.js:1339–1345`).

Behaviour:

* A stale target stays plotted at its **last known position** for up to 10 minutes with **no age on the chart**. A 20 kn ship travels 6.2 km in that time; the symbol is a lie by the end.
* There is no distinction between “stopped transmitting”, “out of receiver range” and “expired”.
* If the selected target is deleted, the card stays open and says *“Target no longer available on this stream”*; nothing else happens.
* No lost-target list, no lost-target alarm, no “last heard” on the chart.
* Class A at anchor transmits every 3 minutes; the 60 s motion threshold guarantees the target flips to `Motion unknown` for roughly two-thirds of every reporting cycle. Observed live: ALCHEMY went `Stationary` → `Motion unknown` between screenshots with only its position still fresh.
* `stale` and `unknown` are visually different (X vs hollow diamond) but **`stationary` and `unknown` are the same diamond**, so the four-state model collapses to three shapes and the skipper cannot tell “not moving” from “motion data missing”.

### 1.6 Many targets

Measured on the live feed at 16:10–16:16 EST:

* REST tree: **562 vessels**, **188 within 30 km**, **32 making >1 kn within 30 km**. Nearest moving: `6ZE9`, 569 m, 12.7 kn; `RAYA`, 2.45 km, 16.9 kn; `PELICANO III`, 5.1 km, 22.5 kn.
* UI at 10 M scale: **7 targets** (marina neighbours), 1 stationary, 6 unknown.
* UI at 0.5 NM scale: exactly **40 targets** — the cap — 24 stationary, 15 unknown, 1 moving. No “40 of 188” indicator, no clustering, no priority; symbols overlap in the marina and the one moving tug is buried among them.
* Labels in that 40-target view: **0 visible** in the deployed build (selected-only policy). The checkout would label some, but the fixed cell grid collapses under overlap.
* `#aisG.innerHTML` is rebuilt whenever any target moves (gated to 1 s). With ~85 AIS deltas/s on this feed, `aisRev` changes constantly; the string build and 40-group replacement run every second. Acceptable on an iPad, wasteful on the Pi.
* `AIS` is unbounded until the 10-min expiry, so distant cached vessels from the whole AIS feed (hundreds) are retained and iterated every render.

### 1.7 Interaction summary

* Tap a symbol → inspector; long-press → inspector (not the map menu); keyboard focus + Enter/Space → inspector. This part is good.
* No target list, no sort, no filter, no next/previous, no watch list.
* Closing the card loses the selection; the chart does not recentre on the target.
* Card is `position:absolute; right:10px; bottom:10px; width:min(300px,100%−20px)` — on a 390 px phone it covers most of a chart that is already only ~38 dvh tall.
* On desktop the card sits over the lower-right chart and, in the wide screenshot, covers the selected target itself; there is no leader line or pin.

---

## 2. Visual and interaction critique

### 2.1 Screenshots

| File | What it shows |
|---|---|
| `ais-inspector-live.png` | ALCHEMY selected; bracket + name; card open bottom-right; Range 20 m, Bearing 43°, SOG/COG “—”; other targets are unlabelled purple diamonds; one amber X (stale) at left. |
| `ais-many-targets.png` | 0.5 NM view, **40** purple diamonds, no labels, no vectors, no hierarchy; long-press map menu open. |
| `ais-moving-vector.png` | WM ROSS PRAGNELL selected: 1.96 nm, 86°, **16.8 kn**, COG 90°; 45 px one-minute vector; card open over the chart. |
| `ais-states-1024.png` | 1024×768 underway view: hollow purple diamonds (unknown), one filled diamond (stationary), one amber X (stale); **no labels, no vectors** on any target. |
| `dash_01_underway.png` | Reference: magenta/purple diamonds on the chart, no heading line, no name, no vector. |

### 2.2 What the eye can and cannot answer

**Can:** “Is there an AIS target near me?” — yes, a purple shape appears. Tap it and range/bearing are readable.

**Cannot:** “Is anything a problem?” — the screen gives no threat ranking, no CPA, no TCPA, no closing/opening indication, no colour hierarchy. A 16.8 kn tug at 1.96 nm and a moored dinghy 20 m away look like the same purple diamond. The skipper must select targets one by one and do vector arithmetic in their head.

**Cannot:** “Who is that?” — names are effectively absent until selection; in the 40-target view there are no labels at all. MMSI is not shown even in the card.

**Cannot:** “Is that symbol current?” — the stale X has no age, and `Motion unknown` does not say whether COG, SOG or both are missing or how old they are. ALCHEMY at 20 m with “SOG — / COG —” reads as a broken instrument, not as “Class A has not retransmitted for 90 s”.

**Cannot:** “What is it?” — ship type is a small text line in the card; there is no type icon, no length, no class, no ferry/tug/fishing distinction. The traffic that matters to this boat (ships on passage, ferries, fishing boats near anchorages) is not identifiable at a glance.

### 2.3 Defect inventory

Severity: **S1** = missing safety-critical function; **S2** = materially impairs the traffic picture; **S3** = polish/robustness.

| ID | Sev | Defect | Evidence | Fix direction |
|---|---|---|---|---|
| D01 | S1 | **No CPA/TCPA at all.** No closest-approach distance, time, or closing/opening state. | `ais.js:1–2`; whole-tree grep finds no implementation; inspector has no fields. | Add CPA/TCPA computation (section 4). |
| D02 | S1 | **No threat colouring and no AIS alarm.** All targets one colour; only the anchor has an alarm. | CSS `.aisT` single fill; no AIS notification code; alarm chip is anchor-only. | Threat model + alarm (3.3, 3.7). |
| D03 | S2 | **`stationary` and `unknown` use the same diamond.** Four states, three shapes. | `app.js:2750–2753`; both map to `M0 -6 6 0 0 6 -6 0Z`. | Distinct unknown symbol; stationary = reduced-opacity triangle + status dot. |
| D04 | S2 | **60 s motion freshness vs 3 min Class A reporting** makes targets flap to `Motion unknown` and lose their vector. | Live: ALCHEMY `Stationary` → `Motion unknown` at 1m38s with position fresh; `ais.js:8,48–50`; `tests/ais.test.mjs:46–47`. | Keep last motion for 3–4 min with an age badge; don’t erase vector until 3 min. |
| D05 | S2 | **Vector is a 1-minute lookahead, capped at 300 m**, not a plotter-style 3/6/12-min vector; unreadable at passage speeds. | `leader = min(300, sog*60*ppm)`; live 16.8 kn → 45 px. | User setting 3/6/12 min, default 6; cap by viewport fraction, not fixed metres. |
| D06 | S2 | **No target list, no CPA sort, no count of hidden targets.** | No AIS list in DOM/JS; `#aisG` only. | Traffic drawer (3.5). |
| D07 | S2 | **40-target cap sorted by distance from chart centre, not threat.** A dangerous target can be dropped while 40 dock mates are drawn. | `list.sort(d).slice(0,40)`; 40 targets observed at 0.5 NM. | Sort by threat/CPA; never drop a threat; show “N of M”. |
| D08 | S2 | **Inspector omits MMSI, CPA/TCPA, heading, class, dimensions, destination; no watch/acquire.** | `AisInspector.svelte`; live card text. | New inspector layout (3.6). |
| D09 | S2 | **Names effectively absent.** Deployed build labels only the selected target; checkout labels collide and vanish under load. | Deployed `label = selected ? name : ''`; 0 labels among 40 targets. | Zoom/priority label rules (3.4). |
| D10 | S2 | **Stale targets persist 10 min with no age and no lost state.** 20 kn × 10 min = 6.2 km of false position. | `EXPIRE_MS=600000`; X has no text; no lost list. | Age tag on symbol; 3-min stale, 6-min lost, then remove; lost section. |
| D11 | S2 | **Default view is ~0.2–0.5 nm, so passage traffic is off-screen;** no “traffic within 6 nm” summary. | 32 moving targets within 30 km; UI showed 7 at 10 M and none beyond the marina. | Traffic drawer independent of chart zoom; range rings/filter. |
| D12 | S3 | **No legend/key; purple diamonds read as waypoints and clash with magenta routes/tracks.** | Screenshots; deployed CSS override. | Legend + threat palette; reserve magenta for routes. |
| D13 | S3 | **Data volume:** 5.8 MB REST snapshot, re-fetched every 5 min while any target is unnamed; ~85 deltas/s retained 10 min. | Live measurements; `aisNames()` condition. | Fetch per-vessel static data on selection; subscribe `design.*`/`state` per target; cache names. |
| D14 | S3 | **AIS cannot be decluttered or turned off** (`cfg.ais = true` forced); no filters by moving/type/range. | `app.js` cfg init; no UI toggle. | Filters in traffic drawer; keep AIS on by default but allow decluttering. |
| D15 | S3 | **No AIS documentation and no rendering/CPA tests.** | README has zero AIS/target/CPA sections; `tests/ais.test.mjs` covers ingest only. | Document symbology/threat defaults; add CPA unit tests + screenshot test. |
| D16 | S3 | **Deployed build ≠ source checkout** (labels, palette, `ais-rim`). | Section 0. | Reconcile build; tag deployed commit. |

### 2.4 What is good and should be kept

* Ingest is careful about source time: future/old updates rejected, newest-wins per field, position and motion expire independently (`ais.js`, `tests/ais.test.mjs`).
* Self-vessel filtering and stream-identity reset on reconnect are correct.
* Tap/long-press/keyboard selection and Escape-to-close are implemented; focus is restored to the marker after closing.
* The inspector correctly suppresses range/bearing when the boat fix is stale rather than inventing values.
* Targets are drawn below the boat/anchor/mark, so own-ship orientation is never obscured.
* `aria-label` includes name and status; the 23 px hit radius is close to a 44 px touch target.

---

## 3. Redesign specification

### 3.1 Principles

1. **Answer the threat question before the identity question.** The chart must rank traffic by CPA/TCPA; names are secondary.
2. **One glance, three colours.** Safe / caution / danger must be readable without tapping.
3. **Never lie about age.** Every symbol carries its data age; stale/lost are distinct states, not decoration.
4. **The list is the chart’s index.** A CPA-sorted list is the reliable way to see traffic outside the current zoom.
5. **Advisory only.** No transmission, no autopilot, no “acquire”; COLREGS and visual watch remain primary.

### 3.2 Target symbology

| State | Shape | Size (screen px) | Paint | Vector | Label |
|---|---|---|---|---|---|
| Class A, moving | isosceles triangle, sharp bow | 14 × 20 | threat colour, solid, dark casing | solid COG, 6 min | name at ≤3 nm; always if caution/danger |
| Class B, moving | isosceles triangle, blunt bow | 10 × 14 | threat colour, solid | solid COG, 6 min | name at ≤1.5 nm; always if caution/danger |
| Stationary / moored / anchored | same triangle at 55% opacity + 3 px status dot (anchor symbol if `navigation.state` = anchored/moored) | 12 × 17 | grey/white, no threat fill | none | name at ≤1 nm |
| Motion unknown | triangle outline, dashed 3-2, small “?” at centroid | 12 × 17 | amber-grey outline | none | name if selected/threat |
| Stale position | dashed outline + age tag `2m` at the stern | 12 × 17 | amber outline | none | `NAME 2m` |
| Lost (no position 3–6 min) | hollow circle with X, age tag | 14 | amber | none | in Lost list only |
| Selected | white corner brackets + 1 px leader line to card | — | white | — | always |
| Threat | ring around symbol for danger; 2 px pulse in day, static in night/reduced-motion | +6 | red | — | always |

Colour (day / night):

* Safe: `#E8EEF5` outline, `#162737` casing / night `#9FB3C8`
* Caution: `#FFB020` / `#FFC857`
* Danger: `#FF3B30` / `#FF6B61`
* Stale/lost: `#FFB020` dashed, never red (red is reserved for collision risk)
* Selected: white

Do **not** use magenta/purple for AIS; reserve magenta for routes/tracks. Shape must encode class/state, colour only threat — colour-blind safe.

### 3.3 Threat model and default limits (15 t, ~15 m sailing vessel)

Evaluate only targets with fresh motion (COG and SOG ≤ 3 min old). If own SOG < 0.5 kn (at anchor/moored), use **range-only** rules — do not let GPS noise (observed 0.7 kn while moored) create false TCPA.

| Level | Coastal preset (default) | Inshore preset | At-anchor preset |
|---|---|---|---|
| **Danger** | CPA < **0.20 nm** AND TCPA < **10 min** | CPA < 0.10 nm AND TCPA < 6 min | range < **0.10 nm** |
| **Caution** | CPA < **0.50 nm** AND TCPA < **20 min** | CPA < 0.25 nm AND TCPA < 12 min | range < **0.30 nm** |
| Safe | otherwise | otherwise | otherwise |

Rules:

* A level applies only when **both** its CPA and TCPA limits are met; threat is the most severe level that applies (AND logic). A small CPA with a long TCPA is “safe for now” but still labelled with CPA/TCPA.
* If the target will **cross ahead** within 0.5 nm, escalate one level (crossing traffic is the real risk for a 6 kn sailboat).
* If TCPA < 0 (opening/receding), level = safe unless range < 0.10 nm.
* Hysteresis: 30 s and 0.05 nm before downgrading, so the colour does not flicker.
* Unknown/stale motion is **never** coloured safe; show it amber-grey and list it as “motion unknown”.
* Limits are user settings with the three presets; show the active preset in the traffic drawer and inspector.

Rationale: 0.5 nm is a comfortable passing distance for a 15 t yacht and 0.2 nm the minimum to accept from a ship; in confined water the inshore preset halves it. At 20 kn closing, 0.5 nm of range is only 1.5 min, which is why **TCPA, not range, drives the alarm** — 20 min gives time to assess and act. At anchor, 0.1 nm (185 m) is the “wake/drag risk” ring and 0.3 nm the “watch it” ring.

### 3.4 Vector and label rules

* Vector lookahead: user setting **3 / 6 / 12 min**, default **6 min**; length = SOG × minutes, in chart metres.
* Clamp on screen: minimum 8 px, maximum 40% of the shorter viewport edge. Draw a small predicted-position dot at the end.
* Solid line = COG; if heading differs by >10°, add a **dashed heading line** (heading is available in SignalK but not ingested today).
* Do not draw a vector for stationary targets, unknown motion, or stale positions.
* Labels: 11–12 px; priority order — selected, danger, caution, then all; show name (or MMSI if no name) at chart scale ≤ 3 nm, threat labels at any scale, no labels above 12 nm (use the list). Place with 8 px padding and a leader dot; never over the own-ship symbol or the inspector card.
* Declutter by priority, not by a fixed 138×30 cell: hide a lower-priority label if its box intersects a higher-priority one.

### 3.5 Target list (“Traffic”)

A drawer, not a modal, opened from the chart toolbar; badge shows the number of caution+danger targets.

```
TRAFFIC        2 threats · 12 within 6 nm · 187 received      [6 nm ▾] [Moving] [×]
──────────────────────────────────────────────────────────────────────────────
● RAYA            2.4 nm   CPA 0.18 nm   TCPA 4m 20s   16.9 kn   ★
● WM ROSS PRAGNELL 1.9 nm  CPA 0.31 nm   TCPA 11m 05s  16.8 kn
○ ALCHEMY         0.02 nm  —             —             0.0 kn
○ VILLA SPLIT     0.03 nm  —             —             0.0 kn
──────────────────────────────────────────────────────────────────────────────
40 of 187 shown · sort: threat, TCPA, CPA        [Show lost targets (2)]
```

* Sort: danger → caution → safe; within a band by TCPA ascending, then CPA ascending. Stationary/unknown after moving.
* Columns: threat dot, name/MMSI, range, CPA, TCPA, SOG. On phone, two lines per row.
* Filters: range 3/6/12 nm, “moving only”, “threat only”. Persist per device.
* Tap a row → select + optionally centre; star = local watch list (no transmission).
* Show received/shown counts; never silently truncate.
* “Lost targets” section: name, last heard age, last position; clear button.

### 3.6 Inspector layout

Desktop: 340 px card docked right, vertically centred, with a leader line to the target. Phone: bottom sheet, max 45% height, drag to dismiss; the chart recentres so the target is above the sheet.

```
┌──────────────────────────────────────────────┐
│ RAYA                              ● DANGER  ✕│
│ MMSI 371234567 · Cargo · 89 m · Class A      │
├──────────────────────────────────────────────┤
│   CPA 0.18 nm          TCPA 4 min 20 s       │
│   closing · passing ahead                    │
│   ┌────────── relative motion ──────────┐    │
│   │   own ▲          target ➤            │    │
│   │        ╲        ╱   CPA point ○      │    │
│   └──────────────────────────────────────┘    │
├──────────────────────────────────────────────┤
│ Range 2.4 nm   Bearing 086°                  │
│ SOG 16.9 kn    COG 090°                      │
│ Heading 092°   ROT +2°/min                   │
│ Destination BALBOA · ETA 17:40               │
│ Last position 12 s ago · AIS Class A         │
├──────────────────────────────────────────────┤
│ [★ WATCH]  [◎ CENTRE]  [COPY MMSI]           │
│ Advisory only — keep a visual watch.         │
└──────────────────────────────────────────────┘
```

* Header carries identity and the threat chip; MMSI always visible.
* Hero is CPA/TCPA, not range/bearing; wording says closing/opening and ahead/astern.
* Mini relative-motion plot: own ship, target vector, CPA point, 6-min ghost.
* Secondary grid adds heading, ROT, destination/ETA, class, length, last-update age.
* “Watch” is local only; it adds the target to the list and enables lost-target alerts. No AIS transmission, no “acquire”.
* Stale state replaces the hero with an amber banner: “Last position 4m 12s ago — vector removed. CPA/TCPA unavailable.”
* Footnote is mandatory: advisory only, not for collision avoidance.

### 3.7 Alarm

| Condition | Visual | Audible | Persistence |
|---|---|---|---|
| Danger (CPA/TCPA inside danger, fresh) | Red banner top centre: `TRAFFIC · RAYA · CPA 0.18 nm in 4 min` + ACK | 3 short beeps, repeat every 30 s until ACK or clear | Stays until ACK **and** threat clears; cannot be dismissed while still danger |
| Caution | Amber chip in the status row: `TRAFFIC · 1 caution` | none | Until clear |
| Watched target lost | Amber banner: `WATCHED TARGET LOST · RAYA · last 2 min` | none | Until dismissed |
| Anchor alarm active | Existing red anchor banner wins; traffic banner queues below it | Anchor pattern | Anchor alarm never hidden by traffic |

* No auto-silence. ACK silences 60 s, then re-arms if still danger.
* Night mode dims the panel but keeps danger red at full saturation; reduced-motion disables the pulse.
* Log the last 20 alerts (time, target, CPA, TCPA, ack) in the device cache for post-passage review.
* Do not trigger on stale/unknown motion; show “CPA unavailable — stale target” instead.

### 3.8 Decluttering and performance

* Replace the 40-nearest cap with: all danger + caution targets, then nearest safe targets up to a budget (e.g. 60), always show “N of M”.
* Cluster overlapping symbols at wide zoom into a count badge; tap expands.
* Recompute CPA/TCPA at 1 Hz, not per delta; keep rendering gated to 1 s.
* Fetch static data per vessel on first selection (`/signalk/v1/api/vessels/<urn>`), not the 5.8 MB tree; cache names/types for the session.
* Subscribe to `navigation.state`, `sensors.ais.class`, `design.aisShipType`, `navigation.headingTrue`, `navigation.rateOfTurn` per target on first sight (or read them from the per-vessel REST response). Do not add them to the wildcard subscription if it increases flood.
* Expire: position 3 min → stale, 6 min → lost, 12 min → remove. Motion 3 min → unknown (keep last vector for 3 min with an age badge).

---

## 4. What needs no new data vs what needs a new computation or field

### 4.1 No new data — can be built on today’s feed

| Capability | Already available |
|---|---|
| Oriented triangle, class/state shapes | COG + SOG + name + MMSI |
| COG vector, 3/6/12 min | COG + SOG (already ingested) |
| Name labels, zoom thresholds, decluttering | name (REST/stream), MMSI (context) |
| Threat colour **once CPA/TCPA exists** | CPA/TCPA output + static palette |
| Target list sorted by range | range/bearing (`PalomaAIS.relative`) |
| Inspector range/bearing/SOG/COG/age | existing fields |
| Stale/lost/age tags | position timestamps already retained |
| “N of M” count, filters, watch flag | local state only |
| Legend, night palette, advisory footnote | static UI |

### 4.2 New computation — no new feed, pure maths on existing data

| Capability | Inputs (all present) |
|---|---|
| **CPA / TCPA** | own lat/lon/SOG/COG + target lat/lon/SOG/COG; local ENU metres; handle own SOG < 0.5 kn (range-only) |
| Threat level + hysteresis | CPA/TCPA + user limits |
| Sort by threat/TCPA/CPA | CPA/TCPA |
| “Closing / opening / passing ahead” | CPA/TCPA + relative bearing |
| Danger alarm + ACK state | threat + local state |
| Predicted-position dot / 6-min ghost | COG/SOG |
| Watch-list lost detection | last position time |

### 4.3 New fields — exist in SignalK, not currently ingested

| Field | SignalK path | Use |
|---|---|---|
| Heading | `navigation.headingTrue` | heading line, heading vs COG |
| Rate of turn | `navigation.rateOfTurn` | turn indication |
| Navigational status | `navigation.state` | anchored/moored symbology, “not under command” |
| AIS class | `sensors.ais.class` | Class A/B shape/size |
| Ship dimensions | `design.length`, `design.beam`, `design.draft` | size-aware CPA buffer, card |
| Destination / ETA | `navigation.destination.commonName`, `.eta` | card, ferry detection |
| Callsign | `communication.callsignVhf` | card/VHF call |
| Ship type id | `design.aisShipType.id` | ferry/tug/fishing icons and priority |

### 4.4 Truly new data — not required for this redesign

* No new receiver, no new server plugin, no AIS transmission.
* Optional future: server-side CPA alarm, target history, AIS-SART/MOB decoding. Not needed for the at-a-glance problem.

---

## 5. Reference-bar scorecard

| Capability | Freeboard-SK / commercial plotter | Paloma today | Verdict |
|---|---|---|---|
| Oriented triangle with COG/SOG vector scaled by speed | yes, 3/6/12 min | triangle only when `moving`; 1-min vector, 300 m cap | **partial** |
| Name label at sufficient zoom | yes, decluttered | deployed: selected only; checkout: collides to zero | **absent in practice** |
| Threat colour by user CPA/TCPA limits | yes | none | **absent** |
| Target list sorted by CPA | yes | none | **absent** |
| One tap → details card | yes | yes, but only 4 fields | **partial** |
| “Acquire / watch” | yes | none | **absent** |
| CPA/TCPA computation | yes | none | **absent** |
| Collision alarm | yes | none | **absent** |
| Stale/lost target handling | age + lost list | X for 10 min, no age | **partial** |

**Bottom line:** Paloma today is a passive AIS *plotter overlay*, not a traffic-awareness tool. It answers “is a target near me?” but not “is anything a problem?”. The missing CPA/TCPA computation is the root cause of most visual and interaction defects; the data needed for it is already on the wire.

---

## 6. Measured evidence (16:10–16:16 EST, 2026-12-07)

* Own vessel: 9.36822 N, 79.95066 W, 0.7 kn SOG (moored), COG 294°.
* REST `/signalk/v1/api/vessels`: 5.8 MB, 562 vessels, 188 within 30 km, 32 moving >1 kn within 30 km.
* Nearest moving: `6ZE9` 569 m / 12.7 kn; `RAYA` 2.45 km / 16.9 kn; `PELICANO III` 5.1 km / 22.5 kn.
* UI at 10 M: 7 targets (1 stationary, 6 unknown). UI at 0.5 NM: 40 targets (24 stationary, 15 unknown, 1 moving) — cap reached, zero labels.
* Inspector: ALCHEMY 20 m / 043° / SOG — / COG — / last 1m38s / Motion unknown.
* Moving target: WM ROSS PRAGNELL 1.96 nm / 086° / 16.8 kn / COG 090° / vector 45 px (1-min lookahead).
* Class A at anchor: position 21:07:57, 21:08:27; COG/SOG same times; at 21:09:57 position fresh but motion >60 s → `Motion unknown`.

### Code references

* `public/ais.js:1–8` — passive disclaimer, thresholds.
* `public/ais.js:14–52` — ingest, state, stale rules.
* `public/ais.js:53–61` — range/bearing.
* `public/app.js:1008–1046` — REST name backfill, delta ingest.
* `public/app.js:1339–1345` — 10-min expiry.
* `public/app.js:2718–2774` — symbol paths, vector, labels, 40 cap.
* `public/app.js:2778–2808` — hit test, inspector fields.
* `public/app.js:2809–2837` — selection, close, keyboard.
* `public/index.html:163, 206, 430` — `#aisG`, `#aisInspect`, `ais.js`.
* `public/styles.css:99–113` — AIS palette and card.
* `public/build/dashboard.js` — `createSignalKStream` subscription (`vessels.*`, 5 s / 60 s).
* `src/instruments/AisInspector.svelte` — four-field card.
* `tests/ais.test.mjs` — ingest/state tests; no CPA or rendering tests.
* `README.md` — no AIS/traffic/CPA section.
