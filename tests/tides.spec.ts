import { expect, test } from '@playwright/test';
import { increasingTimeline, lowestTideTomorrow, predictedRange, tideAt } from '../src/tides';
import { nightSpans } from '../src/night-spans';
import { captureChart, showChartControls } from './capture';

test('clip overnight shading to the tide window including polar day and night', () => {
  const midnight = Date.UTC(2026, 11, 10);
  const end = midnight + 86400000;
  const spans = nightSpans(midnight, end, 0, 0);
  expect(spans).toHaveLength(2);
  expect(spans[0].start).toBe(midnight);
  expect(spans[0].end).toBeLessThan(midnight + 12 * 3600000);
  expect(spans[1].start).toBeGreaterThan(midnight + 12 * 3600000);
  expect(spans[1].end).toBe(end);
  expect(nightSpans(midnight, end, 80, 0)).toEqual([{start: midnight, end}]);
  expect(nightSpans(midnight, end, -80, 0)).toEqual([]);
});

test('interpolate metres above datum only within continuous station coverage', () => {
  const point = (minute: number, level: number) => ({
    time: new Date(minute * 60000).toISOString(),
    level,
  });
  const levels = [point(0, -0.4), point(30, 0.2), point(120, 0.9)];
  expect(increasingTimeline(levels)).toBe(true);
  expect(increasingTimeline([levels[0], levels[0]])).toBe(false);
  expect(increasingTimeline([...levels].reverse())).toBe(false);
  expect(tideAt(levels, 15 * 60000)?.height).toBeCloseTo(-0.1);
  expect(tideAt(levels, 15 * 60000)?.rate).toBeCloseTo(1.2);
  expect(tideAt(levels, 120 * 60000)).toEqual({ height: 0.9, rate: undefined });
  for (const minute of [-1, 60, 121])
    expect(tideAt(levels, minute * 60000)).toBeUndefined();
});

test('choose the lowest reported low inside the next UTC day at year end', () => {
  const now = Date.parse('2026-12-31T19:30:00Z');
  const events = [
    { time: '2026-12-31T23:59:00Z', level: -2, high: false },
    { time: '2027-01-01T00:00:00Z', level: -0.4, high: false },
    { time: '2027-01-01T05:00:00Z', level: 3, high: true },
    { time: '2027-01-01T13:00:00Z', level: -0.6, high: false },
    { time: '2027-01-02T00:00:00Z', level: -1.2, high: false },
  ];
  const dayStart = Date.parse('2027-01-01T00:00:00Z');
  expect(predictedRange(events, dayStart)).toBe(3.6);
  expect(predictedRange(events.slice(3), dayStart)).toBeUndefined();
  expect(lowestTideTomorrow(events, now)).toEqual(events[3]);
  expect(lowestTideTomorrow(events.slice(0, 2), now)).toEqual(events[1]);
  expect(
    lowestTideTomorrow([events[0], events[2], events[4]], now),
  ).toBeUndefined();
});

test('derive next-low keel clearance and withhold it when the sounder is unavailable', async ({
  page,
}, info) => {
  const station = {
    name: 'Colón test station',
    id: 'bench/colon',
    latitude: 9.36,
    longitude: -79.9,
    attribution: 'Simulated station prediction',
  };
  const now = Date.now();
  const level = (minutes: number, level: number) => ({
    time: new Date(now + minutes * 60000).toISOString(),
    level,
  });
  const tomorrow = new Date(now);
  tomorrow.setUTCHours(36, 0, 0, 0);
  const timeline = [
    level(-30, 1.5),
    level(30, 2.5),
    level(90, 2.8),
    level(150, 2),
    level(210, 1.1),
    level(270, 0.5),
  ];
  await page.route('**/tides/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const base = { station, datum: 'Chart datum', units: 'meters' };
    return route.fulfill({
      json: path.endsWith('/timeline')
        ? { ...base, timeline }
        : path.endsWith('/extremes')
          ? {
              ...base,
              extremes: [
                { time: tomorrow.toISOString(), level: -0.1, low: true },
                { ...timeline[5], low: true },
                { ...timeline[2], high: true },
              ],
            }
          : [station],
    });
  });
  let missing = false;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const server = route.connectToServer();
    server.onMessage((message) => {
      if (!missing || typeof message !== 'string') return route.send(message);
      const delta = JSON.parse(message);
      for (const update of delta.updates ?? [])
        for (const item of update.values ?? [])
          if (item.path === 'environment.depth.belowKeel') item.value = null;
      route.send(JSON.stringify(delta));
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Tides', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Tide predictions' });
  await expect(panel).toContainText('Height now · 2.00 m');
  await expect(panel).toContainText('Rising · 1.00 m/h');
  await expect(panel).toContainText('Estimated at next low · 6.7 m');
  await expect(panel).toContainText('Next high ·');
  await expect(panel).toContainText(
    'Estimated at tomorrow’s lowest tide · 6.1 m',
  );
  await panel
    .getByText('Estimated at tomorrow’s lowest tide', { exact: false })
    .first()
    .scrollIntoViewIfNeeded();
  await captureChart(page, 'tides-' + info.project.name);
  missing = true;
  await expect(panel).toContainText('Awaiting sounder');
  await expect(panel).not.toContainText('Estimated at next low');
  await expect(panel).not.toContainText('Estimated at tomorrow’s lowest tide');
  await expect(
    panel.getByRole('img', { name: 'Predicted tide heights' }),
  ).toBeVisible();
});

test('bench station serves an ordered tide curve and matching extremes', async ({
  request,
}) => {
  const stations = await (await request.get('/weather/tides/stations')).json();
  expect(stations[0].name).toContain('simulated');
  const path = '/weather/tides/stations/' + stations[0].id;
  const start = Date.UTC(2026, 11, 10);
  const params = {
    start: new Date(start).toISOString(),
    end: new Date(start + 86400000).toISOString(),
    units: 'meters',
  };
  const curve = await (
    await request.get(path + '/timeline', { params })
  ).json();
  const events = await (
    await request.get(path + '/extremes', { params })
  ).json();
  expect(increasingTimeline(curve.timeline)).toBe(true);
  expect(curve.datum).toBe(events.datum);
  expect(events.extremes).toHaveLength(5);
  for (const event of events.extremes)
    expect(tideAt(curve.timeline, Date.parse(event.time))?.height).toBeCloseTo(
      event.level,
    );
  expect(
    (
      await request.get(path + '/timeline', {
        params: { ...params, units: 'feet' },
      })
    ).status(),
  ).toBe(400);
});

test('choose a nearby tide station, retry a failed prediction and retain the choice across pages', async ({
  page,
  request,
}, info) => {
  let failList = true;
  let failPort = true;
  await page.route('**/tides/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(
      url.pathname.indexOf('/tides/') + '/tides/'.length,
    );
    if (path === 'stations' && failList) return route.fulfill({ status: 503 });
    if (path.includes('portobelo') && failPort)
      return route.fulfill({ status: 503 });
    const response = await request.get('/weather/tides/' + path + url.search);
    if (path === 'stations') {
      const stations = await response.json();
      return route.fulfill({ json: stations.reverse() });
    }
    return route.fulfill({ response });
  });
  await page.goto('/');
  async function open(name: string) {
    await showChartControls(page);
    if (['Weather','Chart'].includes(name)) return page.getByRole('button', { name: 'Open '+name, exact: true }).click();
    await page.getByRole('button', { name: 'More', exact:true }).click();
    await page.getByRole('button', { name, exact: true }).click();
  }
  await open('Tides');
  const panel = page.getByRole('complementary', { name: 'Tide predictions' });
  await expect(panel).toContainText('Tide stations unavailable');
  failList = false;
  await panel.getByRole('button', { name: 'Retry station search' }).click();
  const picker = panel.getByRole('combobox', { name: 'Tide station' });
  await expect(picker).toHaveValue('bench/colon');
  await expect(picker.locator('option').first()).toContainText(/Colón.*nm/);
  const curve = panel.getByRole('img', { name: 'Predicted tide heights' });
  await expect(curve).toBeVisible();
  await expect(panel).toContainText(/Predicted range today \(UTC\) · \d+\.\d{2} m/);
  await captureChart(page, 'daily-tide-range-' + info.project.name);
  const original = await curve.locator('path').getAttribute('d');
  await picker.selectOption('bench/portobelo');
  await expect(panel).toContainText('Tide predictions unavailable');
  await expect(curve).toHaveCount(0);
  failPort = false;
  await panel.getByRole('button', { name: 'Retry predictions' }).click();
  await expect(curve).toBeVisible();
  await expect(curve.locator('path')).not.toHaveAttribute('d', original!);
  await open('Chart');
  await open('Tides');
  await expect(picker).toHaveValue('bench/portobelo');
  await expect(curve).toBeVisible();
  await panel.getByRole('button', { name: 'Locate station' }).click();
  const marker = page.getByRole('img', {
    name: 'Tide station: Portobelo · simulated station',
  });
  await expect(marker).toBeInViewport();
  await captureChart(page, 'tide-station-' + info.project.name);
  const scrubber = panel.getByRole('slider', { name: 'Inspect tide time' });
  const high = panel.getByRole('button', { name: /^High ·/ }).first();
  await high.click();
  await expect(high).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('[aria-live="polite"]')).toContainText('High ·');
  await expect(curve.locator('title').first()).toContainText('UTC');
  await curve.scrollIntoViewIfNeeded();
  await expect(curve.locator('rect').first()).toBeVisible();
  await expect(panel.getByRole('button', {name: /UTC · Night/}).first()).toBeAttached();
  await captureChart(page, 'station-night-' + info.project.name);
  await panel.getByRole('button', {name: 'Back to now'}).click();
  await expect(high).toHaveAttribute('aria-pressed', 'false');
  await scrubber.fill('360');
  await expect(panel.locator('[aria-live="polite"]')).toContainText(
    'm above Simulated chart datum',
  );
  await scrubber.scrollIntoViewIfNeeded();
  await captureChart(page, 'portobelo-prediction-' + info.project.name);
  await open('Chart');
  await expect(marker).toHaveCount(0);
});

test('search from the new vessel position and clear predictions after leaving the station area', async ({
  page,
  request,
}) => {
  let moved = false;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => {
      if (!moved || typeof message !== 'string') return route.send(message);
      const delta = JSON.parse(message);
      for (const update of delta.updates ?? []) {
        for (const entry of update.values ?? []) {
          if (entry.path === 'navigation.position')
            entry.value = { longitude: -75, latitude: 11 };
        }
      }
      route.send(JSON.stringify(delta));
    });
  });
  const searches: number[] = [];
  await page.route('**/tides/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(url.pathname.indexOf('/tides/'));
    if (path.endsWith('/stations'))
      searches.push(Number(url.searchParams.get('longitude')));
    await route.fulfill({
      response: await request.get('/weather' + path + url.search),
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Tides', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Tide predictions' });
  await expect(
    panel.getByRole('img', { name: 'Predicted tide heights' }),
  ).toBeVisible();
  moved = true;
  await expect(panel.getByText('No nearby tide station')).toBeVisible();
  await expect(panel.getByRole('combobox')).toHaveCount(0);
  await expect(
    panel.getByRole('img', { name: 'Predicted tide heights' }),
  ).toHaveCount(0);
  await expect(panel).not.toContainText('Estimated at next low');
  expect(searches.at(-1)).toBe(-75);
});

test('inspect a predicted height, cross a coverage gap and return to the current tide', async ({
  page,
}, info) => {
  const start = Math.floor(Date.now() / 60000) * 60000 - 15 * 60000;
  const timeline = [0, 30, 150].map((m, i) => ({
    time: new Date(start + m * 60000).toISOString(),
    level: i,
  }));
  const station = {
    id: 'bench/colon',
    name: 'Colón trial',
    longitude: -79.9,
    latitude: 9.36,
  };
  await page.route('**/tides/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const base = { station, units: 'meters', datum: 'Chart datum' };
    return route.fulfill({
      json: path.endsWith('/timeline')
        ? { ...base, timeline }
        : path.endsWith('/extremes')
          ? { ...base, extremes: [] }
          : [station],
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Tides', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Tide predictions' });
  const slider = panel.getByRole('slider', { name: 'Inspect tide time' });
  const dot = panel
    .getByRole('img', { name: 'Predicted tide heights' })
    .locator('circle');
  await slider.fill('24');
  await expect(panel).toContainText('0.80 m above Chart datum');
  await expect(dot).toHaveCount(1);
  await slider.scrollIntoViewIfNeeded();
  await captureChart(page, 'tide-time-' + info.project.name);
  const box = await slider.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width * 0.6;
  const y = box!.y + box!.height / 2;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(panel).toContainText('No prediction for this time');
  await expect(dot).toHaveCount(0);
  await slider.press('End');
  await expect(panel).toContainText('2.00 m above Chart datum');
  await panel.getByRole('button', { name: 'Back to now' }).click();
  await expect(panel.getByRole('button', { name: 'Back to now' })).toHaveCount(
    0,
  );
  await expect(dot).toHaveCount(1);
  await expect(panel).toContainText('Height now');
});
