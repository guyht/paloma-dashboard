# 02 · Anchor watch — Paloma dashboard deep dive

Audit date: 2026-12-07. Read-only: no repo writes, no deploy, no SSH to the boat.

**Sources read**
- Live app: `https://paloma.manee-beaufort.ts.net:3000/anchor-watch-paloma/` (package `paloma-dashboard` 1.2.1).
- Checkout: `/Users/guyht/code/paloma-chart-overhaul-20261201/integration/` — `public/anchor.js` (237 lines), `public/anchoring.js` (172), `public/anchor-overlays.js` (172), `public/anchor-map-ui.js` (69), `public/app.js` (anchor wiring), `public/index.html`, `public/styles.css`, `README.md`.
- The **deployed** build differs from the checkout in one material way: the live `app.js` still exposes an `APPLY RADIUS` button wired to `anchorCommand('setZone', …)` via `mayApplyLegacyRadius()` (deployed `app.js:3895`), while the checkout replaced it with `PREVIEW ON MAP → startAnchorPreview()`. `anchor.js` is byte-identical in both and refuses every `setZone` (`anchor.js:190`). So on the live app the radius control is a **live dead end**; in the checkout it is a **disabled dead end**. Both are dead ends.

**Method / honesty about the mocks**
- Live captures were taken against the real app in its real state (anchor **OFF**, boat underway at 0.6–1.8 kn).
- Armed / warn / alarm / position-loss states cannot be produced on a real anchored boat from here, so they were captured against a **local harness**: a byte-for-byte copy of the deployed `public/` served from `127.0.0.1:8099` with mocked Signal K REST + WebSocket (`~/.hermes/cache/scratch/anchor-lab/`). No request ever reached the boat; the mock only replays JSON. Anything in this document that is a *code* fact is cited to file:line; anything that is a *visual* fact is cited to a capture, and the capture's provenance (live vs lab) is stated.
- Screenshots: `analysis/02-armed-day.png`, `02-alarm-night.png`, `02-preview-deadend.png`, `02-apply-refused.png`, `02-drop-anchor-up.png`, `02-drop-confirmed.png`, `02-live-anchor-up.png`.

---

## 1. What it does today — state machine as implemented

### 1.1 Authoritative inputs

| Input | Path | Owner | Freshness rule |
|---|---|---|---|
| Watch state | `navigation.anchor.state` (`on`/`off`) | Hoeken plugin | record ≤ 45 s (`anchor.js:97`) |
| Anchor position | `navigation.anchor.position` | Hoeken | required while `on` |
| Watch zone | `navigation.anchor.watchZone` (circle / sector / polygon) | Hoeken | required while `on` |
| Distance | `navigation.anchor.currentRadius` → `snapshot.distance` | **Hoeken computes it** | none of its own |
| Alarm | `notifications.navigation.anchor` (`state`, `message`, `method[]`) | Hoeken | ≤ 45 s |
| Boat fix | `navigation.position` | GPS | fresh ≤ 15 s, lost at 45 s (`app.js:45, 1322`) |
| Stream | Signal K WebSocket | — | must be `OPEN` for any command |

Everything the dashboard shows about the watch is **server-derived**. The dashboard never computes distance itself, never decides that a zone is breached, and never decides that a watch is safe. That is deliberate and it is the single best structural decision in the feature.

### 1.2 States

**Server states:** `ON`, `OFF`, `UNKNOWN` (`snapshot.on === null`, e.g. plugin absent or first read failed).

**Local readiness / degradation overlays** (composable, and each has its own visual):

| Overlay | Trigger | Where it shows |
|---|---|---|
| `stale` | no anchor state received for > 45 s (`app.js:409`) | status line `· stale`, plus banner `⚠ ANCHOR STATE STALE` |
| `unverified` | active but missing notification / zone / position, or stale, or socket closed (`app.js:421`) | status line `· alarm status unverified` |
| `disconnected` | socket not `OPEN` | status line `· disconnected`; all anchor buttons disabled |
| `posLost` | no boat fix for > 45 s while armed (`app.js:1322`) | banner `⚠ BOAT POSITION LOST`, boat glyph hidden |
| `pending` | command in flight (`anchor.js:203`) | button label `ANCHOR PENDING…`, all controls disabled |
| `muted` | device preference | button becomes `UNMUTE THIS DEVICE` |
| `snoozed` | 5 min, in-memory only (`app.js:3787`) | no visual at all |

**Notification states consumed:** `normal` (calm), `warn`/`alert` (banner + snooze/mute shown), `alarm`/`emergency` (banner + snooze/mute + siren). Anything else is treated as not-an-alarm.

### 1.3 Transitions

```
             DROP ANCHOR (POST /plugins/hoekens-anchor-alarm/dropAnchor)
   OFF ─────────────────────────────────────────────────────────────► PENDING ──► ON
     ▲   guards: usable() && sock OPEN && fresh fix                       │        │
     │            zone = circle(radiusDraft)  ← device-persisted value    │        │
     │                                                                    │ 15 s no confirmation
     │        RAISE ANCHOR (POST raiseAnchor)                             ▼        ▼
     └──────────────────────── ON ──────────────────────────────────  UNCERTAIN (message only)
                                                                        (no retry, no rollback)

   ON ──► PREVIEW (draft centre/radius, local only) ──► APPLY  ⛔ refused, always
```

- **Drop** (`anchor.js:187`, `app.js:399`): requires `on === false`, `usable()`, socket `OPEN`, fresh boat fix. Body = `{position: current fix, zone: {type:'circle', radius: radiusDraft}}`. **No depth is read, no rode is entered, no scope is validated, and there is no confirmation step** — the POST fires on the first tap (verified in the lab: `02-drop-anchor-up.png` → `02-drop-confirmed.png`, no dialog, button went straight to `ANCHOR PENDING…`).
- **Raise** (`anchor.js:187`): requires `on === true`. One tap, no confirmation.
- **Set zone**: **impossible from the dashboard.** `anchor.js:190` returns `false` with `Apply unavailable: this Signal K integration has no confirmed atomic anchor-update guard.` before any network call.
- **Command confirmation** (`anchor.js:170`): HTTP 200 + `{statusCode:200, state:'COMPLETED'}` is *not* success. A newer authoritative record must arrive (`timestamp > started && revision > p.revision`) **and** the zone and position must match the body. Timeout at 15 s → `Anchor command confirmation timeout; result uncertain.` Nothing retries; nothing rolls back.
- **Preview** (`anchor.js:51`): can start only when identity + `usable` + fresh fix + notification `normal` + `on` + position + zone all hold. It is cancelled by Escape, by `visibilitychange`, and by any change to the identity/position/zone/notification signature (`check()`).

### 1.4 What actually triggers an alarm

**Only the server's notification state.** The client computes no alarm of its own:

- banner + snooze/mute: `snap.notification.state` ∈ {`warn`,`alert`,`alarm`,`emergency`} (`app.js:443`)
- siren: `PalomaAnchor.wantsSound()` — state ∈ {`warn`,`alert`,`alarm`,`emergency`} **and** `method` contains `sound` **and** anchor data ≤ 45 s old **and** not muted **and** not snoozed (`anchor.js:48`, `app.js:1324`)
- the distance number's colour is cosmetic: `pct > 1 → bad`, `pct > 0.8 → warn` (`app.js:2176`). It does **not** raise the banner and does **not** sound.

Consequence: if the Hoeken plugin is silent, misconfigured, or its notification has no `sound` in `method`, Paloma shows a red distance but makes **no sound**. Conversely a server alarm sounds even if the dashboard's own arithmetic would disagree.

### 1.5 Position loss / GPS drop

- Boat fix stale > 45 s → `S.posLost` → banner `⚠ BOAT POSITION LOST`, boat glyph removed from the chart, watch chip becomes `— of 35 m` (`02-armed-day.png` vs position-loss capture).
- **The siren does not fire.** `audible` depends on the *notification*, not on `posLost` (`app.js:1324`). A blind watch is silent.
- **The DISTANCE readout keeps the last server value.** In the position-loss capture the strip still read `28.9 m` while the banner said position lost and the chip said `—`. There is no age stamp on that number.
- If the *network* drops instead of the GPS, `sockState !== 'OPEN'` disables commands and, after 45 s, `stale` raises `⚠ ANCHOR STATE STALE`. Sound stops at the same 45 s boundary because `audible` requires `lastReceived` ≤ 45 s. **The alarm goes quiet exactly when the data goes dark.**
- Hoeken itself may still be alarming server-side in both cases — the dashboard neither knows nor says so.

### 1.6 Advisory vs enforced

| Thing | Status |
|---|---|
| Drop / raise | **Real writes** (the only enforced actions) |
| Zone / radius change | Impossible (blocked client-side) |
| Alarm | Advisory mirror of the server; sound is local |
| Mute / snooze | Local only, per device; server alarm and other devices unaffected |
| Distance, swing fit, wind rose, scope | Advisory |
| Any prevention (e.g. "don't drop in 40 m with 30 m of chain") | **None exists** |

### 1.7 What is persisted

| Item | Where | Survives reload? |
|---|---|---|
| Anchor state, position, zone, distance | Hoeken server | Yes (re-read every 15 s + WS) |
| `mapMode` (anchor/underway) | `localStorage aw.shared.cfg` | Yes |
| Radius draft | `localStorage` (`anchorRadiusDefault`) | **Yes — and it is the value the next drop uses** |
| Mute | `localStorage` | Yes |
| Snooze (5 min) | in-memory `S.snoozeUntil` | **No** — a reload un-snoozes and the siren resumes |
| Overlay wind/fit cache | device cache, per session id | Yes |
| Nothing local ever re-arms a watch | by design | — |

---

## 2. UX critique, surface by surface

### 2.1 Where is "set anchor"? — two entry points, both buried

- **`DROP ANCHOR`** lives in the Readings strip (`index.html:233`), which is **collapsed by default** (`chartReadings` hidden; verified live: `readingsHidden: true` until the bottom-left chip is tapped). So arming is: tap the small `Anchor Up ⌃` chip at the bottom-left, then tap `DROP ANCHOR`.
- **Long-press / right-click on the chart** opens Map actions with `⚓ SET ANCHOR HERE` — but when the watch is already ON that item is hidden and replaced by `PREVIEW MOVING ANCHOR HERE` (`app.js:3222`). There is no single, always-present, primary "anchor" action.

Measured: **2 taps** from the live anchor-up screen to a dropped anchor (`02-live-anchor-up.png` → strip → DROP ANCHOR), and **0 of those taps ask about depth, rode, or radius.** The radius that gets armed is whatever the slider was left at on that device — in the lab it silently carried `50 M` from a previous session into `NEXT DROP RADIUS · 50 M` and posted that draft on the drop (`radiusDraft` is persisted in `localStorage` as `anchorRadiusDefault`). A skipper has no way to see, at the moment of dropping, what radius they are committing to beyond a small grey label.

Compare the prior: one big "Drop anchor" that captures position **and** depth and proposes a radius. Paloma captures position only.

### 2.2 Where do you set the radius? — a control that cannot work

This is the headline defect.

- While **anchor up**: `RADIUS DRAFT · 35 M` + slider (live: `NEXT DROP RADIUS · 35 M`). This is the only radius input that actually affects anything, because it feeds `dropAnchor`.
- While **armed**: live build keeps the slider enabled, relabels it `RADIUS DRAFT · 50 M`, and enables `APPLY RADIUS` as soon as the draft differs from the live radius. Pressing it does nothing except print, in the 11 px grey status row at the top of the window:

  > `Apply unavailable: this Signal K integration has no confirmed atomic anchor-update guard.`

  (`02-apply-refused.png`; code: deployed `app.js:3895` → `anchor.js:190`.)
- The **map does not preview the draft**: the dashed watch circle stays at the live 35 m while the slider reads 50 m. The number and the picture disagree, and nothing says which one is real.
- The checkout's replacement — `PREVIEW ON MAP` → `Anchor watch preview` panel with lat/lon/radius fields and draggable handles — is a **better interaction wired to a permanently disabled button** (`02-preview-deadend.png`: draft radius 45 m drawn in orange, `Apply` greyed, `Apply unavailable: …` printed under it). It is only reachable via right-click → `PREVIEW MOVING ANCHOR HERE` (2 gestures) and it *cannot* be reached at all from the readings strip in the deployed build.
- Net effect: **once the anchor is down, the radius is immutable from the dashboard.** The only path to change it is Hoeken's own webapp, which the dashboard never links to, never names in the UI, and never tells you to open. The refusal text is written for a developer ("confirmed atomic anchor-update guard"), not for a person at 3 a.m.

Judged as a user: the app teaches you a gesture, accepts the gesture, and then refuses it with jargon. That is worse than not offering the control.

### 2.3 Wind rose — what it actually shows

`Layers → Wind rose` (2 taps) opens a floating `ANCHOR OBSERVATIONS` panel that sits **on top of the chart** (bottom-centre), in ~10 px type.

- Content: 16 sectors of wind-**FROM** direction, stacked by speed band (2–5, 5–10, 10–15, 15–20, 20–30, 30+ kn), petal length = **fraction of observed time**, calm shown separately, plus `Since <timestamp> · N% observed · max X kn · calm N%`.
- Source-pinned to the live true-wind source, `:last` only, bounded to 7 days, gaps not invented (`anchor-overlays.js:61-97`, `anchoring.js:23`).
- Its empty state is unhelpful: with no history it renders an empty dial plus `0% observed · max — kn · calm 0%` and the instruction "Tap or hover a petal…" — pointing at petals that do not exist.
- It is a **historical** rose. It tells you where the wind has been since you dropped, which is genuinely useful for judging the swing sector — but it is not drawn *on the chart* as a swing sector, it is a separate dial you must toggle on, and it is invisible while underway.

### 2.4 "Fit" (swing-circle fit) — the best analysis in the app, and it is unreachable

`anchoring.js` contains a careful robust (deterministic RANSAC) swing-circle fit: ≥30 fixes over ≥10 min, ≥60° of swing, temporal stability across three subsets, RANSAC-tolerated outliers, sustained-departure detection, GPS-to-bow geometry correction, loaded upwind-ray consistency as an extra gate, tide-adjusted future scope, and a `guardProposal()` fingerprint so a reviewed correction cannot be applied against changed inputs. It is the most sophisticated code in the feature and it is deliberately conservative (a "candidate", never proof).

**There is no way to turn it on.** The renderer looks up `anchorFitBtn` with a null guard (`anchor-map-ui.js:9`); that element does not exist in the deployed `index.html` (verified: `anchorFitBtn: MISSING`). The section is permanently `hidden`. So:

- the swing-circle *history trace* the design prior asks for does not exist on the chart;
- the only scope guidance in the entire product (`Minimum possible rode … entered rode scope 5.0:1 · tide range 4.8–5.3:1`, `fitScope`) is unreachable;
- the fit's drift detection ("Sustained position departures suggest drift") never runs for the user.

This is dead code with a safety story attached, and it should either be surfaced or deleted — shipping it half-wired is the worst option because the README promises it.

### 2.5 What the alarm looks like

Captured in both themes (`02-alarm-night.png`, warn equivalent in day).

- **Shape:** a full-width solid bar pinned to the very top of the chart pane, ~40 px tall, uppercase 12 px text, the server's own message (`ANCHOR DRAGGING: 41.5 M FROM ANCHOR, WATCH RADIUS 35 M`). The distance number in the strip turns red (`rgb(220,61,39)`), the watch zone turns dashed red, the chart background tints.
- **`warn` and `alarm` are visually identical.** Same solid red bar, same red number, same snooze/mute buttons. Only the words differ. A half-asleep skipper cannot tell "approaching the boundary" from "outside the boundary".
- **No escalation over time.** The bar does not grow, flash, pulse, or take over the screen; the siren is one square-wave 620→980 Hz sweep repeating every 800 ms regardless of severity (`app.js:1091`).
- **The siren requires a prior touch.** `AudioContext` is only unlocked on `pointerdown` (`app.js:1089`). A tablet left on the dashboard since yesterday, or a page opened by the service worker after a reboot, produces a **silent** alarm — banner only.
- **Silence is not distinguishable from safety.** `SNOOZE THIS DEVICE 5MIN` sets an in-memory timer and shows nothing; there is no countdown, no "snoozed until 03:42" and no indication on any other device.
- **Position loss is silent** (§1.5), and the banner it raises is the same red bar with different words.
- **Overlay collision:** in the armed capture the boat glyph sat underneath the `PAIR UNAVAILABLE` chip at the right edge of the chart. Chart-side buttons can cover the one glyph that matters.

Credit where due: the banner text is the **server's own sentence**, not a generic "Alarm!" — that satisfies the "say what happened in plain words" prior as long as Hoeken's message is good. And snooze silences sound without hiding the alarm, which is the right trade.

### 2.6 Tap counts (live app, anchor up, desktop)

| Task | Taps | Notes |
|---|---|---|
| Arm a watch | 2 | chip → DROP ANCHOR. No depth, no scope, no confirm. |
| Set the radius you will drop with | 3 | chip → drag slider → (no numeric entry; 1–100 m default range, widened only if the draft already exceeds it) |
| Change the radius while anchored | 3 | chip → drag slider → APPLY RADIUS → refusal. **0 effect.** |
| Preview a moved anchor | 2 gestures + drag | right-click → PREVIEW MOVING ANCHOR HERE; Apply disabled |
| See the wind rose | 2 | Layers → Wind rose; panel covers the chart |
| See swing-circle fit | **impossible** | no control exists |
| Acknowledge an alarm on the server | **impossible** | plugin exposes `status.canAcknowledge`; dashboard only snoozes locally |

---

## 3. Redesign

### 3.1 Principle

The anchor is not a panel; it is a **mode of the chart** with a watch state that must be impossible to misread from across a dark saloon. Three rules:

1. **One state, one colour, everywhere.** Armed / warning / dragging / blind are four distinct, persistent, full-chrome states — not a chip, not a status line.
2. **The radius is a number in metres that the skipper types or drags, and the app either honours it or does not offer it.** No control that cannot complete.
3. **A watch that cannot see is as loud as a watch that is dragging.**

### 3.2 Set-up flow — "Drop anchor" (3 taps, ≤ 20 s)

Tap **`⚓ DROP ANCHOR`** (single primary action, always in the same place, present in anchor mode and reachable from Underway) → a bottom sheet, not a dialog:

```
┌ DROP ANCHOR ─────────────────────────────────────────┐
│ Position   8°39.726′ N  77°21.246′ W   ±3 m  (GPS)   │
│ Depth at bow roller        4.2 m  ▸ 1 min            │
│ Rode available            60 m   [edit]              │
│                                                      │
│ WATCH RADIUS      [  40 ] m      ← typed, primary    │
│ scope 9.5 : 1  ·  swing allowance +8 m  ·  depth 4.2 │
│                    (derived, secondary, grey)        │
│                                                      │
│ [  HOLD TO ARM WATCH  ]        [ Cancel ]            │
└──────────────────────────────────────────────────────┘
```

- Position and depth are **captured automatically** at the moment of the tap, with their age shown.
- Radius is **typed in metres first** (numeric keypad, `inputmode=decimal`), defaulting to a computed suggestion: `sqrt(rode² − depth²) + GPS error + 10 %`. Scope is the derived number underneath, never the input.
- **Hold-to-arm (800 ms)** replaces a confirm dialog: it is one continuous gesture, it cannot be triggered by a pocket tap, and it leaves a visible progress ring.
- If depth is missing or the boat fix is stale, the sheet says so and the arm button is disabled — with the reason on the button, not in a status line.

### 3.3 The armed chart mode

**Persistent watch bar** (top of the chart, 56 px, never hidden by any panel or by Underway mode):

```
⚓ WATCH 22.4 m │ 12.6 m TO BOUNDARY │ BRG 041° │ 0.0 kn │ 4.2 m │ ▲ 6.2 kn │ 03:41 ago
```

Left-to-right, the numbers a skipper needs at 3 a.m., in this order:

1. **Distance from anchor** — 48 px, tabular, colour-coded by state (never by decoration).
2. **Metres to boundary** (radius − distance), not a percentage. "12.6 m to go" is actionable; "64 %" is not.
3. **Bearing to anchor** (true, 3 digits) — the number you need to point a torch, a tender, or a second anchor.
4. **Drift rate** over the last 10 min (`0.0 kn`, `0.3 kn`, `▲1.2 kn`) — the trend, not just the position.
5. **Depth at the anchor** (bow-referenced) with a 1-hour sparkline and the tide-adjusted minimum for the rest of the night.
6. **Wind** (true, gust) with the swing sector drawn on the chart.
7. **Watch age / last fix age** — `03:41 ago`, and it turns amber at 15 s, red at 45 s.

Chart, in anchor mode:
- **Solid ring = live radius**, labelled on the ring (`40 m`), with a **hatched band** for the GPS/uncertainty allowance so the ring is not a false promise of precision.
- **Swept arc** — the actual arc travelled since drop, drawn as a filled sector that accumulates. This is the "swing-circle history trace" the good apps have; it answers "where does she actually lie" better than a track line.
- **Drift vector** — a short arrow from the current position showing the last 10 minutes of travel, so a slow drag is visible before it is an alarm.
- **Anchor glyph at the anchor**, boat glyph at the boat, both always on top of any chrome; no overlay button may cover either (fix the `PAIR UNAVAILABLE` / `SATELLITE` overlap).

### 3.4 Alarm escalation ladder

| Level | Meaning | Chrome | Sound |
|---|---|---|---|
| **L0 Armed** | inside, healthy | green dot in the watch bar, ring solid teal | none |
| **L1 Watch** | ≥ 80 % of radius, or drift > 0.3 kn | **amber** watch bar, amber ring, one chime | single chime, once |
| **L2 Dragging** | outside radius (server `alarm`/`emergency`) | **red full-bleed band + screen edge pulse**, chart desaturates, watch bar becomes `DRAGGING — 6.5 m OUTSIDE`, big `ACKNOWLEDGE` | siren, 1 s on / 1 s off, rising pitch each 30 s |
| **L3 Blind** | no fix > 45 s, or no anchor data > 45 s, or socket down | **striped magenta band** `WATCH BLIND 2:14 — NO POSITION`, distance replaced by `—` (never a stale number) | distinct double-beep pattern, escalating to siren at 2 min |
| **Acknowledged** | human has seen it | band stays, gains `ACK 03:42 by iPad` | silenced until state changes or 10 min |

Rules:
- L2 and L3 are **the same loudness**. Blind is not a lesser alarm.
- **Acknowledge ≠ snooze.** Acknowledge stops sound, records who/when, and keeps the band. Snooze is removed or becomes "silence 5 min (still recording)" with a visible countdown.
- Sound must not depend on a prior touch: request the audio context on first interaction **and** re-request on `visibilitychange`, and additionally fire a `Notification` + `navigator.vibrate` path where available. State plainly in Setup that a browser alarm is best-effort and that the Hoeken server alarm is the authority.
- Every level has a one-line plain-English sentence from the server (`Anchor dragging: 41.5 m from anchor, watch radius 35 m`) — keep that, it already works.

### 3.5 The radius problem — what to build

The blocker is real: Hoeken's `setZone` has no compare-and-set contract, so a blind read-modify-write can clobber a concurrent change from another device. Three options, in order of preference:

1. **Ship the honest version now.** Delete `APPLY RADIUS` and the disabled `Apply` from the UI. Replace with a read-only radius line plus a **`Change in Hoeken ↗`** action that (a) deep-links to the plugin's zone editor and (b) puts the desired centre/radius on the clipboard in the exact field order the plugin uses. One tap, honest, no dead control.
2. **Preview-only, clearly labelled.** Keep the drag-to-edit preview as a *planning* tool with the label `PLAN ONLY — DOES NOT CHANGE THE WATCH`, and the values copyable. This is what the checkout half-built; it needs the word "plan", not "apply".
3. **Do it properly when the plugin allows.** Detect a revision/etag or an `If-Match`-style token on `watchZone`; if present, do the read-modify-write with optimistic concurrency and a confirmation read. If absent, refuse silently and fall back to (1). This is the only version that earns an `APPLY` button.

---

## 4. Functional gaps

Ordered by safety impact.

1. **Radius is immutable once anchored** (dead `APPLY RADIUS`, disabled `Apply`, no Hoeken link). The most-used adjustment on an anchor watch cannot be made.
2. **No data-loss alarm.** GPS loss, socket loss and plugin loss are banners only, and the siren *stops* when data goes stale at 45 s. A blind watch is quieter than a dragging one.
3. **No drag trend.** No drift rate, no distance history, no time-to-boundary, no drift vector. The only number is an instantaneous distance.
4. **No depth-at-anchor trend and no scope guidance in the UI.** `fitScope` computes exactly this and is unreachable; the depth card shows below-keel at the boat, not at the anchor, and never against the tide for the coming night.
5. **`warn` and `alarm` are visually identical**; no escalation, no acknowledge, no persistence of an acknowledged state.
6. **Alarm can be silent without saying so** (WebAudio locked until a touch; no Notification API, no vibration).
7. **Snooze is invisible and device-local**, and is lost on reload — the siren can return at 3 a.m. with no record that someone silenced it.
8. **No bearing to anchor** anywhere in the UI.
9. **No swing-circle history** on the chart — only the raw track polyline. The swept-arc pattern that every good anchor app uses is absent.
10. **Swing-circle fit is unreachable** (no `anchorFitBtn` in the deployed markup) — the app's best drift analysis ships dark while the README advertises it.
11. **Drop captures position only**: no depth, no rode, no scope check, no confirmation, and the radius silently inherits a device-persisted slider value from a previous session.
12. **Distance has no age**, and keeps the last server value during position loss.
13. **No acknowledgement path to the server**, although the plugin's notification exposes `status.canAcknowledge` / `canSilence`; only a local mute exists.
14. **No watch summary** — drop time, max distance reached, max wind, total swing — the thing you want at coffee time.
15. **No wind-rise or forecast trigger** ("25 kn forecast at 04:00, radius 40 m, swing allowance 8 m") even though wind history and tide are already fetched.
16. **Overlay chrome can cover the boat glyph** (observed: `PAIR UNAVAILABLE` sat on top of the boat in the armed state).

---

## 5. Top 10 findings

1. **The radius control is a live dead end.** `APPLY RADIUS` is enabled, pressable, and always refuses with "…no confirmed atomic anchor-update guard" in an 11 px grey status line (`anchor.js:190`; `02-apply-refused.png`). Once anchored, the radius cannot be changed from the dashboard at all.
2. **The better version of that interaction is also a dead end**: the drag-to-edit `Anchor watch preview` (lat/lon/radius fields, handles, orange draft) has a permanently disabled `Apply` (`02-preview-deadend.png`).
3. **`warn` and `alarm` look identical** — same solid red banner, same red distance, same buttons. Severity is only in the wording.
4. **The alarm can be silent**: WebAudio is only unlocked by a prior `pointerdown`, and there is no Notification/vibration fallback — a tablet that has been sitting on the dashboard can alarm with no sound.
5. **Blind ≠ loud.** GPS loss raises a banner but no sound, and the siren *stops* when anchor data goes stale at 45 s; the distance keeps showing the last server value (`28.9 m`) with no age stamp.
6. **Arming is 2 taps and asks nothing**: no depth, no rode, no scope, no confirmation — and the drop radius is whatever the slider was last left at on that device (observed: `NEXT DROP RADIUS · 50 M` carried over a reload into a live drop).
7. **The best analysis ships dark**: the robust swing-circle fit, drift detection and tide-adjusted scope exist in `anchoring.js` but there is no `anchorFitBtn` in the deployed markup, so `anchorFitSection` is permanently hidden.
8. **No drag trend, no bearing, no swept arc**: the only number is instantaneous distance; there is no rate, no time-to-boundary, no direction to the anchor, and the chart shows a track line rather than the arc actually swept.
9. **Snooze is invisible and fragile**: in-memory only (lost on reload), no countdown, no cross-device trace, while the plugin already exposes `canAcknowledge`/`canSilence` that the dashboard ignores.
10. **The structural bones are good and worth keeping**: server-authoritative state, explicit `UNKNOWN`/`stale`/`unverified` distinction, confirmation by newer telemetry rather than HTTP 200, no auto-retry, no local re-arm, and snooze that silences sound without hiding the alarm. The redesign should build on these, not replace them.
