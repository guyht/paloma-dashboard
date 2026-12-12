import { captureChart, waitForChart } from './capture';
import { test, expect } from '@playwright/test';
test('withhold current distance and keep the watch armed during GPS loss', async ({
  request,
  page,
}, info) => {
  await request.post('/plugins/hoekens-anchor-alarm/raiseAnchor', { data: {} });
  await expect
    .poll(async () =>
      (
        await request.post('/plugins/hoekens-anchor-alarm/dropAnchor', {
          data: { zone: { type: 'circle', radius: 200 } },
        })
      ).ok(),
    )
    .toBe(true);
  let lose = false;
  let outside = false;
  await page.route('**/vessels/self/navigation/anchor', async route => {
    if (!outside) return route.continue();
    const response = await route.fetch();
    const data = await response.json();
    data.currentRadius = { value: 250, timestamp: new Date().toISOString() };
    await route.fulfill({ response, json: data });
  });
  const self = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      if (typeof raw !== 'string') {
        ws.send(raw);
        return;
      }
      const frame = JSON.parse(raw);
      if (lose && frame.context === self)
        for (const update of frame.updates ?? [])
          for (const field of update.values ?? [])
            if (field.path === 'navigation.position') field.value = null;
      ws.send(JSON.stringify(frame));
    });
  });
  try {
    await page.goto('/');
    await waitForChart(page);
    await expect(page.getByText('Watch armed', { exact: true })).toBeVisible({ timeout: 15000 });
    outside = true;
    const excess = page.getByText('50.0 m outside', { exact: true });
    await expect(excess).toBeVisible({ timeout: 12000 });
    lose = true;
    await expect(page.getByText('No position', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Anchor watch' }),
    ).toContainText('— m');
    await expect(page.getByText('TO BOUNDARY', { exact: true }).locator('..')).toContainText('— m');
    const marker = page.getByLabel('Last known position', { exact: true });
    await expect(marker).toBeVisible();
    await expect(excess).toHaveCount(0);
    const fixAge = page.getByText(/^Last fix \d+ s ago$/);
    await expect(fixAge).toBeVisible();
    const gps = page.getByText('Check GPS', { exact: true });
    await gps.click();
    const diagnostics = gps.locator('..');
    await expect(diagnostics).toContainText('Signal K · Connected');
    await expect(diagnostics).toContainText(/Last valid position · .*′ N · .*′ W/);
    await expect(diagnostics).toContainText(/Fix age · [0-9]+ s/);
    await expect(diagnostics).not.toContainText('Satellites ·');
    await captureChart(page, 'watch-gps-' + info.project.name);
    await gps.click();
    const chart = (await page.locator('.canvas').boundingBox())!;
    const x = chart.x + chart.width / 2;
    const y = chart.y + chart.height / 2;
    await page.mouse.move(x + 24, y + 20);
    await page.mouse.down();
    await page.mouse.move(x + 126, y + 20, { steps: 12 });
    await page.mouse.up();
    const offsetFromCenter = async () => {
      const box = (await marker.boundingBox())!;
      return Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y);
    };
    await expect.poll(offsetFromCenter).toBeGreaterThan(55);
    const center = page.getByRole('button', { name: 'Center on last known position' });
    if (info.project.use.hasTouch) await center.tap();
    else await center.click();
    await expect.poll(offsetFromCenter).toBeLessThan(3);
    await expect(fixAge).toBeVisible();
    await captureChart(page, 'center-last-fix-' + info.project.name);
    outside = false;
    lose = false;
    await expect(page.getByText('Watch armed', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Vessel position', { exact: true })).toBeVisible();
    await expect(fixAge).toHaveCount(0);
    await expect(gps).toHaveCount(0);
  } finally {
    await request.post('/plugins/hoekens-anchor-alarm/raiseAnchor', {
      data: {},
    });
  }
});

test('keep sounder depth independent of GPS while watching the anchor', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const droppedAt = new Date().toISOString();
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: 'sounder-watch', droppedAt }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.95, latitude: 9.38 } },
      watchZone: { value: { type: 'circle', radius: 45 } },
    },
  }));
  await page.route('**/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  let sound!: (depth: number | null) => void;
  let fix: { latitude: number; longitude: number } | null = { latitude: 9.38, longitude: -79.95 };
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    sound = depth => socket.send(JSON.stringify({ context: vessel, updates: [{
      timestamp: new Date().toISOString(), values: [
        { path: 'navigation.position', value: fix },
        { path: 'environment.depth.belowKeel', value: depth },
      ],
    }] }));
    sound(8.2);
  });
  await page.goto('/');
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  const keel = watch.getByText('DEPTH BELOW KEEL', { exact: true }).locator('..');
  const drift = watch.getByText('DRIFT · 10 MIN', { exact: true }).locator('..').locator('b');
  await expect(drift).toHaveText('—');
  await waitForChart(page);
  await captureChart(page, 'anchor-drift-awaiting-fixes-' + info.project.name);
  fix = null;
  sound(8.2);
  await expect(watch).toContainText('No position');
  await expect(keel).toContainText('8.2 m');
  await expect(drift).toHaveText('—');
  sound(null);
  await expect(keel).toContainText('—');
  sound(0);
  await expect(keel).toContainText('0.0 m');
  sound(6.4);
  await expect(keel).toContainText('6.4 m');
  await captureChart(page, 'anchor-keel-depth-' + info.project.name);
});
