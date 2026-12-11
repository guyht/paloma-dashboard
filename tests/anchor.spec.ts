import { test, expect } from '@playwright/test';
import { captureChart } from './capture';

test('arm, edit, acknowledge and disarm a provider watch across workspaces', async ({
  page,
  request,
  browserName,
}, info) => {
  test.slow();
  const plugin = '/plugins/hoekens-anchor-alarm/';
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await request.post(plugin + 'raiseAnchor', { data: {} });
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const radius = page.getByLabel('Radius (m)');
  await radius.fill('200');
  let drops = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith(plugin + 'dropAnchor')) drops++;
  });
  const arm = page.getByRole('button', { name: 'Hold to arm watch' });
  if (info.project.use.hasTouch) await arm.tap();
  else await arm.click();
  await expect(page.getByText('Anchor watch off', { exact: true })).toBeVisible();
  await arm.focus();
  await arm.evaluate(button => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    button.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
  });
  await expect(arm).toHaveAttribute('data-holding', 'false');
  expect(drops).toBe(0);
  await arm.evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByRole('button', { name: 'Confirm arm watch', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(drops).toBe(0);
  await captureChart(page, 'hold-to-arm-' + info.project.name);

  const box = (await arm.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const armed = page.getByText('Watch armed', { exact: true });
  if (info.project.use.hasTouch && browserName === 'chromium') {
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await expect(armed).toBeVisible({ timeout: 18000 });
    } finally {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
    }
  } else {
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    try {
      await expect(armed).toBeVisible({ timeout: 18000 });
    } finally {
      await page.mouse.up();
    }
  }
  expect(drops).toBe(1);
  await page.getByRole('button', { name: 'Edit radius' }).click();
  await radius.fill('90');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Edit radius' }).click();
  await expect(radius).toHaveValue('200');
  await captureChart(page, 'edit-radius-' + info.project.name);
  async function updatedRadius(margin: number) {
    const response = await request.get('/signalk/v1/api/vessels/self/navigation/anchor/currentRadius');
    expect(response.ok()).toBeTruthy();
    const { value } = await response.json();
    return Math.ceil(value + margin);
  }
  await radius.fill(String(await updatedRadius(24)));
  await page.getByRole('button', { name: 'Save radius' }).click();
  await expect(
    page.getByRole('button', { name: 'Acknowledge here' }),
  ).toBeVisible({ timeout: 25000 });
  await expect(page.locator('.anchor-pin .watch-excess')).toBeVisible();
  await captureChart(page, 'watch-crossing-' + info.project.name);
  await page.getByRole('button', { name: 'Acknowledge here' }).click();
  await page.getByRole('button', { name: 'Sail', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Anchor watch' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await page.getByRole('button', { name: 'Edit radius' }).click();
  const recoveryRadius = Math.max(100, await updatedRadius(50));
  await radius.fill(String(recoveryRadius));
  await page.getByRole('button', { name: 'Save radius' }).click();
  await expect(page.getByText(recoveryRadius + ' m', { exact: true }).first()).toBeVisible();
  await captureChart(page, 'anchor-' + info.project.name);
  await page.locator('.traffic-toggle').click();
  const traffic = page.getByRole('complementary', { name: 'AIS traffic' });
  await traffic.getByRole('button', { name: /Crossing simulator/ }).click();
  await expect(traffic).toContainText('MMSI 999000001');
  await expect(page.getByRole('button', { name: 'Anchor', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const watchPanel = page.getByRole('region', { name: 'Anchor watch' });
  await expect(watchPanel.getByRole('button', { name: 'Edit radius' })).toBeVisible();
  await captureChart(page, 'anchor-traffic-' + info.project.name);
  if (info.project.use.viewport!.width <= 540) {
    await page.getByRole('button', { name: 'Open Anchor', exact: true }).tap();
    await expect(watchPanel).toBeFocused();
    await expect(traffic).toHaveCount(0);
  }
  await page.route('**/plugins/hoekens-anchor-alarm/raiseAnchor', (r) =>
    r.fulfill({ status: 403, body: 'Forbidden' }),
  );
  await page.getByRole('button', { name: 'Disarm', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm disarm' }).click();
  await expect(
    page.getByText('Anchor command refused (HTTP 403)'),
  ).toBeVisible();
  await page.unroute('**/plugins/hoekens-anchor-alarm/raiseAnchor');
  await page.getByRole('button', { name: 'Confirm disarm' }).click();
  await expect(page.getByText('Anchor watch off')).toBeVisible();
  expect(errors).toEqual([]);
});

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
  await expect(watch.getByRole('button', { name: 'Acknowledge here' })).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const chartWarning = page.getByText('6.5 m outside', { exact: true });
  await expect(chartWarning).toBeVisible();
  await captureChart(page, 'watch-boundary-' + info.project.name);
  const fromAnchor = watch.getByText('FROM ANCHOR').locator('..');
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
  await watch.getByText('Distance history', { exact: true }).click();
  const graph = watch.getByRole('img', { name: 'Distance from anchor over the last two hours' });
  await expect(graph.locator('path')).toHaveAttribute('d', /M.*L.*M.*L/);
  await captureChart(page, 'anchor-distance-history-' + info.project.name);
  await expect(chartWarning).toHaveCount(0);
  await page.getByRole('button', { name: 'Disarm', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm disarm' })).toBeVisible();
  sessionId = 'replacement-watch';
  droppedAt = 'unknown';
  circular = false;
  await expect(watch).toContainText('Custom zone');
  await expect(peak).toContainText('44.0 m');
  await expect(graph).toHaveCount(0);
  await expect(watch.getByText('Waiting for distance readings')).toBeVisible();
  await expect(age).toContainText('—');
  await expect(page.getByRole('button', { name: 'Confirm disarm' })).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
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

test('a pending disarm cannot raise a replacement watch', async ({ page }, info) => {
  const droppedAt = new Date().toISOString();
  let session = 'original';
  let commands = 0;
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: session, droppedAt }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.95, latitude: 9.38 } },
      watchZone: { value: { type: 'circle', radius: 45 } },
    },
  }));
  await page.route('**/vessels/self/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.route('**/hoekens-anchor-alarm/raiseAnchor', route => {
    commands++;
    return route.fulfill({ json: { statusCode: 200, state: 'COMPLETED' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const band = page.getByRole('region', { name: 'Anchor watch' });
  await band.getByRole('button', { name: 'Disarm', exact: true }).click();
  const confirm = band.getByRole('button', { name: 'Confirm disarm' });
  await expect(confirm).toBeVisible();
  session = 'replacement';
  await confirm.evaluate(button => (button as HTMLButtonElement).click());
  await expect(band.getByRole('status')).toHaveText('Watch changed · review the current watch', { timeout: 10000 });
  await expect(confirm).toHaveCount(0);
  await expect(band.getByRole('button', { name: 'Disarm', exact: true })).toBeVisible();
  expect(commands).toBe(0);
  await captureChart(page, 'replacement-anchor-watch-' + info.project.name);
});
