import { expect, test } from '@playwright/test';
import { arrivalDaylight } from '../src/arrival-daylight';
import { captureChart, waitForChart } from './capture';

test('calculate light at the destination across the date line and through polar seasons', () => {
  const time = Date.parse('2026-03-20T02:00:00Z');
  const day = arrivalDaylight(time, [179, 0]);
  expect(day.summary).toMatch(/^4 h/);
  expect(day.sunrise!.toISOString().slice(0, 10)).toBe('2026-03-19');
  expect(day.sunset!.getUTCHours()).toBe(6);
  expect(arrivalDaylight(day.sunset!.getTime() + 60000, [179, 0]).summary).toBe(
    'After sunset',
  );
  expect(
    arrivalDaylight(day.sunrise!.getTime() - 60000, [179, 0]).summary,
  ).toBe('Before sunrise');
  expect(
    arrivalDaylight(Date.parse('2026-06-21T12:00Z'), [15, 78]).summary,
  ).toBe('Polar day');
  expect(
    arrivalDaylight(Date.parse('2026-12-21T12:00Z'), [15, 78]).summary,
  ).toBe('Polar night');
});

test('show passage conditions independently at each leg arrival', async ({
  page,
  hasTouch,
}, info) => {
  await page.route('**/weather/wind/*.json', async (route) => {
    const grid = await (await route.fetch()).json();
    grid.values.fill(10);
    grid.north = Array(grid.values.length).fill(0);
    await route.fulfill({ json: grid });
  });
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.gust.bounds = [-79.90, 9.30, -79.82, 9.46];
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/gust/*.json', route =>
    route.fulfill({ json: { values: Array.from({ length: 320 }, (_, i) => i % 20 < 5 ? 15 : 25) } }),
  );
  const route = {
    name: 'Colón harbour approach',
    feature: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-79.9, 9.36],
          [-79.86, 9.4],
          [-79.82, 9.43],
        ],
      },
    },
  };
  await page.route('**/signalk/v2/api/resources/routes', (interception) =>
    interception.fulfill({ json: { test: route } }),
  );
  const mark = (name: string, coordinates: number[]) => ({
    name,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates },
    },
  });
  await page.route('**/signalk/v2/api/resources/waypoints', (route) =>
    route.fulfill({
      json: {
        harbour: mark('Harbour exit', [-79.9, 9.36]),
        channel: mark('Channel mark', [-79.86, 9.4]),
        nearby: mark('Fishing quay', [-79.8201, 9.43]),
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  const leg = panel.locator('article').first();
  await expect(leg).toContainText(
    /Wind \d+\.\d kn · Gust \d+\.\d kn · Waves \d+\.\d m/,
  );
  await expect(leg.getByRole('heading')).toHaveText(
    'Leg 1 · Harbour exit → Channel mark',
  );
  await expect(panel.locator('article').nth(1).getByRole('heading')).toHaveText(
    'Leg 2 · Channel mark → WP3',
  );
  await expect(leg).toContainText('Wind from 270° T');
  await leg.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-leg-names-' + info.project.name);
  const summary = panel.getByLabel('Selected passage summary');
  const values = summary.locator('dd');
  const distance = await values.nth(0).innerText();
  await expect(values.nth(1)).toHaveText(/min$/);
  const comparison = panel.getByRole('table', { name: 'Departure comparison' });
  await expect(comparison.getByRole('row')).toHaveCount(4);
  await expect(
    comparison.getByRole('cell', { name: /^\d+\.\d kn$/ }),
  ).toHaveCount(3);
  const eta = await leg.locator('p').first().innerText();
  const departure = panel.getByRole('combobox', {
    name: 'Departure',
    exact: true,
  });
  await departure.selectOption({ label: 'In 12 hours' });
  const overnight = comparison.getByRole('button', { name: 'In 12 hours' });
  await expect(overnight).toHaveAttribute('aria-pressed', 'true');
  const later = comparison.getByRole('button', { name: 'In 2 hours' });
  if (hasTouch) await later.tap();
  else await later.press('Enter');
  await expect(departure).toHaveValue('2');
  await expect(later).toHaveAttribute('aria-pressed', 'true');
  await expect(overnight).toHaveAttribute('aria-pressed', 'false');
  await later.scrollIntoViewIfNeeded();
  await captureChart(page, 'choose-departure-' + info.project.name);
  await expect(leg.locator('p').first()).not.toHaveText(eta);
  const selected = comparison.getByRole('row', { name: /^In 2 hours/ });
  await expect(values.nth(3)).toHaveText(
    await selected.getByRole('cell').first().innerText(),
  );
  await summary.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-summary-' + info.project.name);
  await expect(
    comparison.getByRole('columnheader', { name: 'Daylight left' }),
  ).toBeVisible();
  await expect(panel.getByLabel('Destination daylight')).toContainText(
    /sunset .* UTC/,
  );
  const peaks = panel.getByRole('table', {
    name: 'Peak conditions at leg arrivals',
  });
  const gustPeak = peaks.getByRole('row', { name: /^Gust/ });
  const gusts = (await panel.locator('article').allInnerTexts()).map((text) =>
    Number(text.match(/Gust (\d+\.\d) kn/)![1]),
  );
  const highestGust = Math.max(...gusts);
  await expect(gustPeak.getByRole('cell').first()).toHaveText(
    highestGust.toFixed(1) + ' kn',
  );
  const peakLeg = Number(await gustPeak.getByRole('cell').last().innerText());
  expect(gusts[peakLeg - 1]).toBe(highestGust);
  await peaks.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-peaks-' + info.project.name);
  await panel.getByLabel('Destination daylight').scrollIntoViewIfNeeded();
  await captureChart(page, 'arrival-daylight-' + info.project.name);
  await comparison.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-' + info.project.name);
  const profile = panel.getByRole('img', { name: /Forecast wind and gusts/ });
  await expect(profile.locator('circle')).toHaveCount(6);
  await expect(panel.getByText(/^At departure · Wind/)).toHaveText(/Wind \d+\.\d kn · Gust \d+\.\d kn/);
  await expect(panel.getByText(/^At departure · Wind/)).toContainText('Wind from 270° T');
  await expect(profile.locator('.wind circle').first()).toHaveAttribute('cx', '27');
  await expect(profile.locator('g line')).toHaveCount(4);
  await profile.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-wind-' + info.project.name);
  const reefingWind = panel.getByLabel('Reefing reference (kn)');
  const referenceLine = profile.locator('.reef-line');
  await expect(referenceLine).toHaveCount(0);
  await reefingWind.fill('25');
  await expect(panel.getByText('Reef at 25 kn', { exact: true })).toBeVisible();
  const comparisonText = panel.getByLabel('Reefing reference comparison');
  await expect(comparisonText).toHaveText(
    'First available sample at or above reference · leg 1 arrival · Channel mark · gust 25.0 kn',
  );
  await comparisonText.scrollIntoViewIfNeeded();
  await captureChart(page, 'first-reefing-sample-' + info.project.name);
  await reefingWind.fill('10');
  await expect(comparisonText).toContainText('departure · Harbour exit · wind 10.0 kn · gust 15.0 kn');
  await reefingWind.fill('25');
  const y = Number(await referenceLine.getAttribute('y1'));
  expect(y).toBeGreaterThanOrEqual(16);
  expect(y).toBeLessThan(91);
  await profile.scrollIntoViewIfNeeded();
  await captureChart(page, 'reefing-reference-' + info.project.name);
  await reefingWind.fill('75');
  await expect(referenceLine).toHaveAttribute('y1', '16');
  await expect(comparisonText).toContainText('below reference at all sampled points');
  await reefingWind.fill('0');
  await expect(referenceLine).toHaveCount(0);
  await expect(panel.getByText('Enter a wind speed greater than zero.')).toBeVisible();
  await reefingWind.fill('');
  await expect(panel.getByText('Enter a wind speed greater than zero.')).toHaveCount(0);
  await page.route('**/weather/manifest.json', async (interception) => {
    const manifest = await (await interception.fetch()).json();
    delete manifest.layers.gust;
    await interception.fulfill({ json: manifest });
  });
  await page.route('**/signalk/v2/api/resources/waypoints', (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  await expect(leg).toContainText(
    /Wind \d+\.\d kn · Gust — kn · Waves \d+\.\d m/,
  );
  await expect(leg.getByRole('heading')).toHaveText('Leg 1 · WP1 → WP2');
  await expect(gustPeak.getByRole('cell')).toHaveText(['—', '—']);
  await expect(profile.locator('circle')).toHaveCount(3);
  await reefingWind.fill('25');
  await expect(comparisonText).toContainText('Incomplete forecast coverage');
  await panel.getByLabel('Boat speed (kn)').fill('0.01');
  await expect(leg).toContainText('Wind — kn · Gust — kn · Waves — m');
  await expect(
    comparison.getByRole('cell', { name: '— kn', exact: true }),
  ).toHaveCount(3);
  await expect(leg).toContainText('ETA');
  await expect(profile.locator('circle')).toHaveCount(1);
  await expect(profile.locator('g line')).toHaveCount(0);
  await panel.getByLabel('Boat speed (kn)').fill('');
  await expect(values.nth(0)).toHaveText(distance);
  await expect(values.nth(1)).toHaveText('—');
  await expect(values.nth(3)).toHaveText('—');
});

test('keep a delayed activation reply attached to the requested route', async ({
  page,
}) => {
  const feature = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'LineString',
      coordinates: [
        [-79.9, 9.36],
        [-79.86, 9.4],
      ],
    },
  };
  await page.route('**/signalk/v2/api/resources/routes', (route) =>
    route.fulfill({
      json: {
        first: { name: 'Harbour approach', feature },
        second: { name: 'Return passage', feature },
      },
    }),
  );
  let release!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  const command =
    '**/signalk/v2/api/vessels/self/navigation/course/activeRoute';
  await page.route(command, async (route) => {
    await hold;
    await route.fulfill({ json: { state: 'COMPLETED' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const selector = page.getByRole('combobox', { name: 'Passage route' });
  await selector.selectOption('first');
  const activate = page.getByRole('button', { name: 'Activate route' });
  const sent = page.waitForRequest(command);
  await activate.click();
  expect((await sent).postDataJSON()).toEqual({
    href: '/resources/routes/first',
  });
  await selector.selectOption('second');
  release();
  await expect(activate).toBeEnabled();
  await expect(page.getByText('Route active', { exact: true })).toHaveCount(0);
});

test('advance the departure clock and load the next forecast only when an arrival crosses frames', async ({
  page,
}, info) => {
  const start = new Date('2026-12-10T12:00:00Z');
  await page.clock.install({ time: start });
  await page.route('**/signalk/v2/api/resources/routes', (route) =>
    route.fulfill({
      json: {
        clock: {
          name: 'Clock trial',
          feature: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [-79.9, 9.36],
                [-79.9, 9.361],
              ],
            },
          },
        },
      },
    }),
  );
  let frames = [0, 6];
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        source: 'Clock trial forecast',
        maxAgeMinutes: 10,
        layers: {
          wind: {
            bounds: [-81, 8, -79, 11],
            width: 2,
            height: 2,
            run: start.toISOString(),
            frames: frames.map((minute) => ({
              valid: new Date(start.getTime() + minute * 60000).toISOString(),
              url: 'clock-' + minute + '.json',
            })),
          },
        },
      },
    }),
  );
  const requested: number[] = [];
  await page.route('**/weather/clock-*.json', (route) => {
    const minute = Number(
      route
        .request()
        .url()
        .match(/clock-(\d+)/)![1],
    );
    requested.push(minute);
    return route.fulfill({
      json: { values: Array(4).fill(minute === 0 ? 0 : 14) },
    });
  });
  await page.goto('/');
  await waitForChart(page);
  await page.clock.pauseAt(new Date(start.getTime() + 45000));
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  const row = panel.getByRole('row', { name: /^Now / });
  await expect(row).toContainText('0.0 kn');
  await expect(panel.getByText(/Wind from/)).toHaveCount(0);
  await page.clock.fastForward(60000);
  await expect(row).toContainText('12:01');
  await expect(row).toContainText('0.0 kn');
  await page.clock.fastForward(180000);
  await expect(row).toContainText('12:04');
  await expect(row).toContainText('14.0 kn');
  await expect(panel.getByText(/Wind from/)).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await captureChart(page, 'departure-clock-' + info.project.name);
  await page.clock.fastForward(180000);
  await expect(row).toContainText('12:07');
  await expect(row).toContainText('— kn');
  expect(requested).toEqual([0, 6]);
  frames = [15, 21];
  await page.clock.fastForward(8 * 60000);
  await expect(row).toContainText('12:15');
  await expect(row).toContainText('14.0 kn');
  await expect(panel).toContainText('Stale run (wind)');
  expect(requested).toEqual([0, 6, 15]);
});

test('compare daylight without a forecast and recalculate when planned speed changes', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-03-20T16:00:00Z'));
  await page.route('**/signalk/v2/api/resources/routes', (route) =>
    route.fulfill({
      json: {
        harbour: {
          name: 'Equatorial harbour',
          feature: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [-0.1, 0],
                [0, 0],
              ],
            },
          },
        },
      },
    }),
  );
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const table = page.getByRole('table', { name: 'Departure comparison' });
  const now = table.getByRole('row', { name: /^Now/ });
  await expect(now).toContainText(/1 h \d+ min/);
  await expect(table.getByRole('row', { name: /^In 2 hours/ })).toContainText(
    'After sunset',
  );
  await expect(table.getByRole('row', { name: /^In 12 hours/ })).toContainText(
    'Before sunrise',
  );
  await page.getByLabel('Boat speed (kn)').fill('2');
  await expect(now).toContainText('After sunset');
  await expect(page.getByText('Forecast unavailable')).toBeVisible();
});

test('show fair and foul current for reciprocal legs and require a direction', async ({
  page,
}, info) => {
  const west = [-79.91, 9.36],
    east = [-79.88, 9.36];
  await page.route('**/signalk/v2/api/resources/routes', (route) =>
    route.fulfill({
      json: {
        test: {
          name: 'Harbour return',
          feature: {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [west, east, west] },
          },
        },
      },
    }),
  );
  let vector = true;
  await page.route('**/weather/current/*.json', async (route) => {
    const grid = await (await route.fetch()).json();
    const values = grid.values.map(() => 2);
    await route.fulfill({
      json: vector ? { values, north: values.map(() => 0) } : { values },
    });
  });
  const open = async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Passage', exact: true }).click();
  };
  await open();
  const legs = page
    .getByRole('complementary', { name: 'Passage planning' })
    .locator('article');
  await expect(legs.first()).toContainText('Current along leg · 2.0 kn fair');
  await expect(legs.last()).toContainText('Current along leg · 2.0 kn foul');
  const summary = page.getByText(
    /Strongest foul current · Leg 2 · 2.0 kn foul/,
  );
  await expect(summary).toBeVisible();
  await summary.scrollIntoViewIfNeeded();
  await captureChart(page, 'leg-current-' + info.project.name);
  vector = false;
  await open();
  await expect(legs.first()).toContainText(/Wind \d+\.\d kn/);
  await expect(legs.first()).toContainText('Current along leg · —');
  await expect(summary).toHaveCount(0);
});

test('edit a passage route while preserving unsaved work', async ({
  page,
}, info) => {
  await page.route('**/signalk/v2/api/resources/routes', (route) =>
    route.fulfill({
      json: {
        harbour: {
          name: 'Harbour approach',
          feature: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [-79.9, 9.36],
                [-79.86, 9.4],
              ],
            },
          },
        },
      },
    }),
  );
  const openPassage = async () => {
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Passage', exact: true }).click();
    await page.getByRole('button', { name: 'Edit route', exact: true }).click();
  };
  await page.goto('/');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const name = page.getByLabel('Route name', { exact: true });
  await name.fill('Unsaved draft');
  await openPassage();
  const dialog = page.getByRole('dialog', { name: 'Discard route edits' });
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(name).toHaveValue('Unsaved draft');
  await openPassage();
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await expect(name).toHaveValue('Harbour approach');
  await expect(page.getByLabel('Saved routes')).toHaveValue('harbour');
  await expect(page.getByRole('button', { name: /^WP 2/ })).toBeVisible();
  await captureChart(page, 'passage-edit-' + info.project.name);
  await name.fill('Revised approach');
  await expect(
    page.getByRole('button', { name: 'Review passage' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  await expect(
    page.getByText('Comparing the saved route. Plan has unsaved edits.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit route', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(name).toHaveValue('Revised approach');
});

test('require a new selection when the route under review was removed', async ({
  page,
}) => {
  const geometry = {
    type: 'LineString',
    coordinates: [
      [-79.9, 9.36],
      [-79.86, 9.4],
    ],
  };
  const route = (name: string) => ({
    name,
    feature: { type: 'Feature', properties: {}, geometry },
  });
  let removed = false;
  await page.route('**/signalk/v2/api/resources/routes', (req) =>
    req.fulfill({
      json: removed
        ? { first: route('Other route') }
        : { first: route('Other route'), second: route('Route to review') },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByLabel('Saved routes').selectOption('second');
  removed = true;
  await page.getByRole('button', { name: 'Review passage' }).click();
  const selector = page.getByLabel('Passage route');
  await expect(
    page.getByText('The selected route is no longer in the catalogue.'),
  ).toBeVisible();
  await expect(selector).toHaveValue('');
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toHaveCount(0);
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '0',
  );
  await selector.selectOption('first');
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toBeEnabled();
  await expect(
    page.getByText('The selected route is no longer in the catalogue.'),
  ).toHaveCount(0);
});

test('fit the selected passage geometry independently of the active course', async ({
  page,
}, info) => {
  const saved = (name: string, coordinates: number[][]) => ({
    name,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates },
    },
  });
  await page.route('**/signalk/v2/api/resources/routes', (req) =>
    req.fulfill({
      json: {
        harbour: saved('Harbour exit', [
          [-79.9, 9.36],
          [-79.86, 9.4],
        ]),
        distant: saved('Distant passage', [
          [10, 45],
          [10.1, 45.1],
          [10.2, 45.15],
          [10.3, 45.2],
        ]),
      },
    }),
  );
  await page.goto('/');
  const chart = page.locator('.chart');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  await expect(chart).toHaveAttribute('data-visible-route-points', '2');
  await page.getByLabel('Passage route').selectOption('distant');
  await expect(chart).toHaveAttribute('data-visible-route-points', '4');
  await page.getByLabel('Boat speed (kn)').fill('');
  await expect(chart).toHaveAttribute('data-visible-route-points', '4');
  await page.getByLabel('Boat speed (kn)').fill('6');
  await page.getByLabel('Passage route').selectOption('harbour');
  await expect(chart).toHaveAttribute('data-visible-route-points', '2');
  await captureChart(page, 'review-chart-' + info.project.name);
  await page.getByLabel('Passage route').selectOption('distant');
  await expect(chart).toHaveAttribute('data-visible-route-points', '4');
  const boat = page.getByLabel('Vessel position', { exact: true });
  await expect(boat).not.toBeInViewport();
  await page.getByRole('button', { name: 'Sail', exact: true }).click();
  await expect(boat).toBeInViewport();
});

test('disable activation of malformed routes and allow repairing short routes', async ({
  page,
}, info) => {
  const saved = (type: string, coordinates: number[][]) => ({
    name: type,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: { type, coordinates },
    },
  });
  await page.route('**/signalk/v2/api/resources/routes', (req) =>
    req.fulfill({
      json: {
        valid: saved('LineString', [
          [-79.9, 9.3],
          [-79.8, 9.4],
        ]),
        short: saved('LineString', [[-79.9, 9.3]]),
        invalid: saved('LineString', [
          [-79.9, 9.3],
          [185, 9.4],
        ]),
        polygon: saved('MultiPoint', [
          [-79.9, 9.3],
          [-79.8, 9.4],
        ]),
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const selector = page.getByLabel('Passage route');
  const activate = page.getByRole('button', { name: 'Activate route' });
  const edit = page.getByRole('button', { name: 'Edit route' });
  for (const id of ['polygon', 'invalid', 'short']) {
    await selector.selectOption(id);
    await expect(activate).toBeDisabled();
    await expect(page.locator('.chart')).toHaveAttribute(
      'data-visible-route-points',
      '0',
    );
    if (id !== 'short') await expect(edit).toBeDisabled();
  }
  await expect(
    page.getByText(/A passage needs two route points/),
  ).toBeVisible();
  await expect(edit).toBeEnabled();
  await captureChart(page, 'short-passage-' + info.project.name);
  await selector.selectOption('valid');
  await expect(activate).toBeEnabled();
  await selector.selectOption('short');
  await edit.click();
  await expect(page.getByLabel('Saved routes')).toHaveValue('short');
  await expect(page.getByRole('button', { name: /^WP 1/ })).toBeVisible();
});

test('stop a confirmed active route when its saved geometry is unusable', async ({
  page,
}, info) => {
  let active = true;
  let stops = 0;
  const route = {
    name: 'Incomplete approach',
    feature: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[-79.9, 9.3]] },
    },
  };
  await page.route('**/signalk/v2/api/resources/routes', (req) =>
    req.fulfill({ json: { incomplete: route } }),
  );
  await page.route('**/signalk/v2/api/resources/routes/incomplete', (req) =>
    req.fulfill({ json: route }),
  );
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (req) => {
      if (req.request().method() === 'DELETE') {
        stops++;
        active = false;
        return req.fulfill({ json: { state: 'COMPLETED' } });
      }
      return req.fulfill({
        json: active
          ? { activeRoute: { href: '/resources/routes/incomplete' } }
          : {},
      });
    },
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  await expect(
    panel.getByText(/A passage needs two route points/),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Stop following route' }).click();
  await panel.getByRole('button', { name: 'Keep following' }).click();
  expect(stops).toBe(0);
  await panel.getByRole('button', { name: 'Stop following route' }).click();
  const confirm = panel.getByRole('button', { name: 'Confirm stop route' });
  active = false;
  const cancelled = panel.getByText('Stop cancelled. The selected route is no longer confirmed as active.');
  await expect(cancelled).toBeVisible({ timeout: 15000 });
  await cancelled.scrollIntoViewIfNeeded();
  await captureChart(page, 'route-stop-cancelled-' + info.project.name);
  active = true;
  const stop = panel.getByRole('button', { name: 'Stop following route' });
  await expect(stop).toBeVisible({ timeout: 15000 });
  await expect(confirm).toHaveCount(0);
  expect(stops).toBe(0);
  await stop.click();
  await confirm.scrollIntoViewIfNeeded();
  await captureChart(page, 'incomplete-active-route-' + info.project.name);
  await confirm.click();
  await expect(panel.getByText('Route stopped', { exact: true })).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'Activate route' }),
  ).toBeDisabled({ timeout: 12000 });
  expect(stops).toBe(1);
});
