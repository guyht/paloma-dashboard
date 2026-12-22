import {chooseRoute} from './route-picker';
import { drag } from './drag';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { captureChart, fixedTraffic, showChartControls, waitForChart } from './capture';
test('plot, edit and reload a route and waypoint via Signal K', async ({
  page,
  request,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  const name = 'Passage ' + info.project.name;
  await page.getByLabel('Route name', { exact: true }).fill(name);
  const routeDetails = page.getByRole('button', { name: 'Route details', exact: true });
  await page.getByRole('button', { name: 'Edit on chart', exact: true }).click();
  await expect(routeDetails).toBeVisible();
  const chart = page.locator('.canvas');
  async function plot(x: number, y: number) {
    const box = (await chart.boundingBox())!;
    await chart.click({ position: { x: box.width * x, y: box.height * y } });
  }
  await plot(0.3, 0.4);
  await plot(0.55, 0.3);
  await plot(0.68, 0.28);
  await routeDetails.click();
  await page.getByText(/Point options/).click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await page.getByRole('button', { name: 'Place on chart', exact: true }).click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  await plot(0.04, 0.5);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await routeDetails.click();
  await page.getByRole('button', { name: /WP 2/ }).click();
  await page.getByText('Keep as saved waypoint').click();
  await page.getByLabel('Waypoint name').fill('Approach ' + info.project.name);
  await page
    .getByRole('button', { name: 'Save waypoint', exact: true })
    .click();
  await expect(page.getByText('Waypoint saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save route', exact: true }).click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  const catalog = await (
    await request.get('/signalk/v2/api/resources/routes')
  ).json();
  const id = Object.keys(catalog).find((key) => catalog[key].name === name)!;
  expect(catalog[id].feature.geometry.coordinates).toHaveLength(3);
  await page.reload();
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await chooseRoute(page,id);
  await expect(page.getByRole('button', { name: /WP 3/ })).toBeVisible();
  await page.getByRole('button', { name: 'Edit on chart', exact: true }).click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  await routeDetails.click();
  await expect(page.getByRole('button', { name: /^WP 2/ })).toContainText(
    'Approach ' + info.project.name,
  );
  await page.getByRole('button', { name: /^WP 2/ }).scrollIntoViewIfNeeded();
  await captureChart(page, 'named-route-point-' + info.project.name);
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await expect(redo).toBeDisabled();
  const lastPoint = page.getByRole('button', { name: /WP 3/ });
  const lastLeg = await lastPoint.locator('span').innerText();
  await page.getByText('Route options',{exact:true}).click();
  await page.getByRole('button', { name: 'Reverse', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(lastPoint.locator('span')).toHaveText(lastLeg);
  await redo.click();
  const exportButton = page.getByRole('button', { name: 'Export route GPX' });
  await page.getByLabel('Route name', { exact: true }).fill('Pilot & Harbour');
  const download = page.waitForEvent('download');
  await exportButton.click();
  const xml = await readFile((await (await download).path())!, 'utf8');
  const exported = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    return {
      name: doc.querySelector('rte > name')?.textContent,
      points: Array.from(doc.querySelectorAll('rtept'), (p) => [
        Number(p.getAttribute('lon')), Number(p.getAttribute('lat')),
      ]),
      names: Array.from(doc.querySelectorAll('rtept > name'), (n) => n.textContent),
    };
  }, xml);
  expect(exported.name).toBe('Pilot & Harbour');
  expect(exported.points).toEqual([...catalog[id].feature.geometry.coordinates].reverse());
  expect(exported.names[1]).toContain('Approach ' + info.project.name);
  await captureChart(page, 'export-route-' + info.project.name);
  await page.getByLabel('Route name', { exact: true }).fill('Changed draft');
  await page
    .getByRole('button', { name: 'Discard edits', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Discard route edits' });
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    'Changed draft',
  );
  await page.getByRole('button',{name:'New route',exact:true}).click();
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    'New route',
  );
  await expect(lastPoint).toHaveCount(0);
  await chooseRoute(page,id);
  await expect(lastPoint.locator('span')).toHaveText(lastLeg);
  await lastPoint.click();
  await page.getByRole('button', { name: 'Remove point' }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const speedInput = page.getByLabel('Planning speed (kn)');
  await speedInput.fill('7.5');
  const legNm = Number.parseFloat(lastLeg);
  await expect(lastPoint).toContainText(/\d+ min/);
  const minutes = Number((await lastPoint.innerText()).match(/(\d+) min/)![1]);
  expect(Math.abs(minutes - legNm / 7.5 * 60)).toBeLessThan(0.55);
  await speedInput.fill('');
  await expect(lastPoint).not.toContainText('min');
  await speedInput.fill('7.5');
  await expect(page.getByText(/3 points · \d+ min/)).toBeVisible();
  await lastPoint.scrollIntoViewIfNeeded();
  await captureChart(page, 'plan-' + info.project.name);
  await page.getByRole('button', { name: 'Review passage' }).click();
  await expect(page.locator('[data-review-id]')).toHaveAttribute('data-review-id',id);
  await captureChart(page, 'review-route-' + info.project.name);
  await expect(page.getByLabel('Boat speed (kn)')).toHaveValue('7.5');
});

test('tap a plotted leg to insert a point and clear redo after a different edit', async ({
  page,
}) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await page.getByRole('button',{name:'New route',exact:true}).click();
  await page.getByRole('button',{name:'Edit on chart',exact:true}).click();
  const routeDetails = page.getByRole('button',{name:'Route details',exact:true});
  await expect(routeDetails).toBeVisible();
  const chart = page.locator('.canvas');
  const tap = async (x: number, y: number) => {
    const box = (await chart.boundingBox())!;
    await chart.click({ position: { x: box.width * x, y: box.height * y } });
  };
  await tap(0.22, 0.4);
  await tap(0.72, 0.4);
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '2',
  );
  await tap(0.39, 0.4);
  await routeDetails.click();
  const inserted = page.getByRole('button', { name: /WP 2/ });
  await expect(inserted).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /WP 3/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await expect(redo).toBeEnabled();
  await page.getByRole('button',{name:'Edit on chart',exact:true}).click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '2',
  );
  await tap(0.63, 0.65);
  await expect(redo).toBeDisabled();
  await routeDetails.click();
  await expect(page.getByRole('button', { name: /WP 3/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('recover a draft after refresh and clear it on discard', async ({
  page,
}, info) => {
  await page.goto('/');
  const plan = page.getByRole('button', { name: 'Open Routes', exact: true });
  const name = page.getByLabel('Route name', { exact: true });
  await showChartControls(page);
  await plan.click();
  await waitForChart(page);
  await name.fill('Harbour approach');
  await page.getByRole('button', { name: 'Edit on chart', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Route details', exact: true }),
  ).toBeVisible();
  const chart = page.locator('.canvas');
  const bounds = (await chart.boundingBox())!;
  for (const x of [0.25, 0.65]) {
    await chart.click({
      position: { x: bounds.width * x, y: bounds.height * 0.4 },
    });
  }
  await page.reload();
  await showChartControls(page);
  await plan.click();
  await expect(name).toHaveValue('Harbour approach');
  await expect(page.getByText(/Draft recovered in this tab/)).toBeVisible();
  await expect(page.getByRole('button', { name: /WP 2/ })).toBeVisible();
  await captureChart(page, 'recovered-' + info.project.name);
  await page.getByRole('button', { name: 'Discard edits' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page.reload();
  await showChartControls(page);
  await plan.click();
  await expect(name).toHaveValue('New route');
  await expect(page.getByRole('button', { name: /WP 2/ })).toHaveCount(0);
});

test('reorder route stops, undo, redo and reload the saved sailing order', async ({
  page,
  request,
}, info) => {
  const id = randomUUID();
  const url = '/signalk/v2/api/resources/routes/' + id;
  const first = [-79.94, 9.37],
    second = [-79.91, 9.4],
    third = [-79.88, 9.38];
  const seed = await request.put(url, {
    data: {
      name: 'Harbour departure',
      feature: {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: [first, second, third] },
      },
    },
  });
  expect(seed.ok()).toBeTruthy();
  await page.goto('/');
  const plan = page.getByRole('button', { name: 'Open Routes', exact: true });
  await showChartControls(page);
  await plan.click();
  await chooseRoute(page,id);
  const lastPoint = page.getByRole('button', { name: /WP 3/ });
  const lastLeg = await lastPoint.locator('span').innerText();
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await page.getByRole('button', { name: 'Fit route', exact: true }).click();
  await page.getByRole('button', { name: 'Route details', exact: true }).click();
  const earlier = page.getByRole('button', { name: 'Earlier in route' });
  const later = page.getByRole('button', { name: 'Later in route' });
  await lastPoint.click();
  await expect(later).toBeDisabled();
  if (info.project.use.hasTouch) await earlier.tap();
  else await earlier.click();
  await expect(page.getByRole('button', { name: /WP 2/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await earlier.click();
  await expect(earlier).toBeDisabled();
  const firstStopOrderLeg = await lastPoint.locator('span').innerText();
  await later.click();
  const reorderedLeg = await lastPoint.locator('span').innerText();
  expect(reorderedLeg).not.toBe(lastLeg);
  expect(reorderedLeg).not.toBe(firstStopOrderLeg);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(lastPoint.locator('span')).toHaveText(firstStopOrderLeg);
  await redo.click();
  await expect(lastPoint.locator('span')).toHaveText(reorderedLeg);
  await page.getByRole('button', { name: /WP 2/ }).click();
  await earlier.scrollIntoViewIfNeeded();
  await captureChart(page, 'reordered-' + info.project.name);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().endsWith('/routes/' + id),
  );
  await page.getByRole('button', { name: 'Save route', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  const reordered = await (await request.get(url)).json();
  expect(reordered.feature.geometry.coordinates).toEqual([
    first,
    third,
    second,
  ]);
  await page.reload();
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await chooseRoute(page,id);
  await expect(lastPoint.locator('span')).toHaveText(reorderedLeg);
});

test('snap a route stop to a charted saved waypoint, cancel and undo placement', async ({
  page,
  request,
}, info) => {
  const id = randomUUID(),
    markId = randomUUID(),
    aliasId = randomUUID();
  const base = '/signalk/v2/api/resources/';
  const stops = [
    [-79.94, 9.37],
    [-79.91, 9.4],
    [-79.88, 9.38],
  ];
  const mark = [-79.91642, 9.38571];
  const markName = 'Pilot station ' + info.project.name;
  for (const [url, name, type, coordinates] of [
    ['routes/' + id, 'Bay approach', 'LineString', stops],
    ['waypoints/' + markId, markName, 'Point', mark],
    ['waypoints/' + aliasId, 'Pilot boarding', 'Point', mark],
  ]) {
    expect(
      (
        await request.put(base + url, {
          data: {
            name,
            feature: {
              type: 'Feature',
              properties: {},
              geometry: { type, coordinates },
            },
          },
        })
      ).ok(),
    ).toBeTruthy();
  }
  await page.route('**/resources/waypoints', async (route) => {
    const response = await route.fetch();
    const saved = await response.json();
    await route.fulfill({ json: { ...saved, incomplete: { name: 'Unlocated mark' } } });
  });
  await page.goto('/');
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await showChartControls(page);
  await button('Open Routes').click();
  await chooseRoute(page,id);
  await button('Fit route').click();
  await button('Route details').click();
  const second = page.getByRole('button', { name: /WP 2/ });
  const leg = await second.locator('span').innerText();
  await second.click();
  await button('Move').click();
  await button('Place on chart').click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  const pin = page.getByRole('button', { name: /^Snap to .*Pilot station/ });
  await expect(pin).toHaveAccessibleName(/Pilot boarding/);
  await expect(pin).toBeInViewport();
  await button('Cancel placement').click();
  await expect(pin).toHaveCount(0);
  await expect(button('Undo')).toBeDisabled();
  await button('Route details').click();
  if (!(await button('Insert after').isVisible()))
    await page.getByText(/Point options/).click();
  await button('Insert after').click();
  const picker = page.getByLabel('Insert saved waypoint');
  await expect(picker.getByRole('option', { name: 'Unlocated mark · position unavailable' })).toBeDisabled();
  await picker.selectOption(markId);
  await expect(page.getByRole('button', { name: /WP 4/ })).toBeVisible();
  await button('Undo').click();
  await expect(page.getByRole('button', { name: /WP 4/ })).toHaveCount(0);
  await second.click();
  await button('Move').click();
  await page.getByLabel('Move to saved waypoint').scrollIntoViewIfNeeded();
  await button('Place on chart').click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  await expect(pin).toHaveCount(1);
  await captureChart(page, 'snap-' + info.project.name);
  if (info.project.use.hasTouch) await pin.tap();
  else await pin.click();
  await expect(pin).toHaveCount(0);
  await expect(page.getByLabel('Selected route point')).toContainText('Pilot station');
  await button('Route details').click();
  await expect(second.locator('span')).not.toHaveText(leg);
  await button('Undo').click();
  await expect(second.locator('span')).toHaveText(leg);
  await button('Redo').click();
  await button('Save route').click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  expect(
    (await (await request.get(base + 'routes/' + id)).json()).feature.geometry
      .coordinates,
  ).toEqual([stops[0], mark, stops[2]]);
  for (const key of [markId, aliasId])
    expect((await request.delete(base + 'waypoints/' + key)).ok()).toBeTruthy();
});

test('select the nearest plotted waypoint before moving it', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await waitForChart(page);
  // Clear saved route flags before placing points at specific screen positions.
  await page.getByRole('button', { name: 'New route', exact: true }).click();
  await expect(page.locator('.pins .flag')).toHaveCount(0);
  const editOnChart = page.getByRole('button', { name: 'Edit on chart', exact: true });
  const routeDetails = page.getByRole('button', { name: 'Route details', exact: true });
  await editOnChart.click();
  await expect(routeDetails).toBeVisible();
  const chart = page.locator('.canvas');
  const box = (await chart.boundingBox())!;
  const touch = !!info.project.use.hasTouch;
  const pick = (x: number, y: number) =>
    touch
      ? chart.tap({ position: { x, y } })
      : chart.click({ position: { x, y } });
  const x = Math.round(box.width * 0.38),
    y = Math.round(box.height * 0.52);
  await pick(x, y);
  await pick(x + 34, y);
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '2',
  );
  await routeDetails.click();
  const first = page.getByRole('button', { name: /^WP 1/ });
  const second = page.getByRole('button', { name: /^WP 2/ });
  const previousLeg = await second.textContent();
  await editOnChart.click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '2',
  );
  const pin1 = page.getByRole('button', { name: 'Route point 1', exact: true });
  const pinBox = (await pin1.boundingBox())!;
  const pinX = pinBox.x + pinBox.width / 2,
    pinY = pinBox.y + pinBox.height / 2;
  // Hit-test the actual overlay instead of requiring the canvas under it to receive the tap.
  if (touch) await page.touchscreen.tap(pinX, pinY);
  else await page.mouse.click(pinX, pinY);
  const pointActions = page.getByRole('dialog', { name: 'Route point actions' });
  await expect(pointActions).toContainText('WP 1');
  await page.keyboard.press('Escape');
  await expect(pointActions).toHaveCount(0);
  const label = page.getByLabel('Selected route point', { exact: true });
  await expect(label).toHaveText('WP 1 · Start');
  await page.getByRole('button', {name: 'Route point 1', exact:true}).click({button:'right'});
  await pointActions.getByRole('button', { name: 'Move point', exact: true }).click();
  const moved = (await chart.boundingBox())!;
  const moveTo = {
    x: Math.round(moved.width * 0.5),
    y: Math.round(moved.height * 0.72),
  };
  if (touch) await chart.tap({ position: moveTo });
  else await chart.click({ position: moveTo });
  await routeDetails.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^WP 3/ })).toHaveCount(0);
  await expect(second).not.toHaveText(previousLeg!);
  await first.scrollIntoViewIfNeeded();
  await captureChart(page, 'move-waypoint-' + info.project.name);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(second).toHaveText(previousLeg!);
  await expect(label).toHaveCount(0);
  await second.click();
  const length = (await second.locator('span').innerText()).split(' · ')[0];
  await editOnChart.click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '2',
  );
  await expect(label).toContainText('WP 2 · ' + length);
  await expect(label).toHaveText(/ · [0-9]{3}° T$/);
  await expect(label).toBeInViewport();
  await captureChart(page, 'selected-route-point-' + info.project.name);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(label).toHaveCount(0);
});

test('insert on the closest leg of a crossing route', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  const chart = page.locator('.chart');
  await waitForChart(page);
  // Clear saved route flags before placing points at specific screen positions.
  await page.getByRole('button', { name: 'New route', exact: true }).click();
  await expect(page.locator('.pins .flag')).toHaveCount(0);
  const editOnChart = page.getByRole('button', { name: 'Edit on chart', exact: true });
  const routeDetails = page.getByRole('button', { name: 'Route details', exact: true });
  await editOnChart.click();
  await expect(routeDetails).toBeVisible();
  const canvas = page.locator('.canvas');
  async function tap(dx: number, dy: number) {
    const box = (await canvas.boundingBox())!;
    const position = {
      x: Math.round(box.width / 2) + dx,
      y: Math.round(box.height / 2) + dy,
    };
    if (info.project.use.hasTouch) await canvas.tap({ position });
    else await canvas.click({ position });
  }
  const points = [
    [-68, -58],
    [68, 58],
    [-68, 58],
    [68, -58],
  ];
  for (const [i, [x, y]] of points.entries()) {
    await tap(x, y);
    await expect(chart).toHaveAttribute(
      'data-visible-route-points',
      String(i + 1),
    );
  }
  await tap(4, 3);
  await routeDetails.click();
  await expect(page.getByRole('button', { name: /^WP 2 / })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: /^WP 5 / })).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await editOnChart.click();
  await expect(chart).toHaveAttribute('data-visible-route-points', '4');
  await tap(4, -3);
  await routeDetails.click();
  const inserted = page.getByRole('button', { name: /^WP 4 / });
  await expect(inserted).toHaveAttribute('aria-pressed', 'true');
  await inserted.scrollIntoViewIfNeeded();
  await captureChart(page, 'crossing-route-' + info.project.name);
});

test.describe('catalogue failure', () => {
test.use({serviceWorkers:'block'});
test('confirmed saves stay available when catalogue reads fail', async ({
  page,
  request,
}, info) => {
  const name = 'Breakwater ' + randomUUID();
  const catalogue = /\/resources\/(routes|waypoints)$/;
  await page.route(catalogue, (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await waitForChart(page);
  await page.getByRole('button', { name: 'Edit on chart', exact: true }).click();
  const routeDetails = page.getByRole('button', { name: 'Route details', exact: true });
  await expect(routeDetails).toBeVisible();
  const chart = page.locator('.canvas');
  const bounds = (await chart.boundingBox())!;
  for (const fraction of [0.3, 0.6])
    await chart.click({
      position: { x: bounds.width * fraction, y: bounds.height * fraction },
    });
  await routeDetails.click();
  const resources = '/signalk/v2/api/resources/';
  await page.getByText('Keep as saved waypoint').click();
  await page.getByLabel('Waypoint name').fill(name);
  await page.getByRole('button', { name: 'Save waypoint', exact: true }).click();
  await expect(page.getByText('Waypoint saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^WP 2/ })).toContainText(name);
  await page.getByLabel('Route name', { exact: true }).fill('Harbour return');
  await page.getByRole('button', { name: 'Save route', exact: true }).click();
  const status = page.getByText('Route saved', { exact: true });
  await expect(status).toBeVisible();
  const id = await page.locator('[data-editor-id]').getAttribute('data-editor-id') as string;
  expect(id).toBeTruthy();
  const routes = await (await request.get(resources + 'routes')).json();
  expect(routes[id].name).toBe('Harbour return');
  const marks = await (await request.get(resources + 'waypoints')).json();
  const stored = Object.values(marks) as { name: string }[];
  expect(stored.filter((mark) => mark.name === name)).toHaveLength(1);
  await page.getByRole('button', { name: 'Retry routes' }).scrollIntoViewIfNeeded();
  await captureChart(page, 'catalogue-retry-' + info.project.name);
  await page.unroute(catalogue);
  for (const collection of ['routes', 'waypoints']) {
    const retry = page.getByRole('button', { name: 'Retry ' + collection });
    await retry.click();
    await expect(retry).toHaveCount(0);
  }
  await expect(page.locator('[data-editor-id]')).toHaveAttribute('data-editor-id',id);
  await status.scrollIntoViewIfNeeded();
  await captureChart(page, 'confirmed-save-' + info.project.name);
});
});

test('browse and edit a 361-point route across range boundaries', async ({ page }, info) => {
  await page.goto('/');
  await page.evaluate(() => {
    sessionStorage.setItem('paloma-route-draft-v1:', JSON.stringify({
      name: 'One-hour recording',
      points: Array.from({ length: 361 }, (_, i) => [-79.94 + i * 0.0001, 9.37 + i * 0.00005]),
    }));
  });
  await page.reload();
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  const editor = page.getByRole('complementary', { name: 'Route editor' });
  const range = editor.getByLabel('Route point range');
  const points = editor.getByRole('button', { name: /^WP \d/ });
  await expect(points).toHaveCount(12);
  await range.selectOption('30');
  await expect(points).toHaveCount(1);
  await points.click();
  await editor.getByRole('button', { name: 'Earlier in route' }).click();
  await expect(range).toHaveValue('29');
  await expect(editor.getByRole('button', { pressed: true, name: /^WP 360\b/ })).toBeVisible();
  await range.selectOption('30');
  await expect(editor.getByRole('button', { name: 'Remove point' })).toHaveCount(0);
  await expect(editor).toContainText('361 points');
  await range.scrollIntoViewIfNeeded();
  await captureChart(page, 'long-route-' + info.project.name);
  await points.click();
  await editor.getByRole('button', { name: 'Remove point' }).click();
  await expect(range).toHaveValue('29');
  await expect(points).toHaveCount(12);
  await expect(editor).toContainText('360 points');
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor).toContainText('361 points');
});

test('drag a route stop across two rows and undo it in one step', async ({ page, browserName, request }, info) => {
  const points = [[-79.92, 9.36], [-79.91, 9.37], [-79.90, 9.38]];
  const key = 'paloma-route-draft-v1:';
  await fixedTraffic(page, request, -80.8, [], true);
  await page.goto('/');
  await page.evaluate(({ key, points }) => {
    sessionStorage.setItem(key, JSON.stringify({ name: 'Harbour departure', points }));
  }, { key, points });
  await page.reload();
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  const editor = page.getByRole('complementary', { name: 'Route editor' });
  const grip = (n: number) => editor.getByRole('button', { name: 'Reorder waypoint ' + n, exact: true });
  await grip(2).evaluate(el => el.scrollIntoView({ block: 'center' }));
  const center = async (n: number) => {
    const box = (await grip(n).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const dragTo = async (target: { x: number; y: number }) =>
    drag(page, await center(3), target, browserName === 'chromium' && !!info.project.use.hasTouch);
  const order = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!).points, key);
  await dragTo({ x: 5, y: 5 });
  expect(await order()).toEqual(points);
  await expect(editor.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await grip(2).evaluate(el => el.scrollIntoView({block:'center'}));
  await grip(1).click({trial:true});
  await grip(3).click({trial:true});
  await dragTo(await center(1));
  await expect.poll(order).toEqual([points[2], points[0], points[1]]);
  await expect(editor.getByRole('button', { name: /^WP 1\b/ })).toHaveAttribute('aria-pressed', 'true');
  await captureChart(page, 'drag-order-' + info.project.name);
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(order).toEqual(points);
  await editor.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(order).toEqual([points[2], points[0], points[1]]);
});

test.describe('intercepted passage catalogue', () => {
test.use({ serviceWorkers: 'block' });
test('show north consistently and omit bearings for coincident route points', async ({ page }, info) => {
  const route = {
    name: 'North channel',
    feature: {
      type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: [[-79.9, 9.36], [-79.90001, 9.37], [-79.90001, 9.37]] },
    },
  };
  await page.route('**/signalk/v2/api/resources/routes', request => request.fulfill({ json: { channel: route } }));
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await chooseRoute(page,'channel');
  const north = page.getByRole('button', { name: /^WP 2/ });
  const duplicate = page.getByRole('button', { name: /^WP 3/ });
  const label = page.getByLabel('Selected route point');
  const editOnChart = page.getByRole('button', { name: 'Edit on chart', exact: true });
  const routeDetails = page.getByRole('button', { name: 'Route details', exact: true });
  await north.click();
  await expect(north).toContainText('0.60 nm · 000° T');
  await editOnChart.click();
  await expect(label).toContainText('0.60 nm · 000° T');
  await routeDetails.click();
  await duplicate.click();
  await expect(duplicate).toContainText('0.00 nm');
  await expect(duplicate).not.toContainText('°');
  await editOnChart.click();
  await expect(label).toHaveText('WP 3 · 0.00 nm');
  await routeDetails.click();
  await north.click();
  await editOnChart.click();
  await captureChart(page, 'north-leg-' + info.project.name);
  await page.getByRole('button', { name: 'Review passage' }).click();
  const legs = page.getByLabel('Passage planning').locator('article');
  await expect(legs.nth(0).locator('b').first()).toHaveText('0.60 nm · 000° T');
  await expect(legs.nth(1).locator('b').first()).toHaveText('0.00 nm');
});
});
