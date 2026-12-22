import { expect, test } from '@playwright/test';
import {
  defaultTrafficFilters,
  readTrafficFilters,
} from '../src/traffic-filters';
import { captureChart, showChartControls } from './capture';

test('load only supported values from saved traffic filters', () => {
  for (const saved of [
    null,
    '',
    'broken JSON',
    'null',
    '{"range":4,"movingOnly":"true"}',
  ]) {
    expect(readTrafficFilters(saved)).toEqual(defaultTrafficFilters);
  }
  expect(
    readTrafficFilters('{"range":6,"movingOnly":true,"threatsOnly":true}'),
  ).toEqual({
    range: 6,
    movingOnly: true,
    threatsOnly: true,
  });
});

test('filter the contact drawer and keep its selected inspector available', async ({
  page,
  request,
}, info) => {
  const self = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    function report(
      context: string,
      latitude: number,
      longitude: number,
      speed: number,
      course: number,
      name?: string,
    ) {
      const values = [
        { path: 'navigation.position', value: { latitude, longitude } },
        { path: 'navigation.speedOverGround', value: speed },
        { path: 'navigation.courseOverGroundTrue', value: course },
        ...(name ? [{ path: 'name', value: name }] : []),
      ];
      route.send(
        JSON.stringify({
          context,
          updates: [{ timestamp: new Date().toISOString(), values }],
        }),
      );
    }
    upstream.onMessage((message) => {
      const packet = JSON.parse(message.toString());
      if (packet.context !== self && packet.context?.startsWith('vessels.'))
        return;
      if (
        packet.context !== self ||
        !packet.updates?.some((update: { values?: { path: string }[] }) =>
          update.values?.some(({ path }) => path === 'navigation.position'),
        )
      ) {
        route.send(message);
        return;
      }
      report(self, 9.38, -79.95, 3, 0);
      report(
        'vessels.urn:mrn:imo:mmsi:123456788',
        9.398,
        -79.94727,
        1,
        Math.PI,
        'Near cargo',
      );
      report(
        'vessels.urn:mrn:imo:mmsi:123456789',
        9.47,
        -79.95,
        1,
        Math.PI,
        'Distant cargo',
      );
      report(
        'vessels.urn:mrn:imo:mmsi:123456787',
        9.383,
        -79.94,
        0,
        0,
        'Moored launch',
      );
    });
  });

  await page.goto('/');
  await showChartControls(page);
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const list = panel.getByRole('group', { name: 'Reported contacts' });
  const rows = list.getByRole('button');
  const filters = panel.getByRole('button',{name:'Traffic filters'});
  const menu = page.getByRole('dialog',{name:'Traffic filters'});
  const close = menu.getByRole('button',{name:'Close traffic filters'});
  const range = menu.getByLabel('Range limit');
  const moving = menu.getByLabel('Moving only');
  const threats = menu.getByLabel('Threats only');
  const near = list.getByRole('button', { name: /Near cargo/ });
  await page.locator('.traffic-toggle').click();
  await expect(rows).toHaveCount(3);
  await list.getByRole('button', { name: /Distant cargo/ }).click();
  await filters.click();
  await expect(range).toHaveValue('0');
  await range.selectOption('3');
  await close.click();
  await expect(rows).toHaveCount(2);
  await expect(filters).toContainText('2 of 3 contacts');
  await expect(
    panel.getByRole('heading', { name: 'Distant cargo' }),
  ).toBeVisible();
  await expect(
    panel.getByRole('group', { name: 'Browse contacts' }),
  ).toHaveCount(0);
  await filters.click();
  await moving.check();
  await close.click();
  await expect(rows).toHaveCount(1);
  await expect(near).toBeVisible();
  await filters.click();
  await range.selectOption('6');
  await expect(menu).toContainText('2 of 3 contacts');
  await threats.check();
  await close.click();
  await expect(rows).toHaveCount(1);
  await expect(near).toBeVisible();
  await near.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-contact-filters-' + info.project.name);

  await page.reload();
  await showChartControls(page);
  await page.locator('.traffic-toggle').click();
  await expect(rows).toHaveCount(1);
  await filters.click();
  await expect(range).toHaveValue('6');
  await expect(moving).toBeChecked();
  await expect(threats).toBeChecked();
  await close.click();
  await panel.getByLabel('Traffic limits').selectOption('anchor');
  await expect(list.getByText('No contacts match the filters')).toBeVisible();
});