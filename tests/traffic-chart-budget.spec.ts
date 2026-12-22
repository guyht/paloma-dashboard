import { expect, test } from '@playwright/test';
import { chooseTrafficChartTargets } from '../src/traffic-chart-budget';
import type { TrafficContact } from '../src/traffic';
import { captureChart, showChartControls } from './capture';

function fleet(count: number) {
  return Array.from({ length: count }, (_, index): TrafficContact => ({
    target: {
      id: String(index),
      name: `Contact ${index}`,
      time: 1000,
      position: [0, index / 1000],
    },
    motion: 'Moving',
    assessment: 'clear',
    metrics: { range: index * 100 },
  }));
}

test('draw nearby contacts without dropping threats or the selected vessel', () => {
  const contacts = fleet(70);
  contacts[67].assessment = 'caution';
  contacts[69].assessment = 'danger';
  const targets = contacts.map((contact) => contact.target);
  const byId = new Map(contacts.map((contact) => [contact.target.id, contact]));
  const chartIds = chooseTrafficChartTargets(targets, byId, [0, 0], '68').map(
    (target) => target.id,
  );
  expect(chartIds).toHaveLength(60);
  expect(chartIds).toEqual(
    expect.arrayContaining(['0', '56', '67', '68', '69']),
  );
  expect(chartIds).not.toContain('57');
});

test('preserve every relevant alert even when threats alone exceed the normal budget', () => {
  const contacts = fleet(75);
  contacts.forEach((contact, index) => {
    if (index >= 5) contact.assessment = 'caution';
  });
  const targets = contacts.map((contact) => contact.target);
  const byId = new Map(contacts.map((contact) => [contact.target.id, contact]));
  const selected = chooseTrafficChartTargets(targets, byId, undefined, '0');
  expect(selected).toHaveLength(71);
  expect(selected.map((target) => target.id)).toContain('0');
  expect(selected.map((target) => target.id)).not.toContain('4');
});

test('report the chart budget while keeping distant contacts in the drawer', async ({
  page,
  request,
}, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    const timestamp = new Date().toISOString();
    function report(
      context: string,
      latitude: number,
      longitude: number,
      speed: number,
      course: number,
      name?: string,
    ) {
      socket.send(
        JSON.stringify({
          context,
          updates: [
            {
              timestamp,
              values: [
                { path: 'navigation.position', value: { latitude, longitude } },
                { path: 'navigation.speedOverGround', value: speed },
                { path: 'navigation.courseOverGroundTrue', value: course },
                ...(name ? [{ path: 'name', value: name }] : []),
              ],
            },
          ],
        }),
      );
    }
    report(vessel, 9.38, -79.95, 3, 0);
    for (let i = 0; i < 65; i++)
      report(
        `vessels.dock-${i}`,
        9.38,
        -79.96 - i * 0.00008,
        0,
        0,
        `Dock vessel ${i}`,
      );
    report('vessels.incoming', 9.399, -79.94727, 1, Math.PI, 'Incoming ferry');
  });

  await page.goto('/');
  await showChartControls(page);
  const chart = page.getByRole('region', { name: 'Vessel position map' });
  const danger = page.getByRole('button', {
    name: 'Inspect Incoming ferry',
    exact: true,
  });
  const remote = page.getByRole('button', {
    name: 'Inspect Dock vessel 64',
    exact: true,
  });
  await expect(chart).toHaveAttribute('data-chart-contacts', '60');
  const budget = chart.locator('.traffic-render-count');
  await expect(budget).toBeVisible();
  const tight = await page.evaluate(() => matchMedia('(max-width: 850px), (max-height: 500px)').matches);
  await expect(budget).toHaveText(tight ? 'AIS 60 of 66' : 'AIS chart · 60 of 66 contacts', { useInnerText: true });
  await expect(danger).toHaveAttribute('data-assessment', 'danger');
  await expect(remote).toHaveCount(0);
  await page.locator('.traffic-toggle').click();
  const traffic = page.getByRole('complementary', { name: 'AIS traffic' });
  const rows = traffic
    .getByRole('group', { name: 'Reported contacts' })
    .getByRole('button');
  await expect(rows).toHaveCount(66);
  await rows.filter({ hasText: /Dock vessel 64/ }).click();
  await expect(remote).toHaveAttribute('aria-pressed', 'true');
  await expect(chart).toHaveAttribute('data-chart-contacts', '60');
  await captureChart(page, 'ais-chart-contact-budget-' + info.project.name);
});
