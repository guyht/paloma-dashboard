import { test as base, webkit } from '@playwright/test';

// Playwright's ephemeral WebKit store drops even a plain Cache.put on reload.
// Use a fresh, disposable persistent profile to exercise real disk reuse.
export const test = base.extend({
  page: async ({ page, browserName, baseURL, viewport, isMobile, hasTouch }, use) => {
    if (browserName !== 'webkit') return use(page);
    const context = await webkit.launchPersistentContext('', {
      baseURL, viewport, isMobile, hasTouch, serviceWorkers: 'block',
    });
    try { await use(await context.newPage()); }
    finally { await context.close(); }
  },
});
