import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

// Keep the app worker from taking over the intercepted vessel API after first paint.
test.use({ serviceWorkers: 'block' });

test('inspect GPS fields, find instruments by source and handle missing coordinates', async ({
  page,
}, info) => {
  const sample = (value: unknown, source: string) => ({
    value,
    timestamp: new Date().toISOString(),
    $source: source,
  });
  let valid = true;
  await page.route('**/signalk/v1/api/vessels/self', (route) =>
    route.fulfill({
      json: {
        name: 'Paloma',
        navigation: {
          position: sample(
            { latitude: valid ? 9.365 : 95, longitude: -79.915, altitude: 2.5 },
            'gps.receiver',
          ),
        },
        design: {
          length: sample({ overall: 12.5, waterline: 11 }, 'registry'),
        },
      },
    }),
  );
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Vessel', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Vessel systems' });
  await panel.getByRole('tab', { name: 'Sensors' }).click();
  const search = panel.getByLabel('Find sensor');
  await search.fill(' GPS.Receiver ');
  await expect(panel.getByRole('article')).toHaveCount(1);
  await expect(panel).toContainText('9.36500° latitude · -79.91500° longitude');
  await panel.getByText('Reported fields', { exact: true }).click();
  await expect(panel.locator('pre')).toContainText('"altitude": 2.5');
  await panel.locator('pre').scrollIntoViewIfNeeded();
  await captureChart(page, 'sensor-fields-' + info.project.name);
  valid = false;
  await expect(panel.getByText('Position unavailable')).toBeVisible({
    timeout: 12000,
  });
  await search.fill('length');
  await panel.getByText('Reported fields', { exact: true }).click();
  await expect(panel.locator('pre')).toContainText('"waterline": 11');
  await search.fill('absent');
  await expect(panel.getByText('No matching sensors')).toBeVisible();
});

test('read climate sensors in Celsius and percent', async ({ page, request }, info) => {
  const temperature = await request.get('/signalk/v1/api/vessels/self/environment/outside/temperature');
  await expect(temperature).toBeOK();
  expect(await temperature.json()).toMatchObject({ value: 297.95, $source: 'paloma-test-sensors' });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  const climate = page.locator('.instrument-group').filter({ has: page.locator('h2', { hasText: 'Climate' }) });
  await expect(climate.locator('.reading b')).toHaveText(['24.8', '34.4', '69']);
  const pages = page.getByRole('group', { name: 'Instrument readings' });
  const viewport = page.viewportSize()!;
  const portraitStrip = viewport.width <= 850 && viewport.height >= viewport.width;
  if (portraitStrip) {
    await expect(page.locator('.readings article:visible')).toHaveCount(8);
    await expect(climate.getByText('Humidity', { exact: true })).toBeHidden();
    await captureChart(page, 'navigation-strip-' + info.project.name);
    await pages.getByRole('button', { name: 'Sensors' }).tap();
    await expect(pages.getByRole('button', { name: 'Sensors' })).toHaveAttribute('aria-pressed', 'true');
  } else {
    await expect(pages).toBeHidden();
  }
  const instruments = page.getByRole('complementary',{name:'Instruments'});
  expect(await instruments.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await climate.getByText('Humidity', { exact: true }).scrollIntoViewIfNeeded();
  await captureChart(page, 'climate-' + info.project.name);
  if (portraitStrip) {
    await page.setViewportSize({ width: viewport.height, height: viewport.width });
    await expect(pages).toBeHidden();
    await expect(climate.getByText('Humidity', { exact: true })).toBeVisible();
    await page.setViewportSize(viewport);
    await expect(pages.getByRole('button', { name: 'Sensors' })).toHaveAttribute('aria-pressed', 'true');
    await pages.getByRole('button', { name: 'Navigation' }).tap();
    await expect(page.locator('.readings article:visible')).toHaveCount(8);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('show house charge and combined solar without counting duplicate panel readings', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  let fixtureTime = Date.now();
  let send: (charge: number, watts: number) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const server = socket.connectToServer();
    server.onMessage(message => socket.send(message));
    send = (charge, watts) => socket.send(JSON.stringify({
      context: vessel,
      updates: [{ timestamp: new Date(fixtureTime).toISOString(), values: [
        { path: 'electrical.batteries.house.capacity.stateOfCharge', value: charge },
        { path: 'electrical.solar.deck.yieldToday', value: 7200000 },
        { path: 'electrical.solar.arch.yieldToday', value: 1800000 },
        { path: 'electrical.solar.deck.power', value: watts },
        { path: 'electrical.solar.arch.power', value: 0 },
        { path: 'electrical.solar.deck.panelPower', value: 120 },
      ] }],
    }));
  });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  const sensors = page.getByRole('button', { name: 'Sensors', exact: true });
  if (await sensors.isVisible()) await sensors.tap();
  fixtureTime = Date.now();
  await page.clock.setFixedTime(fixtureTime);
  send!(0.89, 108);
  const deck=page.locator('.readings .solar');
  const charge = page.locator('[data-path="electrical.batteries.house.capacity.stateOfCharge"] b');
  await expect(charge).toHaveText('89');
  const meter = page.getByRole('meter', {name:'House battery charge'});
  await expect(meter).toHaveAttribute('value', '89');
  if(await sensors.isVisible())await page.getByRole('button',{name:'Navigation',exact:true}).tap();
  await expect(deck.locator('.reading')).toHaveText('108W');
  await expect(deck).toContainText('2.50 kWh today');
  await deck.scrollIntoViewIfNeeded();
  await captureChart(page, 'solar-' + info.project.name);
  if(await sensors.isVisible())await sensors.tap();
  send!(1.1, 0);
  await expect(charge).toHaveText('—');
  await expect(meter).toHaveCount(0);
  await expect(deck.locator('b')).toHaveText('0');
});

test('show signed apparent wind angle relative to the bow', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  let send!: (value: number, direction?: number | null) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    send = (value, direction = Math.PI / 2) => socket.send(JSON.stringify({
      context: vessel,
      updates: [{ timestamp: new Date().toISOString(), values: [
        { path: 'environment.wind.angleApparent', value },
        { path: 'environment.wind.speedTrue', value: 9.26 },
        { path: 'environment.wind.directionTrue', value: direction },
      ] }],
    }));
    send(0);
  });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  const sensors = page.getByRole('button', { name: 'Sensors', exact: true });
  if (await sensors.isVisible()) await sensors.tap();
  const angle = page.locator('[data-path="environment.wind.angleApparent"] b');
  for (const [value, label] of [[0, '0°'], [Math.PI, '180°'], [4, '—'], [Math.PI / 3, '60° S'], [-Math.PI / 4, '45° P']] as const) {
    send(value);
    await expect(angle).toHaveText(label);
  }
  const windFrom = page.locator('[data-path="environment.wind.directionTrue"]');
  await expect(windFrom.getByRole('img', { name: /degrees true$/ })).toHaveAccessibleName('Wind from 90 degrees true');
  await expect(windFrom.locator('svg .speed')).toHaveText('18.0');
  send(-Math.PI / 4, null);
  await expect(windFrom.locator('b')).toHaveText('—');
  await expect(windFrom.getByRole('img', { name: /degrees true$/ })).toHaveCount(0);
  send(-Math.PI / 4, 2 * Math.PI);
  await expect(windFrom.getByRole('img', { name: /degrees true$/ })).toHaveAccessibleName('Wind from 0 degrees true');
  await windFrom.scrollIntoViewIfNeeded();
  await captureChart(page, 'wind-compass-' + info.project.name);
});

test('read reported solar array totals and controller yields on Energy', async ({ page }, info) => {
  await page.route('**/signalk/v1/api/vessels/self', route => {
    const timestamp = new Date(Date.now() - 1000).toISOString();
    const leaf = (value: number) => ({ value, timestamp });
    return route.fulfill({ json: { electrical: {
      venus: { totalPanelPower: leaf(108), totalPanelCurrent: leaf(4.5) },
      solar: { deck: { panelPower: leaf(40), yieldToday: leaf(4320000), yieldYesterday: leaf(0) } },
    } } });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Energy' });
  const array = panel.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Solar array' }) });
  await expect(array).toContainText('108 W · 4.5 A');
  await expect(panel.getByText('1.2 kWh', { exact: true })).toBeVisible();
  await expect(panel.getByText('0 kWh', { exact: true })).toBeVisible();
  await array.scrollIntoViewIfNeeded();
  await captureChart(page, 'solar-array-' + info.project.name);
});

test('show each instrument’s sample age and reported source', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const now = Date.now();
  await page.clock.setFixedTime(new Date(now));
  let send!: (age: number) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    send = age => socket.send(JSON.stringify({
      context: vessel, updates: [{
        timestamp: new Date(now - age * 1000).toISOString(),
        source: { label: 'Keel sounder' },
        values: [{ path: 'environment.depth.belowKeel', value: 6.4 }],
      }],
    }));
    send(11);
  });
  await page.goto('/');
  await showChartControls(page);
  const depth = page.locator('[data-path="environment.depth.belowKeel"]');
  const source = depth.locator('.source');
  await expect(source).toHaveText('Stale');
  send(4);
  await expect(source).toContainText('4 s ago');
  await source.click();
  await expect(depth.getByText('Keel sounder', { exact: true })).toBeVisible();
  send(0);
  await expect(source).toContainText('0 s ago');
  await expect(depth.locator('b')).toHaveText('6.4');
  await depth.scrollIntoViewIfNeeded();
  await captureChart(page, 'sample-age-' + info.project.name);
});

test('keep valid instrument updates when the stream includes malformed messages', async ({ page, request }) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  let invalidate!: () => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const timestamp = new Date().toISOString();
    for (const raw of ['{', 'null', JSON.stringify({ context: vessel, updates: {} })]) socket.send(raw);
    const depth = 'environment.depth.belowKeel';
    socket.send(JSON.stringify({ context: vessel, updates: [
      null, { timestamp, values: {} },
      { timestamp, values: [null, { path: depth, value: 6.4 }, { path: depth }] },
    ] }));
    invalidate = () => socket.send(JSON.stringify({ context: vessel, updates: [
      { timestamp, values: [{ path: depth, value: null }] },
    ] }));
  });
  await page.goto('/');
  await showChartControls(page);
  const depth = page.locator('[data-path="environment.depth.belowKeel"]');
  await expect(depth.locator('b')).toHaveText('6.4');
  invalidate();
  await expect(depth.locator('.source')).toHaveText('Unavailable');
  expect(errors).toEqual([]);
});

test('inspect watermaker and generator measurements on Vessel systems', async ({ page }, info) => {
  const leaf = (value: unknown) => ({ value, timestamp: new Date().toISOString() });
  await page.route('**/signalk/v1/api/vessels/self', route => route.fulfill({ json: {
    tanks: { freshWater: { watermaker: { state: leaf('stopped'), runTimeHours: leaf(2), totalProduced: leaf(200), session: leaf({ amountLitres: 35, complete: true, running: false }) } } },
    propulsion: { generator: { runTimeHours: leaf(3), fuelUsed: leaf(0), session: leaf({ amountLitres: 0, running: true }) } },
    electrical: { generator: { 0: { stateNumber: leaf(1) } }, switches: { bilgePump: { state: leaf(false) } } },
  } }));
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Vessel', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Vessel systems' });
  const reading = (label: string) => panel.getByRole('heading', { name: label, exact: true }).locator('..').locator('b');
  await expect(reading('Water produced')).toHaveText('200 L');
  await expect(reading('Watermaker session')).toHaveText('Completed · 35 L produced');
  await expect(reading('Generator session')).toHaveText('Running · 0 L fuel used');
  await expect(reading('Watermaker state')).toHaveText('stopped');
  await expect(reading('Watermaker runtime')).toHaveText('2 h');
  await expect(reading('Generator runtime')).toHaveText('3 h');
  await expect(reading('Generator fuel used')).toHaveText('0 L');
  await expect(reading('electrical / generator / 0 / stateNumber')).toHaveText('1');
  await expect(reading('electrical / switches / bilgePump / state')).toHaveText('Off');
  await reading('Water produced').scrollIntoViewIfNeeded();
  await captureChart(page, 'vessel-equipment-' + info.project.name);
  await panel.getByRole('tab', { name: 'Sensors' }).click();
  await panel.getByLabel('Find sensor').fill('watermaker.totalProduced');
  await expect(reading('tanks / freshWater / watermaker / totalProduced')).toHaveText('200 L');
});
