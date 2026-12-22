import { test, expect } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

// Keep the simulated watch under page.route control.
test.use({ serviceWorkers: 'block' });

test('show the remaining circular watch margin and the distance outside', async ({ page }, info) => {
  test.slow();
  let droppedAt = new Date(Date.now() - (4 * 60 + 41) * 60000 - 10000).toISOString();
  let bearingDegrees = 49;
  let bearingAge = 0;
  let distance = 23;
  let distanceAge = 0;
  let circular = true;
  let sessionId = 'watch-test';
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: sessionId, droppedAt }] },
  }));
  await page.route('**/vessels/self/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.95, latitude: 9.38 } },
      watchZone: { value: circular ? { type: 'circle', radius: 45 } : { type: 'polygon' } },
      bearingTrue: {
        $source: 'hoekens-anchor-alarm',
        value: bearingDegrees * Math.PI / 180,
        timestamp: new Date(Date.now() - bearingAge).toISOString(),
      },
      currentRadius: { value: distance, timestamp: new Date(Date.now() - distanceAge).toISOString() },
    },
  }));
  await page.goto('/');
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await watch.getByText('Distance history', { exact: true }).click();
  const peak = watch.getByText('PEAK SEEN HERE', { exact: true }).locator('..');
  await expect(peak).toContainText('23.0 m');
  const remaining = watch.getByText('TO BOUNDARY', { exact: true });
  await expect(remaining.locator('..')).toContainText('22.0 m');
  const age = watch.getByText('WATCH AGE', { exact: true }).locator('..');
  await expect(age).toContainText('4 h 41 min');
  const swing = watch.getByText('SWING USED', { exact: true }).locator('..');
  await expect(swing).toContainText('51%');
  await captureChart(page, 'watch-age-' + info.project.name);
  const bearing = watch.getByText('BEARING TO ANCHOR').locator('..');
  await expect(bearing).toContainText('049° T');
  await captureChart(page, 'anchor-bearing-' + info.project.name);
  bearingDegrees = 359.9;
  distance = 35.9;
  await expect(remaining.locator('..')).toContainText('9.1 m');
  await expect(watch.getByText('Near watch boundary')).toHaveCount(0);
  distance = 36;
  await expect(watch.getByText('Near watch boundary')).toBeVisible();
  await captureChart(page, 'anchor-near-boundary-' + info.project.name);
  distance = 45;
  await expect(remaining.locator('..')).toContainText('0.0 m');
  await expect(watch.getByText('Near watch boundary')).toBeVisible();
  await expect(swing).toContainText('100%');
  await expect(bearing).toContainText('000° T');
  bearingAge = 30000;
  distance = 51.5;
  await expect(watch.getByText('OUTSIDE BY').locator('..')).toContainText('6.5 m');
  await expect(swing).toContainText('114%');
  await expect(bearing).toContainText('—');
  await showChartControls(page);
  const chartWarning = page.getByText('6.5 m outside', { exact: true });
  await expect(chartWarning).toBeVisible();
  await captureChart(page, 'watch-boundary-' + info.project.name);
  const fromAnchor = watch.getByText('FROM ANCHOR',{exact:true}).locator('..');
  for (const invalidAge of [-60000, 30000]) {
    distance = 100;
    distanceAge = invalidAge;
    await expect(watch).toContainText('Watch armed · distance unavailable');
    await expect(fromAnchor).toContainText('—');
    await expect(remaining.locator('..')).toContainText('—');
    await expect(swing).toContainText('—');
    await expect(chartWarning).toHaveCount(0);
    if (invalidAge < 0) await captureChart(page, 'watch-distance-unavailable-' + info.project.name);
    await expect(peak).toContainText('51.5 m');
    distance = 51.5;
    distanceAge = 0;
    await expect(chartWarning).toBeVisible();
  }
  distance = 44;
  await expect(remaining.locator('..')).toContainText('1.0 m');
  await expect(peak).toContainText('51.5 m');
  await captureChart(page, 'observed-anchor-peak-' + info.project.name);
  const graph = watch.getByRole('img', { name: 'Distance from anchor over the last two hours' });
  await expect(graph.locator('path')).toHaveAttribute('d', /M.*L.*M.*L/);
  await captureChart(page, 'anchor-distance-history-' + info.project.name);
  await expect(chartWarning).toHaveCount(0);
  sessionId = 'replacement-watch';
  droppedAt = 'unknown';
  circular = false;
  await expect(watch).toContainText('Custom zone');
  await expect(peak).toContainText('44.0 m');
  await expect(graph).toHaveCount(0);
  await expect(watch.getByText('Waiting for distance readings')).toBeVisible();
  await expect(age).toContainText('—');
  await expect(remaining).toHaveCount(0);
  await expect(swing).toHaveCount(0);
  await expect(watch.getByText('OUTSIDE BY')).toHaveCount(0);
});

test('display provider sector and polygon watch boundaries', async ({ page }, info) => {
  let zone: object = { type: 'sector', startAngle: 315, endAngle: 45, radius: 60 };
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: 'custom-zone', droppedAt: new Date().toISOString() }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.95, latitude: 9.38 } },
      watchZone: { value: zone },
    },
  }));
  await page.goto('/');
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await expect(watch).toContainText('Sector');
  await expect(watch.getByText('TO BOUNDARY')).toHaveCount(0);
  await captureChart(page, 'watch-sector-' + info.project.name);
  zone = { type: 'polygon', vertices: [
    { bearing: 305, distance: 65 }, { bearing: 45, distance: 55 }, { bearing: 155, distance: 30 },
  ] };
  await expect(watch).toContainText('Polygon');
  await captureChart(page, 'watch-polygon-' + info.project.name);
});
