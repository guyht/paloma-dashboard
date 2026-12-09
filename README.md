# Paloma Helm

A fresh Svelte 5 and TypeScript client for Signal K. The first slice shows the live vessel position and eight instrument channels. The bundled Natural Earth coastline is a general position reference. Marine charts are scheduled in iteration 2.

## Run and verify

Use Node 24. From this directory run the following.

```sh
npm ci
npm ci --prefix test-server
npx playwright install chromium # when system Chromium is unavailable
npm run verify
```

Playwright starts the upstream Signal K server with the voyage simulator on port 3001 and a production-build preview on 5174. To navigate manually, run `npm --prefix test-server start` and `npm run dev` in separate terminals (development port 5173). The Vite proxy serves same-origin HTTP and WebSocket traffic. Each fresh server uses a temporary voyage configuration.

## Review an iteration

Record tasks and matching original design files in PROJECT.md. Verify the production build and strict types. Exercise the real simulator in Playwright on desktop, both iPad orientations and a phone. Keep traces for failures. Inspect the screenshots at their native resolutions, compare geometry, units, status and controls with the reference, and record intentional differences and remaining issues. Share the PNGs and test results in the iteration report. Physical Safari and helm hardware checks are tracked separately.

The application lives in src, the simulator scenario in test-server/scenario, and the browser checks in tests. Originals and verification hashes live in references. Each iteration owns a directory under evidence.
