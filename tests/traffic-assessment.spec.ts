import { expect, test } from '@playwright/test';
import {
  assessTraffic,
  assessTrafficContacts,
  sortTrafficContacts,
  type Target,
} from '../src/traffic';
import { captureChart, waitForChart } from './capture';

const encounter = {
  range: 2000,
  bearing: 8,
  cpa: 300,
  seconds: 500,
  rangeRate: -4,
};

test('apply both closest approach limits and require fresh motion', () => {
  expect(assessTraffic(encounter, 'Moving', 'coastal', 3)).toBe('danger');
  expect(assessTraffic(encounter, 'Moving', 'inshore', 3)).toBe('caution');
  expect(
    assessTraffic({ ...encounter, seconds: 600 }, 'Moving', 'coastal', 3),
  ).toBe('caution');
  expect(
    assessTraffic({ ...encounter, seconds: 1200 }, 'Moving', 'coastal', 3),
  ).toBe('clear');
  expect(
    assessTraffic({ ...encounter, cpa: 0.5 * 1852 }, 'Moving', 'coastal', 3),
  ).toBe('clear');
  expect(
    assessTraffic({ ...encounter, rangeRate: 2 }, 'Moving', 'coastal', 3),
  ).toBe('clear');
  expect(assessTraffic(encounter, 'Stale fix', 'coastal', 3)).toBe('unknown');
  expect(assessTraffic(encounter, 'Motion unknown', 'coastal', 3)).toBe(
    'unknown',
  );
  expect(
    assessTraffic(
      { range: 2000, bearing: 8, reason: 'Contact course unavailable' },
      'Moving',
      'coastal',
      3,
    ),
  ).toBe('unknown');
});

test('use range while anchored or below half a knot and sort alerts first', () => {
  expect(
    assessTraffic(
      { range: 185, bearing: 8, reason: 'Contact course unavailable' },
      'Stationary',
      'anchor',
    ),
  ).toBe('danger');
  expect(
    assessTraffic(
      { range: 200, bearing: 8, reason: 'Contact course unavailable' },
      'Moving',
      'coastal',
      0.25,
    ),
  ).toBe('caution');
  expect(
    assessTraffic(
      { range: 600, bearing: 8, reason: 'Contact course unavailable' },
      'Moving',
      'anchor',
    ),
  ).toBe('clear');
  expect(
    assessTraffic(
      { range: 100, bearing: 8, reason: 'Contact course unavailable' },
      'Motion unknown',
      'anchor',
    ),
  ).toBe('unknown');
  const base: Target = {
    id: 'base',
    name: 'Contact',
    time: 1000,
    position: [0, 0.018],
    speed: 1,
    course: Math.PI,
  };
  const entries: Target[] = [
    { ...base, id: 'stale', time: -240000 },
    { ...base, id: 'caution', position: [0.005, 0.014] },
    { ...base, id: 'danger later', position: [0.0027, 0.018] },
    { ...base, id: 'danger earlier', position: [0.0027, 0.012] },
    { ...base, id: 'clear', position: [0.012, 0.014] },
  ];
  expect(
    sortTrafficContacts(
      assessTrafficContacts(entries, 1000, [0, 0], 3, 0),
      'priority',
    ).map(({ target }) => target.id),
  ).toEqual(['danger earlier', 'danger later', 'caution', 'clear', 'stale']);
});

test('inspect AIS assessments and remember the selected preset', async ({
  page,
  request,
}, info) => {
  const self = await (await request.get('/signalk/v1/api/self')).json();
  let contactSpeed: number | null = 1;
  let crossingAhead = false;
  let passingClear = false;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => {
      const packet = JSON.parse(message.toString());
      if (
        packet.context !== self ||
        !packet.updates?.some((update: { values?: { path: string }[] }) =>
          update.values?.some(({ path }) => path === 'navigation.position'),
        )
      ) {
        route.send(message);
        return;
      }
      const timestamp = new Date().toISOString();
      route.send(
        JSON.stringify({
          context: self,
          updates: [
            {
              timestamp,
              values: [
                {
                  path: 'navigation.position',
                  value: { longitude: -79.95, latitude: 9.38 },
                },
                { path: 'navigation.speedOverGround', value: 3 },
                { path: 'navigation.courseOverGroundTrue', value: 0 },
              ],
            },
          ],
        }),
      );
      route.send(
        JSON.stringify({
          context: 'vessels.urn:mrn:imo:mmsi:123456788',
          updates: [
            {
              timestamp,
              values: [
                { path: 'name', value: 'Test cargo' },
                {
                  path: 'navigation.position',
                  value: crossingAhead
                    ? { longitude: -79.95912, latitude: 9.38989 }
                    : {
                        longitude: passingClear ? -79.93365 : -79.94727,
                        latitude: 9.398,
                      },
                },
                { path: 'navigation.speedOverGround', value: contactSpeed },
                {
                  path: 'navigation.courseOverGroundTrue',
                  value: crossingAhead ? Math.PI / 2 : Math.PI,
                },
              ],
            },
          ],
        }),
      );
    });
  });
  await page.goto('/');
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const cargo = panel.getByRole('button', { name: /Test cargo/ });
  const preset = panel.getByLabel('Traffic limits');
  const marker = page.getByRole('button', { name: 'Inspect Test cargo' });
  const badge = page.locator('.traffic-toggle .traffic-count');
  const mapLabel = page
    .locator('.traffic-chart-label')
    .filter({ hasText: 'Test cargo' });
  async function openContact() {
    await marker.click();
    await page.getByRole('button',{name:'Open in Traffic'}).click();
    await expect(
      panel.getByRole('heading', { name: 'Test cargo' }),
    ).toBeVisible();
  }
  await waitForChart(page);
  if (info.project.name.startsWith('phone'))
    await expect(page.getByRole('button', { name: 'Show controls', exact: true })).toBeVisible();
  await expect(mapLabel).toHaveText('Test cargo · CPA 0.16 nm');
  await expect(mapLabel).toHaveAttribute('data-assessment', 'danger');
  await captureChart(page, 'ais-threat-chart-label-' + info.project.name);
  await openContact();
  await expect(mapLabel).toHaveCount(0);
  await expect(preset).toHaveValue('coastal');
  await expect(cargo.locator('[data-assessment]')).toHaveText('Danger');
  await expect(panel.locator('section [data-assessment]')).toHaveText('Danger');
  await expect(marker).toHaveAttribute('data-assessment', 'danger');
  await expect(marker).toHaveAttribute('aria-description', 'Danger');
  await expect(badge).toHaveText('1');
  await expect(badge).toHaveAttribute('data-assessment', 'danger');
  if (info.project.name.startsWith('phone')) {
    const trafficButton = page.getByRole('button', {
      name: 'Traffic 1 · 1 danger, 0 caution',
    });
    const navigationIcon = trafficButton.locator('svg');
    await expect(navigationIcon).toBeVisible();
    const { count, icon, button } = await trafficButton.evaluate((element) => ({
      count: element
        .querySelector('.traffic-count')!
        .getBoundingClientRect()
        .toJSON(),
      icon: element.querySelector('svg')!.getBoundingClientRect().toJSON(),
      button: element.getBoundingClientRect().toJSON(),
    }));
    expect(count.top).toBeGreaterThanOrEqual(button.top);
    expect(count.bottom).toBeLessThan(button.bottom);
    expect(count.top).toBeLessThan(icon.bottom);
    expect(icon.height).toBe(20);
  }
  const border = () =>
    marker.evaluate(
      (element) => getComputedStyle(element, '::before').borderTopStyle,
    );
  await expect.poll(border).toBe('solid');
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  await zoom.click();
  await zoom.click();
  await preset.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-chart-alerts-' + info.project.name);
  await preset.selectOption('inshore');
  await expect(cargo.locator('[data-assessment]')).toHaveText('Caution');
  await expect(marker).toHaveAttribute('data-assessment', 'caution');
  await expect(badge).toHaveAttribute('data-assessment', 'caution');
  await expect.poll(border).toBe('dashed');
  await page.reload();
  await openContact();
  await expect(preset).toHaveValue('inshore');
  await expect(cargo.locator('[data-assessment]')).toHaveText('Caution');
  await preset.selectOption('anchor');
  await expect(
    panel.getByText('Range · Danger <0.10 nm · Caution <0.30 nm'),
  ).toBeVisible();
  await expect(cargo.locator('[data-assessment]')).toHaveText(
    'Outside alert limits',
  );
  await expect(badge).toHaveCount(0);
  contactSpeed = null;
  await expect(cargo.locator('[data-assessment]')).toHaveText(
    'Assessment unavailable',
  );
  await expect(marker).toHaveAttribute('data-assessment', 'unknown');
  await expect(marker).not.toHaveAttribute('aria-description');

  await preset.selectOption('coastal');
  crossingAhead = true;
  contactSpeed = 5;
  const crossing = panel
    .getByText('Projected crossing', { exact: true })
    .locator('..')
    .locator('dd');
  await expect(crossing).toHaveText('0.27 nm ahead · 3 min');
  await expect(marker).toHaveAttribute('data-assessment', 'danger');
  await crossing.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-crossing-ahead-' + info.project.name);

  crossingAhead = false;
  passingClear = true;
  contactSpeed = 1;
  const hold = panel.getByText('Holding alert while the encounter clears');
  await expect(hold).toBeVisible();
  await expect(marker).toHaveAttribute('data-assessment', 'danger');
  await hold.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-alert-hold-' + info.project.name);
  contactSpeed = null;
  await expect(hold).toHaveCount(0);
  await expect(marker).toHaveAttribute('data-assessment', 'unknown');
});
