import { expect, test } from '@playwright/test';
import { aisPositionState } from '../src/ais-lifetime';
import { captureChart, showChartControls } from './capture';

test('classify the position at each AIS expiry boundary', () => {
  const fix = 1000;
  expect(aisPositionState(fix, fix + 179_999)).toBe('fresh');
  expect(aisPositionState(fix, fix + 180_000)).toBe('stale');
  expect(aisPositionState(fix, fix + 359_999)).toBe('stale');
  expect(aisPositionState(fix, fix + 360_000)).toBe('lost');
  expect(aisPositionState(fix, fix + 719_999)).toBe('lost');
  expect(aisPositionState(fix, fix + 720_000)).toBe('expired');
});

test('move aged reports into the lost list and recover when a new fix arrives', async ({
  page,
}, info) => {
  let publish: ((time: number) => void) | undefined;
  await page.clock.install();
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => route.send(message));
    publish = (time) =>
      route.send(
        JSON.stringify({
          context: 'vessels.urn:mrn:imo:mmsi:123456788',
          updates: [
            {
              timestamp: new Date(time).toISOString(),
              values: [
                { path: 'name', value: 'Harbour pilot' },
                {
                  path: 'navigation.position',
                  value: { longitude: -80.03, latitude: 9.34 },
                },
                { path: 'navigation.speedOverGround', value: 1 },
                { path: 'navigation.courseOverGroundTrue', value: Math.PI },
              ],
            },
          ],
        }),
      );
  });
  await page.goto('/');
  await showChartControls(page);
  await expect.poll(() => Boolean(publish)).toBe(true);
  const fix = await page.evaluate(() => Date.now() - 240_000);
  publish!(fix);

  const marker = page.getByRole('button', { name: 'Inspect Harbour pilot' });
  await expect(marker).toHaveAttribute('data-motion', 'Stale fix');
  await expect(marker).toHaveAttribute('data-fix-age', '4m');
  const badge = marker.locator('.fix-age');
  await expect(badge).toHaveText('4m');
  const box = (await badge.boundingBox())!;
  expect(box.height).toBeLessThan(24);
  expect(box.y).toBeGreaterThan((await marker.boundingBox())!.y + 20);
  await captureChart(page, 'stale-ais-' + info.project.name);
  await page.locator('.traffic-toggle').click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const active = panel.getByRole('group', { name: 'Reported contacts' });
  const lost = panel.getByRole('list', { name: 'Lost contacts' });
  const advisory = page.getByRole('region', { name: 'Watched AIS advisory' });
  const summary = panel.locator('summary').filter({ hasText: 'Lost contacts' });
  await active.getByRole('button', { name: /Harbour pilot/ }).click();
  await panel
    .getByRole('button', { name: 'Watch contact', exact: true })
    .click();
  await expect(advisory).toHaveCount(0);
  await page.clock.setSystemTime(new Date(fix + 420_000));
  await expect(marker).toHaveCount(0);
  await expect(active.getByText('Harbour pilot')).toHaveCount(0);
  await summary.click();
  await expect(lost).toContainText('Harbour pilot');
  await expect(lost).toContainText('Last reported 7 min ago');
  await expect(lost).toContainText('080° 01.800′ W');
  await expect(advisory).toContainText('Watched contact lost Harbour pilot');
  await expect(advisory).toContainText('Last reported 7 min ago');
  await lost.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-lost-contacts-' + info.project.name);
  await panel.getByRole('button', { name: 'Clear lost contacts' }).click();
  await expect(summary).toHaveCount(0);
  await expect(advisory).toBeVisible();
  await captureChart(page, 'ais-watched-contact-lost-' + info.project.name);
  await advisory.getByRole('button', { name: 'Dismiss' }).click();
  await expect(advisory).toHaveCount(0);

  const recovered = await page.evaluate(() => Date.now());
  publish!(recovered);
  await expect(marker).toHaveAttribute('data-motion', 'Moving');
  await expect(active.getByText('Harbour pilot')).toBeVisible();
  await page.clock.setSystemTime(new Date(recovered + 420_000));
  await expect(marker).toHaveCount(0);
  await expect(summary).toBeVisible();
  await expect(advisory).toBeVisible();
  await page.clock.setSystemTime(new Date(recovered + 720_000));
  await expect(summary).toHaveCount(0);
  await expect(advisory).toContainText('Last reported 12 min ago');
});
