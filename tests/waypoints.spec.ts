import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { captureChart, showChartControls } from './capture';

test('persist waypoint details, export GPX, append and delete the selected mark', async ({
  page,
  request,
}, info) => {
  const url = '/signalk/v2/api/resources/waypoints/' + randomUUID();
  const id = url.split('/').at(-1)!;
  const fixture = {
    name: 'Anchorage A',
    description: 'Sand',
    feature: {
      type: 'Feature',
      properties: { survey: '2025' },
      geometry: { type: 'Point', coordinates: [-79.9201, 9.36] },
    },
  };
  const response = await request.put(url, { data: fixture });
  expect(response.ok()).toBe(true);
  async function open() {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Waypoints', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Saved waypoint', exact: true })
      .selectOption(id);
  }
  try {
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
    await page.getByText('Route options',{exact:true}).click();
    await page.getByLabel('Planning speed (kn)').fill('5');
    await open();
    const panel = page.getByLabel('Waypoint details', { exact: true });
    await expect(panel).toContainText('09° 21.600′ N · 079° 55.206′ W');
    await expect(panel.getByText(/Direct ETA/)).toContainText(
      'at 5 kn planned',
    );
    const eta = Date.parse(
      (await panel.locator('time').getAttribute('datetime'))!,
    );
    const range = await panel.getByText(/From vessel/).innerText();
    const nm = Number(range.match(/([\d.]+) nm/)![1]);
    expect(Math.abs(eta - Date.now() - (nm / 5) * 3600000)).toBeLessThan(30000);
    await captureChart(page, 'waypoint-eta-' + info.project.name);
    await page.getByRole('button', { name: 'Edit waypoint' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Anchorage A & B');
    await page
      .getByLabel('Notes', { exact: true })
      .fill('Sand & gravel <west>');
    await page.getByLabel('Latitude', { exact: true }).fill('9.369');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Waypoint updated')).toBeVisible();
    await page.reload();
    await showChartControls(page);
    await open();
    await expect(page.getByText('Sand & gravel <west>')).toBeVisible();
    await expect(
      page.getByRole('img', { name: 'Selected waypoint' }),
    ).toBeVisible();
    const stored = await (await request.get(url)).json();
    expect(stored.feature.properties.survey).toBe('2025');
    expect(stored.feature.geometry.coordinates).toEqual([-79.9201, 9.369]);
    await page.getByText('Arrival settings', { exact: true }).click();
    const radius = page.getByLabel('Arrival radius (m)');
    const go = page.getByRole('button', { name: 'Go to waypoint' });
    await radius.fill('0');
    await expect(go).toBeDisabled();
    const chart = page.getByRole('region', { name: 'Vessel position map' });
    await expect(chart).toHaveAttribute('data-arrival-boundary', 'false');
    await radius.fill('200');
    await expect(chart).toHaveAttribute('data-arrival-boundary', 'true');
    await panel.getByRole('button', {name: 'Fit arrival circle'}).click();
    await captureChart(page, 'proposed-radius-' + info.project.name);
    await radius.fill('');
    await expect(go).toBeEnabled();
    await expect(chart).toHaveAttribute('data-arrival-boundary', 'false');
    await radius.fill('200');
    await go.click();
    await expect(page.getByText('Waypoint destination active')).toBeVisible();
    await expect(panel.getByText(/Active arrival radius/)).toContainText(
      '200 m',
      { timeout: 12000 },
    );
    await panel.getByText(/Active arrival radius/).scrollIntoViewIfNeeded();
    await captureChart(page, 'waypoint-' + info.project.name);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export GPX' }).click();
    const xml = await readFile((await (await download).path())!, 'utf8');
    expect(xml).toContain('Sand &amp; gravel &lt;west&gt;');
    await page.getByRole('button', { name: 'Add to route' }).click();
    await expect(page.getByRole('button', { name: /WP 1/ })).toBeVisible();
    await open();
    await page.getByRole('button', { name: 'Delete waypoint' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(
      page.getByText(/This waypoint is the active destination/),
    ).toBeVisible();
    expect((await request.get(url)).ok()).toBe(true);
    const clear = page.getByRole('button', {
      name: 'Clear destination',
      exact: true,
    });
    await clear.click();
    await page.getByRole('button', { name: 'Keep destination' }).click();
    await clear.click();
    const confirm = page.getByRole('button', {
      name: 'Confirm clear destination',
    });
    await confirm.scrollIntoViewIfNeeded();
    await captureChart(page, 'clear-destination-' + info.project.name);
    await confirm.click();
    await expect(
      page.getByText('Destination cleared', { exact: true }),
    ).toBeVisible();
    await expect(clear).toHaveCount(0, { timeout: 12000 });
    expect((await request.get(url)).ok()).toBe(true);
    await page.getByRole('button', { name: 'Delete waypoint' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText('Waypoint deleted')).toBeVisible();
    expect((await request.get(url)).status()).toBe(404);
  } finally {
    await request.delete('/signalk/v2/api/vessels/self/navigation/course');
    if ((await request.get(url)).ok()) await request.delete(url);
  }
});

test('place and move a new waypoint on the chart', async ({
  page,
  request,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Waypoints', exact: true }).click();
  await page.getByRole('button', { name: 'New waypoint' }).click();
  const chart = page.locator('.canvas');
  const size = (await chart.boundingBox())!;
  const place = (x: number) =>
    chart.click({ position: { x: size.width * x, y: size.height * 0.4 } });
  await place(0.3);
  const lng = page.getByLabel('Longitude', { exact: true });
  const original = await lng.inputValue();
  expect(original).not.toBe('');
  await page.getByLabel('Name', { exact: true }).fill('Chart mark');
  await page
    .getByRole('button', { name: 'Save waypoint', exact: true })
    .click();
  await expect(page.getByText('Waypoint created')).toBeVisible();
  const id = await page
    .getByRole('combobox', { name: 'Saved waypoint' })
    .inputValue();
  const url = '/signalk/v2/api/resources/waypoints/' + id;
  try {
    await page.getByRole('button', { name: 'Edit waypoint' }).click();
    const marker = page.getByRole('img', { name: 'Selected waypoint' });
    const savedPosition = await marker.getAttribute('title');
    await lng.fill('181');
    await expect(marker).toHaveCount(0);
    await lng.fill('-79.921');
    const lat = page.getByLabel('Latitude', { exact: true });
    await lat.fill('9.369');
    await expect(marker).toHaveAttribute('title', '09° 22.140′ N · 079° 55.260′ W');
    await lat.scrollIntoViewIfNeeded();
    await captureChart(page, 'waypoint-draft-' + info.project.name);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(marker).toHaveAttribute('title', savedPosition!);
    expect((await (await request.get(url)).json()).feature.geometry.coordinates[0]).toBe(Number(original));
    await page.getByRole('button', { name: 'Edit waypoint' }).click();
    await page.getByRole('button', { name: 'Pick position on chart' }).click();
    await place(0.65);
    const moved = await lng.inputValue();
    expect(moved).not.toEqual(original);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Waypoint updated')).toBeVisible();
    expect(
      (await (await request.get(url)).json()).feature.geometry.coordinates[0],
    ).toBe(Number(moved));
  } finally {
    await request.delete(url);
  }
});

for (const entry of ['Open Routes', 'Waypoints']) {
  test(
    entry + ' retries a lost save confirmation on the same waypoint',
    async ({ page, request }, info) => {
      await page.goto('/');
      await showChartControls(page);
      if (entry === 'Waypoints') {
        await page.getByRole('button', { name: 'More', exact:true }).click();
        await page.getByRole('button', { name: entry, exact: true }).click();
        await page.getByRole('button', { name: 'New waypoint' }).click();
      } else {
        await page.getByRole('button', { name: entry, exact: true }).click();
      }
      const chart = page.locator('.canvas');
      const box = (await chart.boundingBox())!;
      await chart.click({
        position: { x: box.width * 0.3, y: box.height * 0.4 },
      });
      if(entry === 'Open Routes') await page.getByText('Keep as saved waypoint').click();
      const name = 'West approach ' + info.project.name + ' ' + entry;
      await page
        .getByLabel(entry === 'Open Routes' ? 'Waypoint name' : 'Name', {
          exact: true,
        })
        .fill(name);
      const writes: string[] = [];
      await page.route('**/resources/waypoints/*', async (route) => {
        if (route.request().method() !== 'PUT') return route.continue();
        writes.push(route.request().url());
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        if (writes.length === 1) return route.abort('connectionreset');
        await route.fulfill({ response });
      });
      const save = page.getByRole('button', {
        name: 'Save waypoint',
        exact: true,
      });
      await save.click();
      await expect(
        page.getByText('Save unconfirmed. Check the connection and retry.'),
      ).toBeVisible();
      await save.click();
      const success = page.getByText(
        entry === 'Open Routes' ? 'Waypoint saved' : 'Waypoint created',
        { exact: true },
      );
      await expect(success).toBeVisible();
      expect(writes).toHaveLength(2);
      expect(writes[1]).toBe(writes[0]);
      const stored = await (
        await request.get('/signalk/v2/api/resources/waypoints')
      ).json();
      const marks = Object.values(stored) as { name: string }[];
      expect(marks.filter((mark) => mark.name === name)).toHaveLength(1);
      await success.scrollIntoViewIfNeeded();
      await captureChart(
        page,
        entry.toLowerCase() + '-save-retry-' + info.project.name,
      );
    },
  );
}

test('clearing a waypoint with missing course coordinates rechecks the live destination', async ({
  page,
}, info) => {
  const id = randomUUID();
  const position = { latitude: 9.36, longitude: -79.92 };
  let destination = '/resources/waypoints/' + id;
  const commands: string[] = [];
  let pendingRead: Promise<void> | undefined;
  await page.route('**/resources/waypoints', (route) =>
    route.fulfill({
      json: {
        [id]: {
          name: 'West approach',
          feature: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Point',
              coordinates: [position.longitude, position.latitude],
            },
          },
        },
      },
    }),
  );
  await page.route('**/vessels/self/navigation/course', async (route) => {
    if (route.request().method() === 'DELETE') commands.push('clear');
    await pendingRead;
    return route.fulfill({
      json: { nextPoint: { href: destination } },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Waypoints', exact: true }).click();
  await page
    .getByRole('button', { name: 'Clear destination', exact: true })
    .click();
  await captureChart(page, 'incomplete-destination-' + info.project.name);
  destination = '/resources/waypoints/' + randomUUID();
  const confirm = page.getByRole('button', { name: 'Confirm clear destination' });
  const clear = page.getByRole('button', { name: 'Clear destination', exact: true });
  await expect(page.getByRole('status').filter({ hasText: 'Clear cancelled.' })).toBeVisible({ timeout: 15000 });
  await expect(confirm).toHaveCount(0);
  await captureChart(page, 'destination-changed-' + info.project.name);
  destination = '/resources/waypoints/' + id;
  await clear.click();
  // Hold new course reads until the operator has confirmed, including any background poll.
  let release!: () => void;
  pendingRead = new Promise<void>((resolve) => { release = resolve; });
  destination = '/resources/waypoints/' + randomUUID();
  try {
    await confirm.click();
  } finally {
    release();
  }
  await expect(
    page.getByText('The active destination has changed.'),
  ).toBeVisible();
  expect(commands).toHaveLength(0);
});

test('recover the saved waypoint list in place after a provider outage', async ({
  page,
}, info) => {
  let available = false;
  let attempts = 0;
  const id = randomUUID();
  await page.route('**/signalk/v2/api/resources/waypoints', (route) =>
    available
      ? route.fulfill({
          json: {
            [id]: {
              name: 'Recovered anchorage',
              feature: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates: [-79.92, 9.36] },
              },
            },
          },
        })
      : ++attempts === 1
        ? route.fulfill({ status: 503 })
        : route.fulfill({ contentType: 'application/json', body: 'null' }),
  );
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Waypoints', exact: true }).click();
  const panel = page.getByLabel('Waypoint details', { exact: true });
  const retry = panel.getByRole('button', { name: 'Retry waypoints' });
  await expect(
    panel.getByText('Could not load saved waypoints.'),
  ).toBeVisible();
  await expect(panel.getByText('No saved waypoints.')).toHaveCount(0);
  await retry.click();
  await expect.poll(() => attempts).toBe(2);
  await expect(retry).toBeVisible();
  await captureChart(page, 'waypoint-retry-' + info.project.name);
  available = true;
  await retry.click();
  await expect(
    panel.getByRole('heading', { name: 'Recovered anchorage' }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Selected waypoint' }),
  ).toBeVisible();
  await expect(retry).toHaveCount(0);
});

test('plot a course from the current fix to a saved waypoint', async ({ page, request }, info) => {
  const id = randomUUID();
  const url = '/signalk/v2/api/resources/waypoints/' + id;
  const destination = [-79.92, 9.36];
  const mark = {
    name: 'West anchorage',
    feature: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: destination } },
  };
  expect((await request.put(url, { data: mark })).ok()).toBe(true);
  let routeUrl: string | undefined;
  try {
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
    const editor = page.getByRole('complementary', { name: 'Route editor' });
    await editor.getByLabel('Route name').fill('Existing draft');
    async function plot() {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: 'Waypoints', exact: true }).click();
      await page.getByRole('combobox', { name: 'Saved waypoint', exact: true }).selectOption(id);
      await page.getByRole('button', { name: 'Plot a course here' }).click();
    }
    await plot();
    const dialog = page.getByRole('dialog', { name: 'Discard route edits' });
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(editor.getByLabel('Route name')).toHaveValue('Existing draft');
    await plot();
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(editor.getByLabel('Route name')).toHaveValue('To West anchorage');
    await expect(editor).toContainText('2 points');
    await captureChart(page, 'waypoint-course-' + info.project.name);
    await editor.getByRole('button', { name: 'Save route', exact: true }).click();
    await expect(editor.getByText('Route saved', { exact: true })).toBeVisible();
    routeUrl = '/signalk/v2/api/resources/routes/' + await editor.locator('[data-editor-id]').getAttribute('data-editor-id') as string;
    const saved = await (await request.get(routeUrl)).json();
    const [origin, end] = saved.feature.geometry.coordinates;
    const fix = await (await request.get('/signalk/v1/api/vessels/self/navigation/position')).json();
    expect(origin[0]).toBeCloseTo(fix.value.longitude, 2);
    expect(origin[1]).toBeCloseTo(fix.value.latitude, 2);
    expect(end).toEqual(destination);
  } finally {
    if (routeUrl) await request.delete(routeUrl);
    await request.delete(url);
  }
});

test('keep proposed arrival settings scoped to the selected waypoint', async ({ page, request }, info) => {
  const collection = '/signalk/v2/api/resources/waypoints/';
  const ids = [randomUUID(), randomUUID()];
  try {
    for (const [index, id] of ids.entries()) {
      const response = await request.put(collection + id, {
        data: {
          name: ['Channel entrance', 'Harbour approach'][index],
          feature: {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [-79.92 + index / 100, 9.36] },
          },
        },
      });
      expect(response.ok()).toBe(true);
    }
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Waypoints', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Waypoint details' });
    const select = panel.getByRole('combobox', { name: 'Saved waypoint' });
    const radius = panel.getByLabel('Arrival radius (m)');
    const chart = page.getByRole('region', { name: 'Vessel position map' });
    await select.selectOption(ids[0]);
    await panel.getByText('Arrival settings', { exact: true }).click();
    await radius.fill('180');
    await select.selectOption(ids[1]);
    await expect(radius).toHaveValue('');
    await radius.fill('240');
    await panel.getByRole('button', { name: 'New waypoint' }).click();
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
    await panel.getByText('Arrival settings', { exact: true }).click();
    await expect(radius).toHaveValue('240');
    const proposal = panel.getByText(/Proposed arrival radius/);
    await expect(proposal).toContainText('240 m');
    await proposal.scrollIntoViewIfNeeded();
    await captureChart(page, 'proposed-arrival-' + info.project.name);
    await expect(chart).toHaveAttribute('data-arrival-boundary', 'true');
    await panel.getByRole('button', { name: 'Delete waypoint' }).click();
    await panel.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(panel.getByText('Waypoint deleted')).toBeVisible();
    await expect(select).not.toHaveValue(ids[1]);
    await expect(radius).toHaveValue('');
    await expect(chart).toHaveAttribute('data-arrival-boundary', 'false');
    await expect(proposal).toHaveCount(0);
  } finally {
    for (const id of ids) await request.delete(collection + id);
  }
});
