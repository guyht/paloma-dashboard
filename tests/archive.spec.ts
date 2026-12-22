import { expect } from '@playwright/test';
import { test } from './cache-browser';
import { captureChart, showChartControls } from './capture';
test.use({ serviceWorkers: 'block' });

for (const [field, expectedBearing] of [
  ['wind', 'Wind from 270° true'],
  ['current', 'Current toward 90° true'],
] as const) {
  test(`replay a visited ${field} forecast issued before the cursor when the feed is offline`, async ({
    page,
  }, info) => {
    const start = Date.now();
    const ago = (hours: number) =>
      new Date(start - hours * 3600000).toISOString();
    const valid = ago(1.75);
    // Visit each run while its single frame is valid, then replay it later.
    await page.clock.setFixedTime(new Date(valid));
    let newer = false;
    let offline = false;
    let requests = 0;
    let historyUnavailable = false;
    let recordedPosition: number[] | null = [-79.92, 9.36];
    await page.route('**/signalk/v2/api/history/values?**', (route) => {
      if (historyUnavailable) return route.fulfill({ status: 503 });
      const query = new URL(route.request().url()).searchParams;
      const time = new Date(
        Date.parse(query.get('from')!) + 7200000,
      ).toISOString();
      return route.fulfill({
        json: {
          context: query.get('context'),
          values: [{ path: 'navigation.position' }],
          data: recordedPosition ? [[time, recordedPosition]] : [],
        },
      });
    });
    await page.route('**/weather/**', (route) => {
      requests++;
      if (offline) return route.fulfill({ status: 503 });
      if (route.request().url().endsWith('manifest.json')) {
        return route.fulfill({
          json: {
            v: 1,
            source: newer ? 'Later model' : 'Earlier model',
            maxAgeMinutes: 1440,
            layers: {
              [field]: {
                width: 2,
                height: 2,
                bounds: [-81, 8, -79, 11],
                run: ago(newer ? 1.9 : 5),
                frames: [{ valid, url: field + '.json' }],
              },
            },
          },
        });
      }
      return route.fulfill({
        json: {
          values: Array(4).fill(newer ? 29 : 16),
          north: Array(4).fill(0),
        },
      });
    });
    const menu = async (name: string) => {
      await showChartControls(page);
      if (['Weather','Chart'].includes(name)) return page.getByRole('button', { name: 'Open '+name, exact: true }).click();
    await page.getByRole('button', { name: 'More', exact:true }).click();
      await page.getByRole('button', { name, exact: true }).click();
    };
    await page.goto('/');
    await menu('Weather');
    await expect(page.getByLabel('Weather field legend')).toContainText(field);
    newer = true;
    await page.reload();
    await menu('Weather');
    await expect(page.getByLabel('Weather field legend')).toContainText(field);
    offline = true;
    await page.clock.setFixedTime(new Date(start));
    const before = requests;
    await menu('History');
    await page.getByLabel('Viewing time').fill('-2');
    await page.getByLabel('Show archived forecast').check();
    await expect(
      page
        .locator('strong')
        .filter({ hasText: 'Archived forecast · Earlier model' }),
    ).toBeVisible();
    await expect(page.getByLabel('Weather field legend')).toContainText(field);
    await expect(
      page.getByText('Forecast at recorded position · 16.0 kn'),
    ).toBeVisible();
    const legend = page.getByLabel('Weather field legend');
    await expect(legend).toContainText('Archived forecast · Earlier model');
    await expect(legend).toContainText('Issued ·');
    await expect(legend).toContainText('UTC');
    const direction = page.getByText(expectedBearing, { exact: true });
    await expect(direction).toBeVisible();
    await direction.scrollIntoViewIfNeeded();
    await captureChart(page, 'archive-' + field + '-' + info.project.name);
    await page.getByLabel('Viewing time').fill('-9');
    await expect(
      page.getByText('No archived forecast for this hour'),
    ).toBeVisible();
    await expect(page.getByLabel('Weather field legend')).toHaveCount(0);
    recordedPosition = [-78, 9.36];
    await page.getByLabel('Viewing time').fill('-2');
    await expect(
      page.getByText('No forecast value at the recorded position.'),
    ).toBeVisible();
    await expect(
      page.getByText('Forecast at recorded position · 16.0 kn'),
    ).toHaveCount(0);
    await expect(legend).toContainText('Archived forecast · Earlier model');
    await captureChart(
      page,
      'archive-coverage-' + field + '-' + info.project.name,
    );
    await expect(direction).toHaveCount(0);
    recordedPosition = null;
    await page.getByLabel('Viewing time').fill('-9');
    await expect(
      page.getByText('No archived forecast for this hour'),
    ).toBeVisible();
    await page.getByLabel('Viewing time').fill('-2');
    await expect(page.getByText('No recorded fix for this time')).toBeVisible();
    await expect(
      page.getByText('On this device · 10 s samples · 7 days'),
    ).toHaveCount(0);
    await expect(
      page.getByText('No forecast value at the recorded position.'),
    ).toHaveCount(0);
    await expect(
      page.getByText('Forecast at recorded position · 16.0 kn'),
    ).toHaveCount(0);
    await expect(legend).toContainText('Archived forecast · Earlier model');
    await page
      .getByText('No recorded fix for this time')
      .scrollIntoViewIfNeeded();
    await captureChart(
      page,
      'archive-no-fix-' + field + '-' + info.project.name,
    );
    historyUnavailable = true;
    await page.getByLabel('Viewing time').fill('-9');
    await expect(
      page.getByRole('button', { name: 'Retry history' }),
    ).toBeVisible();
    await page.getByLabel('Viewing time').fill('-2');
    await expect(
      page.getByText(
        'Signal K history unavailable. No local fix for this time.',
      ),
    ).toBeVisible();
    await expect(legend).toContainText('Archived forecast · Earlier model');
    await page
      .getByRole('button', { name: 'Retry history' })
      .scrollIntoViewIfNeeded();
    await captureChart(
      page,
      'archive-retry-' + field + '-' + info.project.name,
    );
    historyUnavailable = false;
    recordedPosition = [-79.92, 9.36];
    await page.getByRole('button', { name: 'Retry history' }).click();
    await expect(
      page.getByText('Forecast at recorded position · 16.0 kn'),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Retry history' }),
    ).toHaveCount(0);
    await expect(direction).toBeVisible();
    expect(requests).toBe(before);
  });
}

test('replay only a recent archived radar observation at the historical cursor', async ({ page }, info) => {
  const now = Date.now();
  const cursor = now - 2 * 3600000;
  let valid = cursor - 20 * 60000;
  let reflectivity = 12;
  let maxAgeMinutes = 120;
  let offline = false;
  await page.route('**/weather/**', route => {
    if (offline) return route.fulfill({ status: 503 });
    if (route.request().url().endsWith('manifest.json')) {
      return route.fulfill({ json: {
        v: 1, source: 'Coastal station', layers: {
          radar: {
            width: 2, height: 2, bounds: [-81, 8, -79, 11], maxAgeMinutes,
            frames: [{ valid: new Date(valid).toISOString(), url: 'radar.json' }],
          },
        },
      } });
    }
    return route.fulfill({ json: { values: Array(4).fill(reflectivity) } });
  });
  await page.route('**/signalk/v2/api/history/values?**', route => {
    const query = new URL(route.request().url()).searchParams;
    const time = Date.parse(query.get('from')!) + 7200000;
    return route.fulfill({ json: {
      context: query.get('context'), values: [{ path: 'navigation.position' }],
      data: [[new Date(time).toISOString(), [-79.92, 9.36]]],
    } });
  });
  const legend = page.getByLabel('Weather field legend');
  async function visitScan() {
    await page.clock.setFixedTime(new Date(valid));
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
    await expect(legend).toContainText('Observed radar');
  }
  await visitScan();
  valid = cursor - 5 * 60000;
  reflectivity = 28;
  maxAgeMinutes = 30;
  await visitScan();
  offline = true;
  await page.clock.setFixedTime(new Date(now));
  await page.getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('button',{name:'History',exact:true}).click();
  const timeline = page.getByLabel('Viewing time');
  await timeline.fill('-2');
  await page.getByLabel('Show archived radar').check();
  await expect(legend).toContainText('Archived radar · Coastal station');
  await expect(legend).not.toContainText('Issued');
  const sample = page.getByText('Radar at recorded position · 28.0 dBZ', { exact: true });
  await expect(sample).toBeVisible();
  await sample.scrollIntoViewIfNeeded();
  await captureChart(page, 'archived-radar-' + info.project.name);
  for (const hour of ['-3', '-1']) {
    await timeline.fill(hour);
    await expect(page.getByText('No archived radar scan for this time')).toBeVisible();
    await expect(legend).toHaveCount(0);
  }
});
