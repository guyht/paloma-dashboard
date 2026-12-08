import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against the real dev Signal K server plus the voyage simulator — not a
 * mock, because the bugs that cost the most were about how the real server
 * behaves (objects under `navigation.position`, deltas that never arrive).
 *
 * Start it first: `npm run dev:signalk`, then `npm run test:e2e`.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
    // Antialiasing on a WebGL page is not bit-identical between runs; a small
    // ratio absorbs that without hiding layout drift.
    toHaveScreenshot: { maxDiffPixelRatio: 0.03 }
  },
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3000/paloma-dashboard/next/',
    viewport: { width: 1024, height: 768 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  projects: [{
    name: 'helm',
    use: {
      ...devices['Desktop Chrome'],
      // The helm's Chromium has a real GPU; headless CI needs software GL so the
      // chart path is exercised rather than skipped.
      launchOptions: { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }
    }
  }]
});
