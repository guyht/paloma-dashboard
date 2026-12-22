import { expect, test } from '@playwright/test';
import { TrafficIncidents } from '../src/traffic-incidents';
import {
  relativeMotion,
  type TrafficAssessment,
  type TrafficContact,
} from '../src/traffic';
import { captureChart, showChartControls } from './capture';
import { installAudioProbe } from './audio-probe';

function contact(
  id: string,
  assessment: TrafficAssessment,
  seconds = 300,
): TrafficContact {
  return {
    target: {
      id,
      name: id,
      time: 1000,
      position: [0, 0],
      speed: 3,
      course: Math.PI,
    },
    motion: assessment === 'unknown' ? 'Stale fix' : 'Moving',
    assessment,
    metrics:
      assessment === 'unknown' ? undefined : { range: 700, cpa: 100, seconds },
  };
}

test('plot the current, closest and six-minute relative positions from the same motion', () => {
  const motion = relativeMotion(
    [0, 0],
    [0.01, 0],
    0,
    undefined,
    4,
    Math.PI * 1.5,
  );
  expect(motion.track?.contact.east).toBeCloseTo(1111.95, 1);
  expect(motion.track?.closest.east).toBeCloseTo(0);
  expect(motion.track?.sixMinutes.east).toBeCloseTo(1111.95 - 1440, 1);
  expect(motion.track?.sixMinutes.north).toBeCloseTo(0);
  expect(
    relativeMotion([0, 0], [0.01, 0], undefined, undefined, 4, Math.PI).track,
  ).toBeUndefined();
});

test('retain danger until clearance and acknowledgement while prioritising live danger', () => {
  const tracker = new TrafficIncidents();
  let incidents = tracker.update(
    [contact('B', 'danger'), contact('A', 'danger', 100)],
    'vessel',
    'approach',
  );
  expect(incidents.map((item) => item.id)).toEqual(['A', 'B']);
  incidents = tracker.acknowledge('B', 5000);
  expect(incidents[1].silencedUntil).toBe(65_000);
  incidents = tracker.update(
    [contact('B', 'danger'), contact('A', 'clear')],
    'vessel',
    'approach',
  );
  expect(incidents.map((item) => [item.id, item.state])).toEqual([
    ['B', 'danger'],
    ['A', 'cleared'],
  ]);
  incidents = tracker.update(
    [contact('B', 'caution'), contact('A', 'clear')],
    'vessel',
    'range',
  );
  expect(incidents.map((item) => item.id)).toEqual(['A']);
  expect(tracker.acknowledge('A', 66_000)).toEqual([]);
});

test('withhold new danger for missing input and reset incidents when the vessel changes', () => {
  const tracker = new TrafficIncidents();
  expect(
    tracker.update([contact('A', 'unknown')], 'vessel', 'approach'),
  ).toEqual([]);
  expect(
    tracker.update([contact('A', 'danger')], 'vessel', 'range')[0].basis,
  ).toBe('range');
  expect(
    tracker.update([contact('A', 'unknown')], 'vessel', 'range')[0].state,
  ).toBe('unavailable');
  expect(tracker.update([], 'another vessel', 'range')).toEqual([]);
});

test('queue AIS danger while a critical anchor alarm is displayed', async ({
  page,
  request,
}, info) => {
  await installAudioProbe(page);
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const time = new Date();
  const timestamp = time.toISOString();
  await page.clock.setFixedTime(time);
  let anchorDistance = 23;
  let initialContactSpeed: number | null = 1;
  let reportContact!: (speed: number | null) => void;
  await page.route('**/hoekens-anchor-alarm/sessions', (route) =>
    route.fulfill({
      json: {
        sessions: [
          {
            id: 'ais-anchor-watch',
            droppedAt: new Date(time.getTime() - 60000).toISOString(),
          },
        ],
      },
    }),
  );
  await page.route('**/vessels/self/navigation/anchor', (route) =>
    route.fulfill({
      json: {
        state: { value: 'on', $source: 'hoekens-anchor-alarm' },
        position: { value: { longitude: -79.951, latitude: 9.38 } },
        watchZone: { value: { type: 'circle', radius: 45 } },
        currentRadius: { value: anchorDistance, timestamp },
      },
    }),
  );
  await page.route('**/notifications/navigation/anchor', (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    socket.send(
      JSON.stringify({
        context: vessel,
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
    reportContact = (speed) =>
      socket.send(
        JSON.stringify({
          context: 'vessels.urn:mrn:imo:mmsi:123456788',
          updates: [
            {
              timestamp,
              values: [
                { path: 'name', value: 'Harbour ferry' },
                {
                  path: 'navigation.position',
                  value: { longitude: -79.94727, latitude: 9.398 },
                },
                { path: 'navigation.speedOverGround', value: speed },
                { path: 'navigation.courseOverGroundTrue', value: Math.PI },
              ],
            },
          ],
        }),
      );
    reportContact(initialContactSpeed);
  });

  await page.goto('/');
  const anchor = page.getByRole('region', { name: 'Anchor watch' });
  const ais = page.getByRole('region', { name: 'AIS advisory' });
  const output = page.locator('body');
  const traffic = page.getByRole('complementary', { name: 'AIS traffic' });
  const acknowledge = ais.getByRole('button', {
    name: 'Acknowledge AIS',
    exact: true,
  });
  await expect(anchor.getByText('Watch armed', { exact: true })).toBeVisible();
  await expect(ais).toContainText('AIS danger');
  await expect(ais).toContainText('CPA 0.16 nm in 8 min');
  await expect(output).not.toHaveAttribute('data-tones');
  await ais.getByRole('button', { name: 'Harbour ferry' }).click();
  await expect(
    page.getByRole('heading', { name: 'Harbour ferry' }),
  ).toBeVisible();
  const plot = traffic.getByRole('img', {
    name: /Relative motion of the contact/,
  });
  await expect
    .poll(() =>
      plot.evaluate((element) => {
        const canvas = element.querySelector('canvas');
        if (!canvas?.width || !canvas.height) return false;
        const pixel = canvas
          .getContext('2d')
          ?.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
        return pixel?.[3] === 255;
      }),
    )
    .toBe(true);
  await plot.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-relative-motion-' + info.project.name);
  await captureChart(page, 'ais-danger-banner-' + info.project.name);
  await traffic.getByRole('button', { name: 'Enable traffic sound' }).click();
  const soundStatus = traffic.getByText('Traffic sound enabled', {
    exact: true,
  });
  await expect(soundStatus).toBeVisible();
  await expect(output).toHaveAttribute('data-tones', '3');
  await captureChart(page, 'ais-traffic-sound-' + info.project.name);

  anchorDistance = 55;
  await expect(anchor.getByRole('alert')).toHaveText('Outside watch radius');
  await expect(ais).toHaveCount(0);
  await expect(output).toHaveAttribute('data-stopped-tones', '3');
  anchorDistance = 23;
  await expect(ais).toContainText('AIS danger');
  await expect(output).toHaveAttribute('data-tones', '6');
  reportContact(null);
  await expect(ais).toContainText('AIS assessment unavailable');
  await expect(plot).toHaveCount(0);
  await acknowledge.click();
  await expect(ais).toHaveCount(0);
  reportContact(1);
  await expect(output).toHaveAttribute('data-tones', '9');
  await acknowledge.click();
  await expect(
    ais.getByRole('button', { name: 'Acknowledged', exact: true }),
  ).toBeDisabled();
  await expect(ais).toContainText('AIS danger');
  await expect(output).toHaveAttribute('data-stopped-tones', '9');
  reportContact(null);
  await expect(ais).toHaveCount(0);
  await traffic.getByRole('button', { name: 'Disable traffic sound' }).click();
  await expect(soundStatus).toHaveCount(0);
  await expect(
    traffic.getByRole('button', { name: 'Enable traffic sound' }),
  ).toBeVisible();

  const logControl = traffic
    .locator('summary')
    .filter({ hasText: 'Recent AIS alerts' });
  const log = traffic.getByRole('list', { name: 'Recent AIS alerts' });
  await logControl.click();
  await expect(log.getByRole('listitem')).toHaveCount(2);
  await expect(log.getByText(/Acknowledged .*UTC/)).toHaveCount(2);
  await expect(
    log.getByText('CPA 0.16 nm · 8 min', { exact: true }),
  ).toHaveCount(2);
  await log.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-recent-alerts-' + info.project.name);

  initialContactSpeed = null;
  await page.reload();
  await showChartControls(page);
  await page.getByRole('button',{name:/^AIS .*Traffic/}).click();
  await logControl.click();
  await expect(log.getByRole('listitem')).toHaveCount(2);
  await expect(log.getByText(/Acknowledged .*UTC/)).toHaveCount(2);
});
