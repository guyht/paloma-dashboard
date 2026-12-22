import { test, expect } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
import { prettyValue } from '../src/systems';
test('marine energy units', () => {
  expect(prettyValue(3600000, 'J')).toBe('1 kWh');
  expect(prettyValue(7200, 'C')).toBe('2 Ah');
  expect(prettyValue(273.15, 'K')).toBe('0 °C');
  expect(prettyValue(null, 'W')).toBe('—');
});
test('measure the chart, inspect house voltage and persist night display', async ({
  page,
}) => {
  await page.goto('/');
  await showChartControls(page);
  await page
    .getByRole('button', { name: 'Measure distance and bearing' })
    .click();
  await page.locator('.canvas').click({ position: { x: 100, y: 140 } });
  await page.locator('.canvas').click({ position: { x: 180, y: 180 } });
  await expect(page.locator('.measure-result')).toHaveText(/nm · \d+° T/);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  await expect(
    page.getByRole('complementary', { name: 'Energy' }),
  ).toContainText('28.2 V');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Night display' }).click();
  await page.reload();
  await expect(page.locator('main')).toHaveClass(/night/);
});

test('adjust either end of a chart measurement and reset it', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const toggle = page.getByRole('button', {
    name: 'Measure distance and bearing',
  });
  await toggle.click();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const bounds = (await page.locator('.chart .canvas').boundingBox())!;
  const place = (x: number, y: number) => {
    const position = { x: x * bounds.width, y: y * bounds.height };
    return info.project.use.hasTouch
      ? canvas.tap({ position })
      : canvas.click({ position });
  };
  const result = page.locator('.measure-result [role=status]');
  await place(0.2, 0.7);
  await place(0.7, 0.72);
  await expect(result).toHaveText(/nm · \d+° T/);
  const original = await result.innerText();
  await page.getByRole('button', { name: 'Move start' }).click();
  await expect(result).toHaveText('Tap new start point');
  await place(0.45, 0.7);
  await expect(result).toHaveText(/nm · \d+° T/);
  expect(parseFloat(await result.innerText())).toBeLessThan(
    parseFloat(original),
  );
  await page.getByRole('button', { name: 'Move end' }).click();
  await place(0.2, 0.7);
  await expect(result).toHaveText(/nm · 2[67]\d° T/);
  const beforeDrag=await result.innerText();
  await page.getByRole('button',{name:'Measurement B'}).dragTo(canvas,{targetPosition:{x:bounds.width*.3,y:bounds.height*.58}});
  await expect(result).not.toHaveText(beforeDrag);
  await captureChart(page, 'measure-' + info.project.name);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(result).toHaveText('Tap start point');
  await canvas.focus();
  await canvas.press('Enter');
  await expect(result).toHaveText('Tap end point');
  await canvas.press('Space');
  await expect(result).toHaveText(/0.00 nm/);
  await canvas.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(result).toHaveCount(0);
});

test('plot recorded battery charge on a full day axis with gaps', async ({
  page,
}, info) => {
  // This scenario seeds charge history; a concurrent live SOC sample would
  // legitimately change its expected high, last value and segment count.
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      if (typeof raw !== 'string') return socket.send(raw);
      const frame = JSON.parse(raw);
      for (const update of frame.updates ?? []) {
        if (Array.isArray(update.values))
          update.values = update.values.filter(
            (field: { path: string }) =>
              field.path !==
              'electrical.batteries.house.capacity.stateOfCharge',
          );
      }
      socket.send(JSON.stringify(frame));
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Energy' });
  await expect(panel).toContainText('28.2 V');
  await page.evaluate(async () => {
    const vessel = await (await fetch('/signalk/v1/api/self')).json();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('paloma-helm-recordings');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('points', 'readwrite');
    const end = Math.floor(Date.now() / 10000) * 10000;
    const path = 'electrical.batteries.house.capacity.stateOfCharge';
    for (const [hoursAgo, start, finish] of [
      [28, 0.1, 0.1],
      [20, 0.8, 0.6],
      [6, 0.6, 0.9],
    ]) {
      for (let step = 0; step <= 720; step++) {
        tx.objectStore('points').put({
          vessel,
          time: end - hoursAgo * 3600000 + step * 10000,
          position: [-79.9, 9.36],
          readings: { [path]: start + (step / 720) * (finish - start) },
        });
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
  await panel
    .getByLabel('Last 24 hours')
    .selectOption({ label: 'State of charge · %' });
  const figure = panel.getByRole('figure', { name: 'Recorded energy history' });
  await expect(figure).toContainText('Low 60 % · High 90 %', {
    timeout: 15000,
  });
  await expect(figure).toContainText(/Last recorded 90 % · \d\d:\d\d UTC/);
  const geometry = await figure.locator('path').getAttribute('d');
  const starts = [...geometry!.matchAll(/M([\d.]+)/g)].map((match) =>
    Number(match[1]),
  );
  expect(starts).toHaveLength(2);
  expect(starts[0]).toBeCloseTo(52, 0);
  expect(starts[1]).toBeCloseTo(223.5, 0);
  await figure.scrollIntoViewIfNeeded();
  await captureChart(page, 'energy-history-' + info.project.name);
});

test('read vessel energy history without a position and retry the selected channel', async ({
  page,
}, info) => {
  let offline = false;
  await page.route('**/signalk/v2/api/history/values?*', (route) => {
    if (offline) return route.fulfill({ status: 503 });
    const query = new URL(route.request().url()).searchParams;
    const path = query.get('paths')!.split(':')[0];
    const end = Date.parse(query.get('to')!);
    const t = (minutes: number) =>
      new Date(end - minutes * 60000).toISOString();
    return route.fulfill({
      json: {
        context: query.get('context'),
        values: [{ path }],
        data: [
          [t(2), 0],
          [t(7), 99],
          [t(7), 25],
          [t(1), null],
          [t(1500), 200],
          [t(-10), 100],
        ],
      },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Energy' });
  await panel.getByLabel('History source').selectOption('Signal K');
  const figure = panel.getByRole('figure', { name: 'Recorded energy history' });
  await expect(figure).toContainText('Low 0 V · High 25 V');
  await expect(figure).toContainText('Last recorded 0 V');
  expect(
    (await figure.locator('path').getAttribute('d'))?.match(/M/g),
  ).toHaveLength(2);
  offline = true;
  await panel
    .getByLabel('Last 24 hours')
    .selectOption({ label: 'House power · W' });
  await expect(panel.getByRole('status')).toHaveText(
    'Signal K energy history unavailable',
  );
  offline = false;
  await panel.getByRole('button', { name: 'Retry energy history' }).click();
  await expect(figure).toContainText('Low 0 W · High 25 W');
  await figure.scrollIntoViewIfNeeded();
  await captureChart(page, 'server-energy-' + info.project.name);
});

test('read signed house power, bank temperature and consumed charge with their units', async ({ page }, info) => {
  const now = Date.now();
  await page.clock.setFixedTime(new Date(now));
  const leaf = (value: number) => ({value, timestamp: new Date(now).toISOString()});
  await page.route('**/signalk/v1/api/vessels/self', route => route.fulfill({
    json: { electrical: { batteries: {
      house: { power: leaf(-1260), temperature: leaf(300.15), voltage: leaf(26.1), current: leaf(-48) },
      smartshunt: { capacity: { consumedCharge: leaf(-36000) } },
      auxiliary: { temperature: { ...leaf(21), meta: { units: '°C' } } },
    } } },
  }));
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Energy' });
  const bank = panel.getByRole('article').filter({ has: page.getByRole('heading', { name: 'House bank', exact: true }) });
  await expect(bank).toContainText('Power · -1,260 W');
  await expect(bank).toContainText('Voltage · 26.1 V');
  await expect(bank).toContainText('Temperature · 27 °C');
  await expect(panel.getByText('-10 Ah', { exact: true })).toBeVisible();
  await expect(panel.getByText('21 °C', { exact: true })).toBeVisible();
  await bank.scrollIntoViewIfNeeded();
  await captureChart(page, 'house-readings-' + info.project.name);
});

test('keep a short chart measurement steady as the boat moves', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const longitude = -79.95, latitude = 9.38;
  let sendFix!: (latitude: number) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    sendFix = latitude => socket.send(JSON.stringify({
      context: vessel,
      updates: [{
        timestamp: new Date().toISOString(),
        values: [{ path: 'navigation.position', value: { longitude, latitude } }],
      }],
    }));
    sendFix(latitude);
  });
  await page.goto('/');
  await showChartControls(page);
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  for (let i = 0; i < 9; i++) await zoom.click({ delay: 300 });
  sendFix(latitude);
  await page.getByRole('button', { name: 'Center on vessel' }).click();
  const toggle = page.getByRole('button', { name: 'Measure distance and bearing' });
  await toggle.click();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const marker = page.getByRole('img', { name: 'Vessel position', exact: true });
  const markerStart = (await marker.boundingBox())!;
  const bounds = (await page.locator('.chart .canvas').boundingBox())!;
  const point = { x: Math.round(bounds.width * .4), y: Math.round(bounds.height * .56) };
  const place = (x: number) => info.project.use.hasTouch
    ? canvas.tap({ position: { ...point, x } })
    : canvas.click({ position: { ...point, x } });
  await place(point.x);
  await expect(page.locator('.measure-result [role=status]')).toHaveText('Tap end point');

  const markerShift = async () => Math.abs((await marker.boundingBox())!.y - markerStart.y);
  sendFix(latitude + 0.0001);
  await expect.poll(markerShift).toBeGreaterThan(8);
  await place(point.x + 12);
  await expect(page.locator('.measure-result [role=status]')).toHaveText(/^(?:<1|[1-9]\d?) m · 090° T$/);
  const start = page.getByRole('button', { name: 'Measurement A' });
  const end = page.getByRole('button', { name: 'Measurement B' });
  const a = (await start.boundingBox())!;
  const b = (await end.boundingBox())!;
  expect(b.x - a.x).toBeGreaterThanOrEqual(44);
  await start.click({ trial: true });
  await end.click({ trial: true });
  await captureChart(page, 'short-range-' + info.project.name);
  await toggle.click();
  await expect.poll(markerShift).toBeLessThan(3);
});
