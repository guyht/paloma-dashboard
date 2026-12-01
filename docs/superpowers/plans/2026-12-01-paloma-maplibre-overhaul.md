# Paloma MapLibre chart overhaul implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Bring a MapLibre-only chart, editable chart tools, accessible panels, optional anchor editing preview, a continuous raster-draped land/seabed scene and a weather timeline to a tested local candidate.
**Architecture:** Isolated clones of standalone Paloma Dashboard baseline 4dc3736. MapLibre is the sole chart renderer; loss of WebGL degrades explicitly without hiding independent instruments or alarms. Preserve boatside compatibility; development integrates here, not in either original checkout.
**Tech Stack:** Existing MapLibre GL JS, Svelte, TypeScript, JS, Vite and Playwright; no new cloud account or unapproved dependencies.
**Spec:** Current user instructions: continuous 3D land/seabed with existing raster charts draped over both; MapLibre only for charts. Companion design includes navigation/operational safety gates.

## Global constraints
- Do not modify or SSH to the Pi, deploy, publish, push, write live resources or change original checkouts. No external calls with credentials.
- 3D is optional/planning only; no relief claim without verified elevation coverage. No vessel draped to seabed.
- Read-only preview of anchor changes unless authoritative atomic validation is proven and separately approved. Never edit active route or destination from context tools.
- No mock data presented as real. Mark forecast run/time, observation time, source, stale/no-data and units.
- Existing raster cache, trusted HTTPS/PWA, chart selection and profiles are release gates; no SVG chart fallback. Existing SVG instrument graphics/interaction only are outside renderer constraint, but avoid independent SVG chart portrayals in the end state.

## Parallel lanes
- [ ] Renderer: remove operational SVG raster fallback; preserve MapLibre in compact/compare and render one clear unavailable surface when WebGL is missing/lost; add tests and gate old overlay interactions if renderer unavailable. Review style loads, source compatibility/coverage and independent instruments/alarms. Later move remaining geo overlays to MapLibre sources/layers if appropriate; don't disguise an SVG renderer as a fallback.
- [ ] Relief: extend MapLibre explorer for normal chart raster inputs (normalized style builder; XYZ/TMS, URL version, bounds, attribution). Configurable same-origin signed DEM. Prove land above / seabed below using synthetic test tiles and real data if locally verifiable. Keep primary 2D chart unaffected. Write EOX scoped-removal/rollback plan, no Pi.
- [ ] Tools: two draggable ruler endpoints and labeled clear/done; no third-click reset. Add safe discoverable context actions for water/waypoint/route draft with frozen coordinates and no direct mutation bypass.
- [ ] UI: common Tools/Layers/Routes treatment across compact/full responsive layouts, repair Instruments drawer and focus/visibility. Two design iterations, local desktop/phone screenshots; guard chart alarms/fixes.
- [ ] Anchor: explicit local draft/drag center and radius, keyboard/numeric alternative, preserve circle/sector/polygon semantics, clear on stale/alarm and never issue live commands from new preview. Keep release write gate.
- [ ] Weather: portable verified manifest, per-frame scalars/vector flow, practical MapLibre overlays and timeline with distinct forecast/observations. Use fixtures first, official data via licensed regional pack if feasible; no simulated feed labeled live.
- [ ] Integration: merge independent commits only after inspection, run unit/type/build/browser and test multiple viewport states, solicit independent review and return defects to lanes. Reproduce offline-region form test; deterministic wait and UX guard for async open. No publish or deploy.

## Review focus
- WebGL lost/off; full alarm remains readable, no fake chart, cache unaffected.
- Gesture canceled, overlap, paired camera and actual map position; no accidental mutations.
- Stale authority/history, wrong source and delayed confirmation; changes cannot overwrite live anchor.
- Negative elevation and datum caveat, missing tiles, sea-level markers, return to flat.
- Real timestamps, coverage holes (not zero), current direction and iPhone/Pi performance.

