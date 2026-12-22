import { test, expect, type Page } from '@playwright/test';
import type { RecordPoint } from '../src/records';
import { readFile } from 'node:fs/promises';
import { captureChart, showChartControls } from './capture';

test.use({ timezoneId: 'America/Panama' });

async function seedSurvey(page: Page) {
  return page.evaluate(async () => {
    const vessel = await (await fetch('/signalk/v1/api/self')).json();
    const start = Math.floor(Date.now() / 86400000) * 86400000 - 12 * 3600000;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('paloma-helm-recordings');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('points', 'readwrite');
    tx.objectStore('points').put({
      vessel, time: start - 3600000, position: [-79.94, 9.37],
      readings: {}, trackName: 'Earlier survey',
    });
    for (let i = 0; i < 3; i++)
      tx.objectStore('points').put({
        vessel,
        time: start + [0, 10000, 80000][i],
        trackName: i === 2 ? 'Approach survey' : undefined,
        position: [-79.91 + i * 0.008, 9.36 + i * 0.007],
        readings: { 'navigation.speedOverGround': 2 + i, 'environment.depth.belowKeel': [8, 6, 3][i] },
      });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return start;
  });
}

test('saved trip trends and depth minimum follow the selected fix', async ({ page }, info) => {
  await page.goto('/');
  await showChartControls(page);
  const panel = page.getByRole('complementary', { name: 'Recorded tracks' });
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Export GPX' })).toBeVisible({ timeout: 15000 });
  await seedSurvey(page);
  await panel.getByRole('button', { name: /Approach survey/ }).click();
  const slider = panel.getByLabel('Recorded time', { exact: true });
  const minimum = panel.getByText('Minimum depth · last hour').locator('..').locator('dd');
  const trend = panel.getByRole('img', { name: 'Depth below keel in the two hours before the recorded fix' });
  await expect(minimum).toHaveText('8.0 m');
  await expect(trend).toHaveCount(0);
  await slider.fill('1');
  await expect(minimum).toHaveText('6.0 m');
  await expect(trend.locator('path')).toHaveAttribute('d', /L100\.00 /);
  await minimum.scrollIntoViewIfNeeded();
  await captureChart(page, 'trip-trend-' + info.project.name);
  await slider.fill('2');
  await expect(minimum).toHaveText('3.0 m');
  await expect(trend.locator('path')).toHaveAttribute('d', /M100\.00 /);
  await slider.fill('0');
  await expect(minimum).toHaveText('8.0 m');
  await expect(trend).toHaveCount(0);
});

test('rename a local trip, export its name and confirm deletion of that trip alone', async ({
  page,
}, info) => {
  await page.goto('/');
  const panel = page.getByRole('complementary', { name: 'Recorded tracks' });
  async function open() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Export GPX' })).toBeVisible(
      { timeout: 15000 },
    );
  }
  await open();
  const startTime = await seedSurvey(page);
  await page.reload();
  await open();
  const trips = panel.getByRole('group', { name: 'Saved tracks' });
  const selected = trips.getByRole('button', { pressed: true });
  const recorded = trips.getByRole('button', { name: /Approach survey/ });
  const date = panel.getByLabel('Start date (UTC)');
  await date.selectOption(new Date(startTime).toISOString().slice(0, 10));
  await expect(trips.getByRole('button')).toHaveCount(2);
  await expect(selected).toContainText('Approach survey');
  await date.scrollIntoViewIfNeeded();
  await captureChart(page, 'track-date-' + info.project.name);
  await date.selectOption('');
  await expect(trips.getByRole('button')).toHaveCount(3);
  if (info.project.use.hasTouch) await recorded.tap();
  else await recorded.click();
  await panel.getByRole('button', { name: 'Rename track' }).click();
  const name = 'West <channel> & harbour';
  await panel.getByLabel('Track name').fill(name);
  await panel.getByRole('button', { name: 'Save name' }).click();
  await expect(selected).toContainText(name);
  await page.reload();
  await open();
  await trips.getByRole('button', { name: /West <channel>/ }).click();
  await expect(selected).toContainText(name);
  await expect(selected).toContainText('5.8 kn avg');
  await expect(selected).toContainText('UTC');
  await trips.scrollIntoViewIfNeeded();
  await captureChart(page, 'track-list-' + info.project.name);
  const summary = panel.getByLabel('Track summary');
  await expect(summary).toContainText('0:01:20');
  await expect(summary).toContainText('0.63 nm');
  await expect(panel.getByText('1 recording gap · distance excludes gaps')).toBeVisible();
  await expect(summary).toContainText('5.8 kn');
  await expect(summary).toContainText('7.8 kn');
  await expect(page.getByLabel('Track speed legend')).toBeVisible();
  const cursorLabel = page.getByLabel('Selected recorded fix');
  const startClock = new Date(startTime).toISOString().slice(11, 19);
  await expect(cursorLabel).toContainText('Start · ' + startClock + ' UTC');
  await expect(panel.getByText(/^Recorded ·/)).toContainText(startClock);
  await panel.getByLabel('Recorded time').fill('2');
  await expect(cursorLabel).toContainText('Last fix');
  await expect(cursorLabel).toContainText('7.8 kn');
  const isolated = await cursorLabel.boundingBox();
  expect(isolated).not.toBeNull();
  await panel.getByLabel('Recorded time').fill('0');
  await expect(cursorLabel).toContainText('Start');
  const isolatedX = isolated!.x + isolated!.width / 2;
  const isolatedY = isolated!.y + isolated!.height + 10;
  if (info.project.use.hasTouch) await page.touchscreen.tap(isolatedX, isolatedY);
  else await page.mouse.click(isolatedX, isolatedY);
  await expect(cursorLabel).toContainText('Last fix');
  await captureChart(page, 'isolated-fix-' + info.project.name);
  await panel.getByLabel('Recorded time').fill('1');
  await expect(cursorLabel).toContainText('5.8 kn');
  const fix = await cursorLabel.boundingBox();
  expect(fix).not.toBeNull();
  const previous = panel.getByRole('button', { name: 'Previous fix' });
  const next = panel.getByRole('button', { name: 'Next fix' });
  await previous.click();
  await expect(previous).toBeDisabled();
  await expect(cursorLabel).toContainText('Start');
  const startFix = await cursorLabel.boundingBox();
  expect(startFix).not.toBeNull();
  const chartBox = await page
    .getByRole('region', { name: 'Vessel position map' })
    .boundingBox();
  expect(startFix!.x).toBeGreaterThanOrEqual(chartBox!.x);
  expect(startFix!.x + startFix!.width).toBeLessThanOrEqual(
    chartBox!.x + chartBox!.width,
  );
  const legendBox = await page.getByLabel('Track speed legend').boundingBox();
  expect(
    startFix!.y + startFix!.height + 10 < legendBox!.y ||
      startFix!.x >= legendBox!.x + legendBox!.width,
  ).toBe(true);
  const x =
    (fix!.x + fix!.width / 2) * 0.7 + (startFix!.x + startFix!.width / 2) * 0.3;
  const y =
    (fix!.y + fix!.height) * 0.7 + (startFix!.y + startFix!.height) * 0.3 + 10;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(panel.getByLabel('Recorded time', { exact: true })).toHaveValue(
    '1',
  );
  await expect(cursorLabel).toContainText('5.8 kn');
  await next.click();
  await expect(next).toBeDisabled();
  await expect(cursorLabel).toContainText('Last fix');
  await previous.click();
  await panel.getByRole('button', { name: 'Play track' }).click();
  await expect(
    panel.getByRole('button', { name: 'Pause track' }),
  ).toBeVisible();
  const slider = panel.getByRole('slider', {
    name: 'Recorded time',
    exact: true,
  });
  await slider.press('Home');
  await expect(previous).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Play track' })).toBeVisible();
  await next.click();
  await expect(slider).toHaveValue('1');
  await captureChart(page, 'track-inspection-' + info.project.name);
  await summary.scrollIntoViewIfNeeded();
  await captureChart(page, 'tracks-' + info.project.name);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export GPX' }).click();
  const file = await (await download).path();
  const gpx = await readFile(file!, 'utf8');
  const exported = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const times = Array.from(doc.querySelectorAll('trkpt time'), node => Date.parse(node.textContent!));
    return {
      name: doc.querySelector('trk > name')?.textContent,
      segments: Array.from(doc.querySelectorAll('trkseg'), segment => segment.querySelectorAll('trkpt').length),
      elapsed: times.map(time => time - times[0]),
    };
  }, gpx);
  expect(exported).toEqual({ name, segments: [2, 1], elapsed: [0, 10000, 80000] });
  const day = new Date(startTime).toISOString().slice(0, 10);
  await date.selectOption(day);
  await panel.getByRole('button', { name: 'Delete track' }).click();
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(selected).toContainText(name);
  await panel.getByRole('button', { name: 'Delete track' }).click();
  await expect(
    panel.getByText('Delete 3 recorded fixes from this device?'),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(trips.getByRole('button')).toHaveCount(1);
  await expect(date).toHaveValue(day);
  await expect(selected).toContainText('Earlier survey');
  await selected.scrollIntoViewIfNeeded();
  await captureChart(page, 'same-day-track-' + info.project.name);
  await panel.getByRole('button', { name: 'Delete track' }).click();
  await panel.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(date).toHaveValue('');
  await expect(selected).not.toContainText('Earlier survey');
  await page.reload();
  await open();
  await expect(trips.getByRole('button')).toHaveCount(1);
});

test('keep the latest track name when a second tab saves and recording continues', async ({
  page,
  context,
}) => {
  async function begin(tab: typeof page) {
    await tab.goto('/');
    await showChartControls(tab);
    await tab.getByRole('button', { name: 'Pages', exact: true }).click();
    await tab.getByRole('button', { name: 'History', exact: true }).click();
    await tab
      .getByRole('button', { name: 'Rename track' })
      .click({ timeout: 15000 });
  }
  await begin(page);
  await page.getByLabel('Track name').fill('Stale draft');
  const other = await context.newPage();
  await begin(other);
  await other.getByLabel('Track name').fill('Morning passage');
  await other.getByRole('button', { name: 'Save name' }).click();
  await expect(
    other
      .getByRole('group', { name: 'Saved tracks' })
      .getByRole('button', { pressed: true }),
  ).toContainText('Morning passage');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(
    page.getByText('Track name changed. Reopen it to continue.'),
  ).toBeVisible();
  await expect(page.getByLabel('Track name')).toHaveValue('Stale draft');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(
    page.getByRole('group', { name: 'Saved tracks' }).getByRole('button', {
      pressed: true,
      name: /Morning passage.* (?:[2-9]|[1-9]\d+) fixes/,
    }),
  ).toBeVisible({ timeout: 22000 });
});

test('group consecutive speed bands and cross the date line on the short arc', async () => {
  const { savedTrackFeatures } = await import('../src/track-display');
  const positions = [179.9, -179.9, -179.8, -179.7];
  const result = savedTrackFeatures(
    positions.map((lon, i): RecordPoint => ({
      vessel: 'test',
      time: i,
      position: [lon, 0],
      readings: i === 3 ? {} : { 'navigation.speedOverGround': 2 },
    })),
  );
  expect(result.features).toHaveLength(2);
  expect(result.features[0].geometry).toEqual({
    type: 'LineString',
    coordinates: [
      [179.9, 0],
      [180.1, 0],
      [180.2, 0],
    ],
  });
  expect(result.features[1].properties?.colour).toBe('#76828a');
});

test('summarise valid recorded SOG including stops and retain missing speed', async () => {
  const { trackSummary } = await import('../src/records');
  const rows = [undefined, 0, -1, 4].map((speed, i): RecordPoint => ({
    vessel: 'test',
    time: 10000 * i,
    position: [0, 0],
    readings:
      speed === undefined ? {} : { 'navigation.speedOverGround': speed },
  }));
  expect(trackSummary(rows)).toMatchObject({
    seconds: 30,
    distance: 0,
    average: 2,
    maximum: 4,
  });
  expect(trackSummary(rows.slice(0, 1))).toMatchObject({
    seconds: 0,
    average: undefined,
    maximum: undefined,
  });
});

test('replay a return crossing on the short arc without changing the recorded fixes', async () => {
  const { trackCoordinates } = await import('../src/track-display');
  for (const direction of [1, -1]) {
    const fixes = [179, -179, -178, 179].map((longitude, time): RecordPoint => ({
      vessel: 'test',
      time,
      position: [longitude * direction, time],
      readings: {},
    }));
    const recorded = structuredClone(fixes);
    expect(trackCoordinates(fixes)).toEqual(
      [179, 181, 182, 179].map((longitude, index) => [longitude * direction, index]),
    );
    expect(fixes).toEqual(recorded);
  }
});

test('leave gaps in replay before and after the selected fix', async () => {
  const { replayLines } = await import('../src/track-display');
  const fixes = [0, 10, 60, 70, 80, 140, 150].map((seconds, index): RecordPoint => ({
    time: seconds * 1000, vessel: 'test', readings: {}, position: [index, 0],
  }));
  const lines = replayLines(fixes, 3);
  expect(lines.map(line => line.geometry.coordinates.map(point => point[0])))
    .toEqual([[0, 1], [2, 3], [3, 4], [5, 6]]);
  expect(lines.map(line => Boolean(line.properties?.after))).toEqual([false, false, true, true]);
});

test('plan a route from a continuous recorded segment and protect existing edits', async ({ page, request }, info) => {
  await page.goto('/');
  const history = page.getByRole('complementary', { name: 'Recorded tracks' });
  async function browse() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'History', exact: true }).click();
  }
  await browse();
  await expect(history.getByRole('button', { name: 'Export GPX' })).toBeVisible({ timeout: 15000 });
  await seedSurvey(page);
  await page.reload();
  await browse();
  const survey = history.getByRole('button', { name: /Approach survey/ });
  await survey.click();
  const plan = history.getByRole('button', { name: 'Plan route from selected segment' });
  await history.getByLabel('Recorded time').fill('2');
  await expect(plan).toBeDisabled();
  await history.getByLabel('Recorded time').fill('1');
  await plan.click();
  const editor = page.getByRole('complementary', { name: 'Route editor' });
  const name = editor.getByLabel('Route name');
  await expect(name).toHaveValue('Approach survey');
  await expect(editor).toContainText('2 points');
  await captureChart(page, 'track-route-' + info.project.name);
  await name.fill('Working passage');
  await browse();
  await survey.click();
  await plan.click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(name).toHaveValue('Working passage');
  await browse();
  await survey.click();
  await plan.click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(name).toHaveValue('Approach survey');
  const routeName = 'Segment from survey ' + info.project.name;
  await name.fill(routeName);
  await editor.getByRole('button', { name: 'Save route', exact: true }).click();
  await expect(editor.getByText('Route saved', { exact: true })).toBeVisible();
  const id = await editor.locator('[data-editor-id]').getAttribute('data-editor-id') as string;
  const saved = await (await request.get('/signalk/v2/api/resources/routes/' + id)).json();
  expect(saved.name).toBe(routeName);
  expect(saved.feature.geometry.coordinates).toEqual([[-79.91, 9.36], [-79.91 + 0.008, 9.36 + 0.007]]);
  await browse();
  await expect(survey).toContainText('3 fixes');
});
