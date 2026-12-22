# Paloma Mobile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make Paloma a responsive helm with a persistent chart, continuous wind and fast local data.

**Architecture:** Keep the Svelte application and the map mounted. Separate weather rendering from acquisition and unify navigation across all pages.

**Tech Stack:** Svelte 5, TypeScript, MapLibre, Cache Storage, Playwright.

**Spec:** docs/superpowers/specs/2026-12-21-paloma-mobile-design.md

## Global Constraints

- On phones in either orientation the combined visible menu area must stay within 20% of the visual viewport area. A deliberate chart or weather long press or right click is the only menu exception.
- Keep safety status, the fixed navigation and instruments in layout, clear of menus. Minimum 44 CSS pixel touch controls.
- Work against the simulator only. No deployment, new boat commands, chart reauthoring or change to alarm thresholds.
- Never bulk-download third-party imagery or represent an expired tile as current.

## Review Focus

1. Rotation in a menu keeps every choice accessible.
2. Interrupted network recovers without opening Weather.
3. A reversed scrub keeps particles moving across north.
4. Blocked storage still allows chart display.
5. Returning from details retains a panned chart.

### Task 1: Weather rendering and timeline

Own src/WeatherPanel.svelte (script logic only, coordinate changes), src/weather-flow.ts, src/TimeAxis.svelte, src/timelineScrub.ts, src/weather.ts (rendering and types only), new wind interpolation helper and tests including tests/scrub-motion.spec.ts. Supply a replacement for the isolated flow effect in src/SeaMap.svelte as a separate snippet in your report folder, for controller integration. Keep App.svelte's existing TimeAxis onchange(hours:number) contract. Tell controller any integration needs early.
- [x] Add tests first for halfway vector components including crossing north, opposing wind, missing samples, gaps, reverse scrubs and persistent canvas identity. Replace obsolete assertion expecting disappearance.
- [x] Run focused tests against the new behaviour.
- [x] Implement continuous fractional playhead for wind drags and smooth playback using compatible same-run bracketing grids. Interpolate east and north, synchronize map colour, probe, time, speed and direction, handle loading, preserve labels for actual source frames, mask invalid cells and honour reduced motion. Preserve keyboard, wheel, nonwind, observation and history semantics. Avoid per-tick reprojection and restarting particles. Read approved spec including Behaviour at boundaries.
- [x] Run node --test tests/*motion*.node.mjs tests/*scrub*.node.mjs with new unit tests and npm run check. Report integration test needs to controller.
- [x] Commit scoped files locally, excluding SeaMap.svelte, with only your own edits.

### Task 2: Local-first background work

Controller owns src/chart-cache.ts, src/forecast-warm.ts, src/forecast-cache.ts, supporting observation loaders and tests. Keep existing installChartCache and warmForecast entry points and extend with optional viewport/course accessors.
- [x] Add tests for background startup, revalidation and cache bounds. Check the new behaviour on the simulator.
- [x] Populate the latest onboard forecast for every field including companions on mount. Recheck periodically and on reconnect. Warm local observations separately with their own freshness. No unsolicited public requests.
- [x] Raise tile capacity, bias neighbours toward travel and pan, include zoom out and in, limit speculative work and preserve demand priority, quota recovery, freshness and blocked storage behaviour.
- [x] Verify with node --test tests/*.node.mjs and targeted browser tests. Commit local data changes.

### Task 3: Helm integration

Controller owns src/App.svelte, src/SeaMap.svelte, src/HelmPages.svelte, src/helm-pages.ts, src/WorkspaceMenu.svelte, src/ChartDock.svelte, src/PanelHeading.svelte, src/WeatherPanel.svelte markup, related panels, src/helm.css and responsive styles. Add tests/mobile-helm.spec.ts.
- [x] Exercise open, rotate and return. Assert menu width * height <= 0.2 * viewport area and compare map center and zoom.
- [x] Replace the competing docks and page pickers with one five-item navigation, compact menu strips and leg and instrument rows. Integrate weather renderer. Preserve camera and selection across details and support deliberate map placement.
- [x] Apply the visual system and actions to each activity per spec. Audit night mode, legibility, alert visibility, safe areas and action reachability in rendered layouts.
- [x] Run npm run check, npm run build, unit tests and focused browser checks on simulator. Inspect phone, tablet and desktop results, address regressions and commit locally.


## Local verification

Ran the Svelte check, production build and 83 unit tests. The simulator walkthrough covered all destinations with an active AIS alarm. Browser checks also covered rotation with menus open, day and night accessibility, chart restoration, explicit centering, wind playback, startup downloads and local chart reuse. The complete legacy browser suite and physical devices were not tested.

The test feed populated all 238 forecast frames on Chart. Two 3.5 second synthetic drags in a 390 × 844 headless Chromium viewport with SwiftShader averaged 26.8 and 27.4 frames per second after warming. The wind canvas stayed visible and retained its identity throughout. This falls short of the 30 fps target in software rendering. Check on hardware before treating it as a device performance figure.
