import { test, expect } from '@playwright/test';
import { windBins } from '../src/wind-history';
import { captureChart, showChartControls } from './capture';

test('circular average crosses north without filling missing wind', () => {
  const bins = windBins(
    [359, 1].map((degrees, i) => ({
      time: 10000 + i * 10000,
      readings: {
        'environment.wind.speedTrue': (i + 1) * 2,
        'environment.wind.directionTrue': (degrees * Math.PI) / 180,
      },
    })),
    7200000,
    false,
  );
  expect(bins[0].angle).toBeCloseTo(0);
  expect(bins[0].speed).toBe(3);
  expect(bins[1].speed).toBeUndefined();
});

test('inspect ten-minute wind strength and direction', async ({
  page,
}, info) => {
  await page.route('**/signalk/v2/api/history/values?**', (r) => {
    const params = new URL(r.request().url()).searchParams;
    if (!params.get('paths')?.includes('wind.speedTrue')) return r.continue();
    const start = Date.parse(params.get('from')!);
    return r.fulfill({
      json: {
        context: params.get('context'),
        values: params
          .get('paths')!
          .split(',')
          .map((v) => ({ path: v.split(':')[0] })),
        data: Array.from({ length: 12 }, (_, i) => [
          new Date(start + 300000 + i * 600000).toISOString(),
          6 + 3 * Math.sin(i / 2),
          i / 3,
          9 + 2 * Math.sin(i / 2),
          -Math.PI / 4,
        ]),
      },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  const sensors = page.getByRole('button', { name: 'Sensors', exact: true });
  if (await sensors.isVisible()) await sensors.tap();
  const strip = page.locator('.wind-history');
  const bars = strip.locator('.columns button');
  await expect(bars).toHaveCount(12);
  await expect(strip.locator('output')).toContainText('°T');
  await strip.scrollIntoViewIfNeeded();
  await captureChart(page, 'wind-' + info.project.name);
  await strip.getByText('2 h', { exact: true }).click();
  await expect(bars).toHaveCount(6);
  await strip.getByText('True · 10 min').click();
  await bars.first().click();
  await expect(strip.locator('output')).toContainText('45° P');
});
