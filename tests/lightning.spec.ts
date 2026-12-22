import { test, expect, type Page } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';
import { openForecastDetails } from './weather-panel';

async function openWeather(page: Page, clockPaused = false) {
  await page.goto('/');
  await showChartControls(page, { clockPaused });
  await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
  await page.getByLabel('Observed lightning').waitFor({state:'attached'});
  if (await page.locator('.stamp').count()) await openForecastDetails(page);
}

async function closeDetails(page: Page) {
  const toggle = page.getByRole('button', { name: 'Forecast details', exact: true });
  if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
}

test('reported strikes draw at Now and clear when forecasting', async ({
  page,
}, info) => {
  await openWeather(page);
  const chart = page.locator('.chart');
  await waitForChart(page);
  // The rendered-feature probe updates on the map's idle event.
  await page.getByLabel('Animated wind trails').uncheck();
  const toggle = page.getByLabel('Observed lightning');
  await toggle.check();
  await expect(page.getByText('2 reported strikes')).toBeVisible();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  await captureChart(page, 'lightning-' + info.project.name);
  await page.getByRole('button', { name: 'Replay strikes' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
  await page.getByRole('button', { name: 'Stop replay' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  await closeDetails(page);
  await page.getByLabel('Viewing time').fill('6');
  await openForecastDetails(page);
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
  await expect(
    page.getByText('No lightning observations for a future time'),
  ).toBeVisible();
  await closeDetails(page);
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  await openForecastDetails(page);
  await toggle.uncheck();
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
});

test('lightning-only feeds distinguish stale, malformed and empty frames', async ({
  page,
}) => {
  let stale = true;
  let malformed = false;
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        source: 'Bench observations',
        layers: {
          lightning: {
            bounds: [-81, 8, -79, 11],
            frames: [
              {
                valid: new Date(
                  Date.now() - (stale ? 3600000 : 1000),
                ).toISOString(),
                url: 'strikes.json',
              },
            ],
          },
        },
      },
    }),
  );
  await page.route('**/weather/strikes.json', (route) =>
    route.fulfill({
      json: { points: malformed ? [[100, 65, new Date().toISOString()]] : [] },
    }),
  );
  await openWeather(page);
  await page.getByLabel('Observed lightning').check();
  await expect(page.getByText('No recent strike observations')).toBeVisible();
  stale = false;
  async function reopen() {
    await page.getByRole('button', { name: 'Open Chart', exact: true }).click();
    await showChartControls(page);
    await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
    await openForecastDetails(page);
  }
  await reopen();
  await expect(
    page.getByText('No strikes reported in this frame'),
  ).toBeVisible();
  malformed = true;
  await reopen();
  await expect(page.getByText('Strike observations unavailable')).toBeVisible();
});

test.describe('intercepted strike frame', () => {
test.use({ serviceWorkers: 'block' });
test('a displayed strike frame expires while the chart stays open', async ({
  page,
}) => {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  const valid = new Date(time.getTime() - 14 * 60000).toISOString();
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        source: 'Bench observations',
        layers: {
          lightning: {
            bounds: [-81, 8, -79, 11],
            frames: [{ valid, url: 'strikes.json' }],
          },
        },
      },
    }),
  );
  await page.route('**/weather/strikes.json', (route) =>
    route.fulfill({ json: { points: [[-79.91, 9.35, valid]] } }),
  );
  await openWeather(page, true);
  await page.getByLabel('Observed lightning').check();
  await expect(page.getByText('1 reported strike')).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(page.getByText('No recent strike observations')).toBeVisible();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-strikes',
    '0',
  );
});

});
test.describe('observation times', () => {
  test.use({ timezoneId: 'America/Panama' });

  test('show satellite and lightning times in UTC across midnight', async ({ page }, info) => {
    await page.clock.setFixedTime(new Date('2026-12-10T00:06:00Z'));
    const valid = '2026-12-10T00:05:00Z';
    await page.route('**/weather/manifest.json', async route => {
      const manifest = await (await route.fetch()).json();
      for (const key of ['lightning', 'satellite']) {
        const layer = manifest.layers[key];
        layer.frames = [{ ...layer.frames.at(-1), valid }];
      }
      manifest.layers.lightning.frames[0].url = 'utc-strikes.json';
      await route.fulfill({ json: manifest });
    });
    await page.route('**/weather/utc-strikes.json', route => route.fulfill({
      json: { points: [[-79.99, 9.38, valid]] },
    }));
    await openWeather(page);
    await page.getByLabel('Observed lightning').check();
    await expect(page.getByText('15 min ending 10 Dec, 00:05 UTC')).toBeVisible();
    await page.getByLabel('Satellite imagery').check();
    const time = page.getByText('Satellite observed · 10 Dec, 00:05 UTC');
    await expect(time).toBeVisible();
    await time.scrollIntoViewIfNeeded();
    await captureChart(page, 'observation-time-' + info.project.name);
    await page.getByRole('button', { name: 'Replay strikes' }).click();
    await expect(page.getByText('Strike replay · 9 Dec, 23:50 UTC')).toBeVisible();
  });
});

test('select the lightning report for the historical cursor and clear coverage gaps', async ({ page }, info) => {
  const now = Date.parse('2026-12-10T14:00:00Z');
  await page.clock.setFixedTime(new Date(now));
  const time = (minutes: number) => new Date(now + minutes * 60000).toISOString();
  await page.route('**/weather/manifest.json', async route => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.lightning = {
      bounds: [-81, 8, -79, 11],
      frames: [-65, -1].map(minutes => ({ valid: time(minutes), url: 'report-' + -minutes + '.json' })),
    };
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/report-*.json', route => {
    const historical = route.request().url().endsWith('report-65.json');
    const points = historical
      ? [[-79.92, 9.36, time(-70)]]
      : [[-79.93, 9.37, time(-4)], [-79.94, 9.38, time(-2)]];
    return route.fulfill({ json: { points } });
  });
  await openWeather(page);
  await page.getByLabel('Observed lightning').check();
  const chart = page.locator('.chart');
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  const cursor = page.getByLabel('Viewing time');
  await closeDetails(page);
  await cursor.fill('-1');
  await openForecastDetails(page);
  await expect(chart).toHaveAttribute('data-visible-strikes', '1');
  const report = page.getByText('15 min ending 10 Dec, 12:55 UTC');
  await expect(report).toBeVisible();
  await report.scrollIntoViewIfNeeded();
  await captureChart(page, 'historical-lightning-' + info.project.name);
  await closeDetails(page);
  await cursor.fill('-2');
  await openForecastDetails(page);
  await expect(page.getByText('No strike report for this time')).toBeVisible();
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
  await closeDetails(page);
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
});

test('History opened directly from Chart can load a local strike frame', async ({page}) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  const valid = new Date(now - 3600000).toISOString();
  await page.route('**/weather/manifest.json', r => r.fulfill({json:{
    v:1, source:'History test', layers:{lightning:{bounds:[-81,8,-79,11], frames:[{valid,url:'history-strikes.json'}]}},
  }}));
  await page.route('**/weather/history-strikes.json', r => r.fulfill({json:{points:[[-79.92,9.36,valid]]}}));
  await page.goto('/');
  await page.getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('button',{name:'History',exact:true}).click();
  await page.getByLabel('Viewing time').fill('-1');
  await page.getByLabel('Observed lightning').check();
  await expect(page.getByText('1 reported strike')).toBeVisible();
});
