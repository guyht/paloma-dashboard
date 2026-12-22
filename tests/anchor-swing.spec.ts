import { expect, test } from '@playwright/test';
import { observeSwing, swingCoverage, swingFeatures, type SwingHistory } from '../src/anchor-swing';
import { projectDistance } from '../src/navigation';
import { leg } from '../src/routes.svelte';
import type { Point } from '../src/traffic';
import { captureChart, showChartControls, waitForChart } from './capture';
test.use({ serviceWorkers: 'block' });

test('retain the furthest fix in each observed sector without filling gaps', () => {
  const anchor: Point = [179.9999, 0];
  const fix = (degrees: number, metres: number) => projectDistance(anchor, degrees * Math.PI / 180, metres);
  let history: SwingHistory = new Map();
  expect(swingCoverage(history)).toBeUndefined();
  expect(observeSwing(history, anchor, anchor)).toBe(history);
  history = observeSwing(history, anchor, fix(355, 20));
  expect(observeSwing(history, anchor, fix(357, 10))).toBe(history);
  history = observeSwing(history, anchor, fix(87, 50));
  expect([...history.keys()]).toEqual([35, 8]);
  expect(swingCoverage(history)).toBe(20);

  const features = swingFeatures(history, anchor, 45).features;
  expect(features).toHaveLength(2);
  const ring = features[1].geometry.coordinates[0];
  expect(ring.at(-1)).toEqual(anchor);
  expect(leg(anchor, ring[2] as Point).nm * 1852).toBeCloseTo(45, 5);
  expect(ring[2][0]).toBeGreaterThan(180);
});

test('chart the current watch swings and retain them through GPS loss', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  let droppedAt = new Date(Date.now() - 60000).toISOString();
  const anchor: Point = [-79.95, 9.38];
  let watchId = 'first-watch';
  let sendFix!: (position: Point | null, wind?: number) => void;
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: watchId, droppedAt }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: anchor[0], latitude: anchor[1] } },
      watchZone: { value: { type: 'circle', radius: 45 } },
      currentRadius: { value: 39, timestamp: new Date().toISOString() },
    },
  }));
  await page.route('**/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    sendFix = (position, wind) => socket.send(JSON.stringify({
      context: vessel,
      updates: [{
        timestamp: new Date().toISOString(),
        values: [
          { path: 'navigation.position', value: position && { longitude: position[0], latitude: position[1] } },
          ...(wind === undefined ? [] : [{ path: 'environment.wind.speedTrue', value: wind }]),
        ],
      }],
    }));
    sendFix(anchor);
  });
  await page.goto('/');
  await showChartControls(page);
  await waitForChart(page);
  const chart = page.getByRole('region', { name: 'Vessel position map' });
  sendFix(projectDistance(anchor, -Math.PI / 6, 38), 11);
  await expect(chart).toHaveAttribute('data-swing-sectors', '1');
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  const openChart = await chart.boundingBox();
  await watch.getByText('Distance history', { exact: true }).click();
  const summary = watch.locator('.watch-summary');
  await expect(summary.getByText('21.4 kn', { exact: true })).toBeVisible();
  const detailedChart = await chart.boundingBox();
  expect(detailedChart?.height).toBe(openChart?.height);
  expect(detailedChart?.y).toBe(openChart?.y);
  await expect(summary.getByText(droppedAt.slice(11, 16) + ' UTC', { exact: true })).toBeVisible();
  sendFix(projectDistance(anchor, Math.PI / 3, 39), 7);
  await expect(chart).toHaveAttribute('data-swing-sectors', '2');
  await expect(summary.getByText('20°', { exact: true })).toBeVisible();
  await expect(summary.getByText('21.4 kn', { exact: true })).toBeVisible();
  await captureChart(page, 'anchor-watch-summary-' + info.project.name);
  await watch.getByText('Distance history', { exact: true }).click();
  await expect(chart.getByText('Observed swing')).toBeVisible();
  await captureChart(page, 'anchor-observed-swing-' + info.project.name);

  sendFix(null);
  await expect(page.getByText('No position', { exact: true })).toBeVisible();
  await expect(chart).toHaveAttribute('data-swing-sectors', '2');
  watchId = 'second-watch';
  droppedAt = new Date().toISOString();
  await expect(chart).toHaveAttribute('data-swing-sectors', '0');
  await expect(chart.getByText('Observed swing')).toHaveCount(0);
  await watch.getByText('Distance history', { exact: true }).click();
  await expect(summary.getByText('Peak true wind seen here', { exact: true }).locator('..')).toContainText('—');
});
