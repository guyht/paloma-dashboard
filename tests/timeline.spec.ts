import { openForecastDetails, openTimeOptions } from './weather-panel';
import { test, expect } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';

test('scrub across recorded and forecast time while keeping the live vessel', async ({
  page,
}, info) => {
  await page.route('**/signalk/v2/api/history/values?**', route =>
    route.fulfill({ json: { context: 'vessels.self', values: [], data: [] } }),
  );
  await page.goto('/');
  const boat = page.getByLabel('Vessel position', { exact: true });
  await expect(boat).toBeVisible();
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const axis = page.getByLabel('Viewing time', { exact: true });
  const dates = page.getByRole('group', { name: 'Timeline dates in UTC' });
  await axis.focus();
  await axis.fill('-8');
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(Date.now());
  await expect(dates).toContainText(today);
  const hours = page.getByRole('group', { name: 'Timeline hours in UTC' }).locator('span');
  const labels = await hours.allTextContents();
  expect(labels.length).toBeGreaterThanOrEqual(11);
  for (let i = 1; i < labels.length; i++) {
    expect(Number(labels[i])).toBe((Number(labels[i - 1]) + 6) % 24);
  }
  await expect(axis).toBeFocused();
  await expect(page.getByRole('button',{name:'Open Weather'})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('heading',{name:'Recorded tracks'})).toHaveCount(0);
  await expect(boat).toBeVisible();
  await axis.fill('6');
  await openForecastDetails(page);
  await expect(page.getByText(/Forecast valid/)).toBeVisible();
  await expect(page.getByLabel('Direction arrows')).toBeChecked();
  await expect(boat).toBeVisible();
  await page.getByLabel('Pressure isobars').check();
  await expect(
    page.getByText('Pressure contours · 1 hPa interval'),
  ).toBeVisible();
  await expect(page.getByLabel('Weather field legend')).toContainText('wind');
  await page
    .locator('.weather-panel')
    .evaluate((panel) => (panel.scrollTop = 0));
  await captureChart(page, 'timeline-' + info.project.name);
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(axis).toHaveValue('0');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(axis).toHaveValue('6', { timeout: 5000 });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
});

test('inspect a server-recorded fix and its matching instruments', async ({
  page,
}, info) => {
  let earlierOffset = -4;
  const laterOffset = 1;
  let selectedTime = 0;
  let catalogueRange = '';
  const solar = 'electrical.solar.arch.power';
  await page.route('**/signalk/v2/api/history/paths?**', route => {
    const q = new URL(route.request().url()).searchParams;
    catalogueRange = [q.get('context'), q.get('from'), q.get('to')].join('/');
    return earlierOffset === -4
      ? route.fulfill({ json: [solar, solar, 'navigation.position'] })
      : route.fulfill({ status: 404 });
  });
  await page.route('**/signalk/v2/api/history/values?**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    // The docked wind trend fetches its own history before Weather opens.
    if (!q.get('paths')?.split(',').includes('navigation.position:last')) return route.continue();
    expect([q.get('context'), q.get('from'), q.get('to')].join('/')).toBe(catalogueRange);
    const hasSolar = earlierOffset === -4;
    expect(q.get('paths')!.split(',').filter(path => path === solar + ':last')).toHaveLength(hasSolar ? 1 : 0);
    const t = Date.parse(q.get('from')!) + 7200000;
    selectedTime = t + (Math.abs(earlierOffset) <= laterOffset ? earlierOffset : laterOffset) * 1000;
    return route.fulfill({
      json: {
        context: q.get('context'),
        values: [
          { path: 'navigation.position' },
          { path: 'environment.depth.belowKeel' },
          { path: 'navigation.speedOverGround' },
          { path: 'environment.wind.speedTrue' },
          { path: 'environment.water.temperature' },
          { path: 'environment.outside.humidity' },
          ...(hasSolar ? [{ path: solar }] : []),
        ],
        data: [
          [new Date(t - 3700000).toISOString(), [-80, 9.38], 1.2, 3.4, 8.5, null, null, ...(hasSolar ? [0] : [])],
          [new Date(t - 2400000).toISOString(), [-80, 9.38], 6.4, 3.4, 8.5, null, null, ...(hasSolar ? [0] : [])],
          ...Array.from({ length: 181 }, (_, i) => {
            const offset = (i - 120) * 10;
            const seconds = offset === -10 ? earlierOffset : offset === 0 ? laterOffset : offset;
            let depth = 12.7;
            if (seconds === earlierOffset) depth = 11.3;
            else if (seconds < -5) depth = 12 + Math.sin(seconds / 120);
            else if (seconds > laterOffset) depth = 2.1;
            return [
              new Date(t + seconds * 1000).toISOString(),
              [-79.99 + seconds * 0.00003, 9.38 + seconds * 0.000015],
              depth,
              3.4,
              8.5,
              293.15,
              0.68,
              ...(hasSolar ? [0] : []),
            ];
          }),
        ],
      },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByLabel('Viewing time').fill('-2');
  await expect(page.getByText('Signal K history · 10 s samples')).toBeVisible();
  await expect(page.getByText('12.7 m', { exact: true })).toBeVisible();
  await expect(page.getByText('Water temperature',{exact:true})).toBeHidden();
  await page.getByText('More recorded instruments').click();
  await expect(page.getByText('Water temperature', { exact: true }).locator('..')).toContainText('20.0 °C');
  await expect(page.getByText('Humidity', { exact: true }).locator('..')).toContainText('68 %');
  await expect(
    page.getByText('Recorded position', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('dd').filter({ hasText: /09° .*′ N · 079° .*′ W/ }),
  ).toBeVisible();
  const chartFix = page.getByLabel('Selected recorded fix');
  const expectedLabel = () => 'Recorded · ' + new Date(selectedTime).toLocaleString('en-GB', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    timeZone: 'UTC', timeZoneName: 'short',
  }) + ' · 6.6 kn';
  await expect(chartFix).toHaveText(expectedLabel());
  const progress = page.getByText(/Track to selected fix/);
  await expect(progress).toHaveText('Track to selected fix · 2.39 nm · 20 min');
  const depthTrend = page.getByRole('img', { name: 'Depth below keel in the two hours before the recorded fix' });
  await expect(depthTrend.locator('path')).toHaveAttribute('d', /L100\.00 /);
  await expect(page.getByRole('img', { name: /Apparent wind in the two hours/ })).toHaveCount(0);
  const minimum = page.getByText('Minimum depth · last hour');
  await expect(minimum.locator('..').locator('dd')).toHaveText('6.4 m');
  const controller = page.getByText('Solar · arch', { exact: true });
  await expect(controller.locator('..')).toContainText('0.0 W');
  await controller.scrollIntoViewIfNeeded();
  await captureChart(page, 'recorded-' + info.project.name);
  earlierOffset = -laterOffset;
  await page.getByLabel('Viewing time').fill('-3');
  await expect(page.getByText('11.3 m', { exact: true })).toBeVisible();
  await expect(controller).toHaveCount(0);
  await expect(chartFix).toHaveText(expectedLabel());
  await expect(
    page.getByLabel('Vessel position', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Viewing time').fill('0');
  await expect(chartFix).toHaveCount(0);
});

test('forecast playback loops and recorded playback stops at now', async ({
  page,
}, info) => {
  await page.clock.install();
  const pauseClock = async () => {
    const pauseTime = await page.evaluate(() => Date.now() + 5000);
    await page.clock.pauseAt(new Date(pauseTime));
  };
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const timeline = page.getByRole('region', {
    name: 'Weather and history timeline',
  });
  const slider = timeline.getByLabel('Viewing time');
  const play = timeline.getByRole('button', { name: 'Play', exact: true });
  const back = timeline.getByRole('button', { name: 'Back to now' });
  await expect(back).toHaveCount(0);
  await slider.fill('48');
  await expect(timeline.locator('time')).toContainText('UTC');
  await pauseClock();
  await play.click();
  await page.clock.runFor(900);
  await expect(slider).toHaveValue('0');
  await page.clock.runFor(900);
  await expect(slider).toHaveValue('3');
  await slider.fill('15');
  await expect(play).toBeVisible();
  await page.clock.resume();
  await captureChart(page, 'forecast-clock-' + info.project.name);
  await slider.fill('-1');
  await pauseClock();
  await play.click();
  await page.clock.runFor(900);
  await expect(slider).toHaveValue('0');
  await expect(play).toBeVisible();
  await expect(back).toHaveCount(0);
  await expect(timeline.locator('time')).toHaveCount(0);
});

test('change and retain the timeline playback pace', async ({ page }, info) => {
  await page.clock.install();
  await page.goto('/');
  async function openWeather() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
  }
  await openWeather();
  const axis = page.getByRole('region', { name: 'Weather and history timeline' });
  const pace = axis.getByRole('combobox', { name: 'Timeline playback pace' });
  const slider = axis.getByLabel('Viewing time');
  await openTimeOptions(page);
  await pace.selectOption({ label: '48 h in 48 s' });
  await waitForChart(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5000);
  await axis.getByRole('button', { name: 'Play', exact: true }).click();
  await page.clock.runFor(2999);
  await expect(slider).toHaveValue('0');
  await page.clock.runFor(1);
  await expect(slider).toHaveValue('3');
  await axis.getByRole('button', { name: 'Pause', exact: true }).click();
  await captureChart(page, 'timeline-pace-' + info.project.name);
  await page.clock.resume();
  await page.reload();
  await openWeather();
  await openTimeOptions(page);
  await expect(pace).toHaveValue('3000');
});

test('step through recorded and forecast hours within the timeline limits', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const axis = page.getByRole('region', {
    name: 'Weather and history timeline',
  });
  const slider = axis.getByLabel('Viewing time');
  const jump = (name: string) =>
    axis.getByRole('button', { name, exact: true });
  const jumpPosition = () => jump('+6 h').evaluate(el => {
    const { x, y } = el.getBoundingClientRect();
    return { x, y };
  });
  await openTimeOptions(page);
  const initialPosition = await jumpPosition();
  await jump('+6 h').click();
  await expect(slider).toHaveValue('6');
  expect(await jumpPosition()).toEqual(initialPosition);
  await slider.fill('-22');
  await jump('−6 h').click();
  await expect(slider).toHaveValue('-24');
  await expect(jump('−6 h')).toBeDisabled();
  await jump('+6 h').click();
  await jump('+24 h').click();
  await expect(slider).toHaveValue('6');
  await slider.fill('44');
  await jump('+24 h').click();
  await expect(slider).toHaveValue('48');
  await expect(jump('+6 h')).toBeDisabled();
  await expect(jump('48 h')).toBeDisabled();
  await slider.fill('-12');
  await jump('48 h').click();
  await expect(slider).toHaveValue('48');
  await captureChart(page, 'timeline-jumps-' + info.project.name);
  await jump('Back to now').click();
  await expect(slider).toHaveValue('0');
});

test('pointer scrubbing snaps to frames and slow dragging selects an hour', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const slider = page.getByRole('slider', { name: 'Viewing time' });
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const x = (hour: number) => box.x + 8 + ((hour + 24) / 72) * (box.width - 16);
  const y = box.y + box.height / 2;
  await page.mouse.move(x(7), y);
  await page.mouse.down();
  await expect(slider).toHaveValue('6');
  // Move a single hour slowly enough to enter fine adjustment.
  await page.waitForTimeout(180);
  await page.mouse.move(x(8), y);
  await expect(slider).toHaveValue('8');
  await page.mouse.up();
  await slider.press('ArrowRight');
  await expect(slider).toHaveValue('9');
  await captureChart(page, 'precision-scrub-' + info.project.name);
});

test('touch the timeline to select a three-hour interval', async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, 'Requires a touch viewport');
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).tap();
  await page.getByRole('button', { name: 'Weather', exact: true }).tap();
  const slider = page.getByRole('slider', { name: 'Viewing time' });
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  await slider.tap({
    position: { x: 8 + ((box.width - 16) * 31) / 72, y: box.height / 2 },
  });
  await expect(slider).toHaveValue('6');
});

test('keep the selected time origin until returning to now', async ({ page }, info) => {
  const start = new Date('2026-12-10T12:00:00Z');
  await page.clock.setFixedTime(start);
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const axis = page.getByRole('region', { name: 'Weather and history timeline' });
  const slider = axis.getByLabel('Viewing time');
  const instant = axis.locator('time');
  await slider.fill('3');
  await page.clock.setFixedTime(new Date('2026-12-10T12:07:00Z'));
  await slider.fill('-3');
  await expect(instant).toHaveAttribute('datetime', '2026-12-10T09:00:00.000Z');
  await captureChart(page, 'recorded-clock-' + info.project.name);
  await axis.getByRole('button', { name: 'Back to now' }).click();
  await slider.fill('3');
  await expect(instant).toHaveAttribute('datetime', '2026-12-10T15:07:00.000Z');
});

test('stop timeline playback when browsing saved tracks', async ({ page }, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const axis = page.getByRole('region', { name: 'Weather and history timeline' });
  await axis.getByLabel('Viewing time').fill('-12');
  await axis.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Browse saved tracks' }).click();
  await expect(axis.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(axis.getByLabel('Viewing time')).toHaveValue('0');
  await expect(page.getByRole('complementary', { name: 'Recorded tracks' })).toBeVisible();
  await captureChart(page, 'browse-stopped-' + info.project.name);
});

test('UTC calendar labels stay aligned when scrubbing across a new year', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date('2026-12-31T23:00:00Z'));
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const dates = page.getByRole('group', { name: 'Timeline dates in UTC' });
  const labels = dates.locator('span');
  await expect(labels).toHaveText(['', 'Thu 31', 'Fri 1', 'Sat 2']);
  const slider = page.getByLabel('Viewing time', { exact: true });
  await slider.fill('24');
  await expect(labels).toHaveText(['', 'Thu 31', 'Fri 1', 'Sat 2']);
  await expect(page.locator('.time-axis time')).toHaveAttribute('datetime', '2027-01-01T23:00:00.000Z');
  await expect(slider).toHaveAttribute('aria-valuetext', /Forecast, 24 hours ahead, .*1 Jan 2027.*23:00 UTC/);
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', /History, 24 hours ago, .*30 Dec 2026.*23:00 UTC/);
  await slider.fill('-1');
  await expect(slider).toHaveAttribute('aria-valuetext', /History, 1 hour ago,/);
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Now');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', /Forecast, 1 hour ahead, .*1 Jan 2027.*00:00 UTC/);
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    expect((await slider.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await captureChart(page, 'utc-calendar-' + info.project.name);
});

test('replay positions on both sides of the date line', async ({ page }, info) => {
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    let ownVessel: string | undefined;
    const server = socket.connectToServer();
    server.onMessage(raw => {
      if (typeof raw !== 'string') return socket.send(raw);
      const frame = JSON.parse(raw);
      if (frame.self) ownVessel = frame.self;
      if (frame.context === ownVessel || frame.context === 'vessels.self') {
        for (const update of frame.updates ?? []) {
          for (const field of update.values ?? []) {
            if (field.path === 'navigation.position') field.value = { longitude: 179.98, latitude: 0 };
          }
        }
      }
      socket.send(JSON.stringify(frame));
    });
  });
  await page.route('**/signalk/v2/api/history/values?**', route => {
    const query = new URL(route.request().url()).searchParams;
    const time = Date.parse(query.get('from')!) + 7200000;
    return route.fulfill({ json: {
      context: query.get('context'),
      values: [{ path: 'navigation.position' }],
      data: [
        [new Date(time - 10000).toISOString(), [179.96, -0.02]],
        [new Date(time).toISOString(), [-179.99, 0.02]],
        [new Date(time + 10000).toISOString(), [-179.94, 0.04]],
      ],
    } });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByLabel('Viewing time').fill('-2');
  await expect(page.getByText(/Track to selected fix/)).toContainText('3.84 nm');
  await expect(page.getByLabel('Selected recorded fix')).toBeInViewport();
  await captureChart(page, 'dateline-replay-' + info.project.name);
});