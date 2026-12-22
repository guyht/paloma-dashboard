import { test, expect } from '@playwright/test';
import {
  courseVectors,
  assessTrafficContacts,
  sortTrafficContacts,
  relativeMotion,
  recent,
  targetsFrom,
  targetState,
} from '../src/traffic';
import { captureChart, showChartControls } from './capture';
test('sort AIS contacts by approach or range with stale reports last', () => {
  const base = {
    time: 1000,
    speed: 5,
    course: Math.PI * 1.5,
    position: [0.01, 0] as [number, number],
  };
  const targets = [
    {
      ...base,
      id: 'near',
      name: 'Near',
      position: [0, 0.001] as [number, number],
      course: 0,
    },
    { ...base, id: 'old', name: 'Old', time: -200000 },
    { ...base, id: 'far', name: 'Far' },
  ];
  const contacts = assessTrafficContacts(targets, 1000, [0, 0], 0, undefined);
  const sorted = (order: 'cpa' | 'range' | 'seconds') =>
    sortTrafficContacts(contacts, order).map((row) => row.target.id);
  expect(sorted('cpa')).toEqual(['far', 'near', 'old']);
  expect(sorted('range')).toEqual(['near', 'far', 'old']);
  expect(sorted('seconds')).toEqual(['near', 'far', 'old']);
  expect(
    assessTrafficContacts(targets, 1000, undefined, 0, undefined).every(
      (row) => !row.metrics,
    ),
  ).toBe(true);
});
test('calculate signed range rate along the line between vessels', () => {
  const own: [number, number] = [0, 0];
  const east: [number, number] = [0.01, 0];
  expect(
    relativeMotion(own, east, 2, Math.PI / 2, 3, 1.5 * Math.PI).rangeRate,
  ).toBeCloseTo(-5);
  expect(
    relativeMotion(own, east, 2, Math.PI / 2, 3, Math.PI / 2).rangeRate,
  ).toBeCloseTo(1);
  expect(relativeMotion(own, east, 0, undefined, 5, 0).rangeRate).toBeCloseTo(
    0,
  );
  expect(relativeMotion(own, east, 0, undefined, 0).rangeRate).toBe(0);
  expect(
    relativeMotion(own, own, 0, undefined, 3, 0).rangeRate,
  ).toBeUndefined();
  expect(
    relativeMotion(own, east, 2, undefined, 3, 0).rangeRate,
  ).toBeUndefined();
});
test('project moving contacts along course over ground at the chosen duration', () => {
  const contact = {
    id: 'east',
    name: 'Eastbound',
    position: [179.99, 0] as [number, number],
    speed: 10,
    course: Math.PI / 2,
    heading: Math.PI,
    time: 1000,
  };
  const contacts = [
    contact,
    { ...contact, speed: 0 },
    { ...contact, course: undefined },
    { ...contact, time: -200000 },
  ];
  for (const minutes of [3, 6, 12]) {
    const { features } = courseVectors(contacts, 1000, minutes);
    expect(features.map((feature) => feature.properties?.kind)).toEqual([
      'course',
      'endpoint',
      'heading',
    ]);
    const [course, endpoint, heading] = features.map(
      (feature) => feature.geometry,
    );
    if (course.type !== 'LineString' || heading.type !== 'LineString')
      throw Error('Course or heading vector unavailable');
    const [lon, lat] = course.coordinates[1];
    expect(lat).toBeCloseTo(0, 5);
    expect(lon).toBeCloseTo(179.99 + (minutes * 600) / 111195, 5);
    expect(endpoint).toEqual({
      type: 'Point',
      coordinates: course.coordinates[1],
    });
    expect(heading.coordinates[1][0]).toBeCloseTo(179.99, 5);
    expect(heading.coordinates[1][1]).toBeCloseTo(-(minutes * 600) / 111195, 5);
  }
  const nearlyNorth = courseVectors(
    [{ ...contact, course: Math.PI / 180, heading: (359 * Math.PI) / 180 }],
    1000,
    6,
  );
  expect(
    nearlyNorth.features.map((feature) => feature.properties?.kind),
  ).toEqual(['course', 'endpoint']);
  expect(courseVectors(contacts, 1000, 0).features).toHaveLength(0);
});
test('relative motion, passing targets and stale reports', () => {
  const approach = relativeMotion([0, 0], [0.01, 0], 0, 0, 5, Math.PI * 1.5);
  expect(approach.seconds).toBeCloseTo(222.39, 1);
  expect(approach.cpa).toBeCloseTo(0, 3);
  expect(relativeMotion([0, 0], [0.01, 0], 0, 0, 5, Math.PI / 2).seconds).toBe(
    0,
  );
  expect(relativeMotion([0, 0], [0.01, 0], 2, 0, 2, 0).seconds).toBeUndefined();
  expect(recent(100, 200000)).toBe(false);
  expect(
    targetsFrom(
      {
        v: {
          'navigation.position': {
            value: { latitude: 0, longitude: 0 },
            time: 1,
          },
        },
      },
      2000000,
    ),
  ).toEqual([]);
});
test('calculate approach with a stopped vessel and no reported course', () => {
  const west = [0, 0] as [number, number];
  const east = [0.01, 0] as [number, number];
  for (const [own, target] of [
    [
      relativeMotion(west, east, 0, undefined, 5, 1.5 * Math.PI),
      'stopped own boat',
    ],
    [
      relativeMotion(west, east, 5, Math.PI / 2, 0, undefined),
      'stopped contact',
    ],
  ] as const) {
    expect(own.seconds, target).toBeCloseTo(222.39, 1);
    expect(own.cpa, target).toBeCloseTo(0, 3);
  }
  expect(relativeMotion(west, east, 0, undefined, 1).cpa).toBeUndefined();
  expect(relativeMotion(west, east, 0, undefined, 0).seconds).toBeUndefined();
});
test('explain omitted closest approaches and retain range with invalid motion', () => {
  const own: [number, number] = [0, 0];
  const contact: [number, number] = [0.01, 0];
  for (const course of [undefined, NaN, Infinity]) {
    const result = relativeMotion(own, contact, 3, course, 4, 0);
    expect(result.reason).toBe('Own vessel course unavailable');
    expect(result.cpa).toBeUndefined();
    expect(result.range).toBeGreaterThan(1000);
    expect(relativeMotion(own, contact, 3, 0, 4, course).reason).toBe(
      'Contact course unavailable',
    );
  }
  expect(relativeMotion(own, contact, 0, NaN, 3, Math.PI).cpa).toBeDefined();
  expect(relativeMotion(own, contact, 0, undefined, 0).reason).toBe(
    'Relative speed too low',
  );
});
test('recover closest approach when own course returns', async ({
  page,
  request,
}, info) => {
  const self = await (await request.get('/signalk/v1/api/self')).json();
  let missingCourse = true;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => {
      const packet = JSON.parse(message.toString());
      if (missingCourse && packet.context === self) {
        for (const update of packet.updates ?? []) {
          for (const field of update.values ?? []) {
            if (field.path === 'navigation.courseOverGroundTrue')
              field.value = null;
            if (field.path === 'navigation.speedOverGround') field.value = 3;
          }
        }
      }
      route.send(JSON.stringify(packet));
    });
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Inspect Crossing simulator' })
    .click();
  await page.getByRole('button',{name:'Open in Traffic'}).click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const reading = (label: string) =>
    panel.getByText(label, { exact: true }).locator('..').locator('dd');
  await expect(reading('Closest approach unavailable')).toHaveText(
    'Own vessel course unavailable',
  );
  await expect(reading('Range')).toContainText('nm');
  await expect(reading('CPA')).toHaveText('—');
  const label = page.locator('.selected-contact-label');
  await expect(label).toContainText('kn');
  await expect(label).not.toContainText('CPA');
  await reading('Closest approach unavailable').scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-own-course-' + info.project.name);
  missingCourse = false;
  await expect(reading('CPA')).toHaveText(/\d (?:m|nm)$/, { timeout: 15000 });
  await expect(label).toContainText('CPA ');
  await panel.getByRole('button', { name: 'Center on contact' }).click();
  await captureChart(page, 'ais-chart-approach-' + info.project.name);
  await expect(reading('Closest approach unavailable')).toHaveCount(0);
});
test('inspect a crossing vessel on the live chart', async ({ page }, info) => {
  test.slow();
  await page.goto('/');
  await showChartControls(page);
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  await page.locator('.traffic-toggle').click();
  await panel
    .getByRole('group', { name: 'Reported contacts' })
    .getByRole('button', { name: /Crossing simulator/ })
    .click();
  await expect(panel.getByText('CPA', { exact: true })).toBeVisible();
  await expect(
    panel.getByText('Range', { exact: true }).locator('..').locator('dd'),
  ).toContainText('nm');
  await expect(panel).toContainText('MMSI 999000001');
  const aisClass = panel.getByText('AIS class', { exact: true }).locator('..');
  await expect(aisClass.locator('dd')).toHaveText('A');
  await aisClass.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-class-' + info.project.name);
  await expect(
    panel.getByRole('group', { name: 'Browse contacts' }),
  ).toHaveCount(0);
  await expect(panel).toContainText('Bearing true');
  await expect(panel.getByText('Big Bay', { exact: true })).toBeVisible();
  await expect(panel.getByText('motoring', { exact: true })).toBeVisible();
  await expect(panel.getByText('0.0°/min', { exact: true })).toBeVisible();
  const reportedEta = panel
    .getByText('Reported ETA', { exact: true })
    .locator('..')
    .locator('dd');
  await expect(reportedEta).toHaveText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
  for (const [label, value] of [
    ['Length overall', '38.5 m'],
    ['Beam', '9.4 m'],
    ['Reported draft', '3.2 m'],
  ]) {
    await expect(
      panel.getByText(label, { exact: true }).locator('..').locator('dd'),
    ).toHaveText(value);
  }
  await panel
    .getByText('Reported draft', { exact: true })
    .scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-dimensions-' + info.project.name);
  const trend = panel
    .getByText('Range trend', { exact: true })
    .locator('..')
    .locator('dd');
  await expect(trend).toHaveText(/(?:Closing|Opening|Steady) · \d+\.\d kn/);
  await trend.scrollIntoViewIfNeeded();
  await captureChart(page, 'range-trend-' + info.project.name);
  await expect(panel).toContainText(/Position \d+ s ago/);
  const vectors = panel.getByLabel('Course vectors');
  const chart = page.locator('.chart');
  await expect(vectors).toHaveValue('6');
  await expect(chart).toHaveAttribute('data-visible-vectors', /[1-9]/);
  await vectors.selectOption('0');
  await expect(chart).toHaveAttribute('data-visible-vectors', '0');
  await vectors.selectOption('12');
  await expect(chart).toHaveAttribute('data-visible-vectors', /[1-9]/);
  await captureChart(page, 'traffic-' + info.project.name);
  await panel.getByRole('button', { name: 'Center on contact', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Inspect Crossing simulator' })).toHaveAttribute('data-motion', 'Moving');
  await showChartControls(page);
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  const scale = page.locator('.maplibregl-ctrl-scale');
  for (let i = 0; i < 2; i++) {
    const before = await scale.textContent();
    await zoom.click();
    await expect(scale).not.toHaveText(before!);
  }
  await expect(chart).toHaveAttribute('data-visible-vectors', /[1-9]/);
  await captureChart(page, 'ais-vectors-' + info.project.name);

  for (let i = 0; i < 3; i++) {
    const before = await scale.textContent();
    await zoom.click();
    await expect(scale).not.toHaveText(before!);
  }
  await expect(chart).toHaveAttribute(
    'data-visible-traffic-off-scale',
    /[1-9]/,
  );
  await captureChart(page, 'ais-off-scale-vector-' + info.project.name);
  await showChartControls(page);
  await expect(
    page.getByRole('complementary', { name: 'Instruments' }),
  ).toBeVisible();
});

test('withhold invalid or unspecified AIS dimensions', () => {
  const node = (value: unknown) => ({ value, time: 1000 });
  const [contact] = targetsFrom(
    {
      tug: {
        'navigation.position': node({ longitude: 0, latitude: 0 }),
        'design.length': node({ hull: 24 }),
        'design.beam': node(-1),
        'design.draft': node({ maximum: 5, current: 0 }),
      },
    },
    2000,
  );
  expect(contact.lengthOverall).toBeUndefined();
  expect(contact.beam).toBeUndefined();
  expect(contact.currentDraft).toBeUndefined();
});

test('accept true north and withhold out-of-range AIS motion fields independently', () => {
  const node = (value: unknown) => ({ value, time: 1000 });
  function report(
    speed: number,
    course: number,
    heading: number,
    aisClass?: string,
  ) {
    return targetsFrom(
      {
        tug: {
          'navigation.position': node({ longitude: 0, latitude: 0 }),
          'navigation.speedOverGround': node(speed),
          'navigation.courseOverGroundTrue': node(course),
          'navigation.headingTrue': node(heading),
          'sensors.ais.class': node(aisClass),
        },
      },
      1000,
    )[0];
  }
  expect(report(0, 0, 0, 'a').aisClass).toBe('A');
  expect(report(0, 0, 0, 'unavailable').aisClass).toBeUndefined();
  expect(report(-1, 0, 0)).toMatchObject({
    speed: undefined,
    course: 0,
    heading: 0,
  });
  expect(report(4, 2 * Math.PI, 0)).toMatchObject({
    speed: 4,
    course: undefined,
    heading: 0,
  });
  expect(report(4, 0, (511 * Math.PI) / 180)).toMatchObject({
    speed: 4,
    course: 0,
    heading: undefined,
  });
});

test('retain AIS identity and distinguish a stop, missing course and stale position', () => {
  const id = 'vessels.urn:mrn:imo:mmsi:123456789';
  const node = (value: unknown) => ({ value, time: 1000 });
  const [vessel] = targetsFrom(
    {
      [id]: {
        'navigation.position': node({ longitude: 0, latitude: 0 }),
        'navigation.speedOverGround': node(0),
        'design.aisShipType': node({ name: 'Sailing' }),
        'communication.callsignVhf': node(' WX12 '),
      },
    },
    2000,
  );
  expect(vessel).toMatchObject({
    mmsi: '123456789',
    callsign: 'WX12',
    shipType: 'Sailing',
  });
  expect(targetState(vessel, 2000)).toBe('Stationary');
  expect(targetState({ ...vessel, speed: 3 }, 2000)).toBe('Motion unknown');
  expect(targetState({ ...vessel, speed: 3, course: 0 }, 2000)).toBe('Moving');
  expect(targetState(vessel, 181000)).toBe('Stale fix');
  expect(relativeMotion([179.99, 0], [-179.99, 0]).bearing).toBeCloseTo(90);
  expect(relativeMotion([0, 0], [0, 0]).bearing).toBeUndefined();
});

test('update a chart contact from stationary to moving and withhold stale approach figures', async ({
  page,
}, info) => {
  const context = 'vessels.urn:mrn:imo:mmsi:111222333';
  let publish:
    | ((
        offset: number,
        speed?: number,
        course?: number,
        heading?: number,
        state?: string,
        turnRate?: number,
      ) => void)
    | undefined;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => route.send(message));
    publish = (offset, speed, course, heading, state, turnRate) =>
      route.send(
        JSON.stringify({
          context,
          updates: [
            {
              $source: offset < -2000 ? 'ais.receiver.1' : undefined,
              source: offset ? { label: 'Harbour AIS' } : undefined,
              timestamp: new Date(Date.now() + offset).toISOString(),
              values: [
                { path: 'name', value: 'Harbour tug' },
                { path: 'sensors.ais.class', value: 'B' },
                { path: 'navigation.state', value: state ?? null },
                { path: 'navigation.rateOfTurn', value: turnRate ?? null },
                {
                  path: 'navigation.destination.commonName',
                  value: offset ? 'Big Bay' : null,
                },
                {
                  path: 'navigation.destination.eta',
                  value: offset ? '2026-12-10T19:45:00-05:00' : null,
                },
                { path: 'navigation.headingTrue', value: heading ?? null },
                { path: 'design.aisShipType', value: { name: 'Tug' } },
                { path: 'communication.callsignVhf', value: 'TUG1' },
                {
                  path: 'navigation.position',
                  value: { longitude: -79.899, latitude: 9.36 },
                },
                { path: 'navigation.speedOverGround', value: speed ?? null },
                {
                  path: 'navigation.courseOverGroundTrue',
                  value: course ?? null,
                },
              ],
            },
            {
              timestamp: new Date(Date.now() + offset).toISOString(),
              $source: 'vessel-directory',
              values: [{ path: 'name', value: 'Harbour tug' }],
            },
          ],
        }),
      );
  });
  await page.goto('/');
  await showChartControls(page);
  await expect.poll(() => !!publish).toBe(true);
  const oneDegreePerMinute = Math.PI / (180 * 60);
  publish!(-240000, 3, 1, undefined, 'moored', oneDegreePerMinute);
  // Full Traffic hides the canvas; inspect the retained chart state without
  // offering the marker as an accessible action in that workspace.
  const marker = page.locator('.chart button[aria-label="Inspect Harbour tug"]');
  await expect(marker).toHaveAttribute('data-motion', 'Stale fix');
  await page.locator('.traffic-toggle').click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  await panel.getByRole('button', { name: /Harbour tug/ }).click();
  await expect(panel).toContainText('Tug · TUG1 · MMSI 111222333');
  await expect(
    panel.getByText('AIS class', { exact: true }).locator('..').locator('dd'),
  ).toHaveText('B');
  const sourceRow = panel
    .getByText('Position source', { exact: true })
    .locator('..');
  await expect(sourceRow.locator('dd')).toHaveText('ais.receiver.1');
  await expect(panel.getByText('Contact position expired')).toBeVisible();
  for (const label of ['Speed', 'Course over ground']) {
    await expect(
      panel.getByText(label, { exact: true }).locator('..').locator('dd'),
    ).toHaveText('— · report 4 min ago');
  }
  await panel
    .getByText('Course over ground', { exact: true })
    .scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-motion-age-' + info.project.name);
  const browse = panel.getByRole('group', { name: 'Browse contacts' });
  const previous = browse.getByRole('button', { name: 'Previous contact' });
  const next = browse.getByRole('button', { name: 'Next contact' });
  const chartLabel = page.locator('.selected-contact-label');
  await expect(chartLabel).toHaveText('Harbour tug · Stale fix');
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
  await expect(browse).toContainText('2 of 2');
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(
    panel.getByRole('heading', { name: 'Crossing simulator' }),
  ).toBeVisible();
  await expect(chartLabel).toContainText('Crossing simulator');
  await expect(marker).toHaveAttribute('aria-pressed', 'false');
  await expect(previous).toBeDisabled();
  await expect(browse).toContainText('1 of 2');
  await next.click();
  await expect(
    panel.getByRole('heading', { name: 'Harbour tug' }),
  ).toBeVisible();
  await browse.scrollIntoViewIfNeeded();
  await captureChart(page, 'browse-contacts-' + info.project.name);
  await expect(
    panel.getByText('CPA', { exact: true }).locator('..').locator('dd'),
  ).toHaveText('—');
  await expect(
    panel.getByText('Range trend', { exact: true }).locator('..').locator('dd'),
  ).toHaveText('—');
  const status = panel
    .getByText('Reported navigation status', { exact: true })
    .locator('..')
    .locator('dd');
  const turn = panel
    .getByText('Rate of turn', { exact: true })
    .locator('..')
    .locator('dd');
  await panel
    .getByRole('button', { name: 'Center on last reported position' })
    .click();
  const chartCanvas = page.locator('.chart .canvas');
  async function distanceFromChartCenter() {
    const canvas = await chartCanvas.boundingBox();
    const pin = await marker.boundingBox();
    if (!canvas || !pin) return Infinity;
    return Math.hypot(
      pin.x + pin.width / 2 - canvas.x - canvas.width / 2,
      pin.y + pin.height / 2 - canvas.y - canvas.height / 2,
    );
  }
  await expect.poll(distanceFromChartCenter).toBeLessThan(2);
  await showChartControls(page);
  await page.locator('.traffic-toggle').click();
  await expect(panel.getByRole('heading',{name:'Harbour tug'})).toBeVisible();
  await expect(status).toHaveText('—');
  await expect(turn).toHaveText('—');
  publish!(-2000, 0, undefined, undefined, 'moored', 0);
  await expect(
    panel.getByRole('button', { name: 'Center on contact' }),
  ).toBeVisible();
  await expect(chartLabel).toContainText('0.0 kn');
  await expect(chartLabel).toContainText('Harbour tug');
  await expect(sourceRow.locator('dd')).toHaveText('Harbour AIS');
  await sourceRow.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-position-source-' + info.project.name);
  await captureChart(page, 'selected-contact-' + info.project.name);
  await expect(status).toHaveText('moored');
  await expect(turn).toHaveText('0.0°/min');
  await expect(marker).toHaveAttribute('data-motion', 'Stationary');
  publish!(-1000, 3, undefined, undefined, 'motoring', oneDegreePerMinute);
  await expect(turn).toHaveText('1.0°/min starboard');
  await expect(marker).toHaveAttribute('data-motion', 'Motion unknown');
  const heading = panel
    .getByText('True heading', { exact: true })
    .locator('..')
    .locator('dd');
  const course = panel
    .getByText('Course over ground', { exact: true })
    .locator('..')
    .locator('dd');
  // Some gateways forward the AIS unavailable codes in Signal K radians.
  publish!(-750, -1, 2 * Math.PI, (511 * Math.PI) / 180);
  await expect(heading).toHaveText('—');
  await expect(course).toHaveText('—');
  await expect(
    panel.getByText('CPA', { exact: true }).locator('..').locator('dd'),
  ).toHaveText('—');
  await expect(marker).toHaveAttribute('data-motion', 'Motion unknown');
  await heading.scrollIntoViewIfNeeded();
  await expect(panel.getByText('Contact speed unavailable')).toBeVisible();
  await panel
    .getByText('Closest approach unavailable')
    .scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-unknown-motion-' + info.project.name);
  publish!(
    -500,
    3,
    Math.PI / 2,
    Math.PI,
    'towing < 200m',
    -2.5 * oneDegreePerMinute,
  );
  await expect(status).toHaveText('towing < 200m');
  await expect(turn).toHaveText('2.5°/min port');
  await turn.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-status-' + info.project.name);
  await expect(panel.getByText('Big Bay', { exact: true })).toBeVisible();
  const eta = panel
    .getByText('Reported ETA', { exact: true })
    .locator('..')
    .locator('dd');
  await expect(eta).toHaveText('2026-12-11 00:45 UTC');
  await eta.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-destination-' + info.project.name);
  await expect(heading).toHaveText('180°T');
  await expect(course).toHaveText('90°T');
  await expect(marker).toHaveAttribute('data-ais-class', 'B');
  await expect(marker).toHaveAttribute('style', /rotateZ?\(180deg\)/);
  const chart = page.locator('.chart');
  await expect(chart).toHaveAttribute('data-visible-traffic-headings', '1');
  await expect(chart).toHaveAttribute(
    'data-visible-traffic-endpoints',
    /[1-9]/,
  );
  await captureChart(page, 'ais-course-and-heading-' + info.project.name);
  const sort = panel.getByLabel('Sort contacts');
  await sort.selectOption('range');
  const selectedRow = panel.getByRole('button', { name: /Harbour tug/ });
  await expect(selectedRow).toHaveAttribute('aria-pressed', 'true');
  const rows = panel
    .getByRole('group', { name: 'Reported contacts' })
    .getByRole('button');
  const firstSelected =
    (await rows.first().getAttribute('aria-pressed')) === 'true';
  await expect(browse).toContainText(firstSelected ? '1 of 2' : '2 of 2');
  await (firstSelected ? next : previous).click();
  await expect(
    panel.getByRole('heading', { name: 'Crossing simulator' }),
  ).toBeVisible();
  await (firstSelected ? previous : next).click();
  await expect(selectedRow).toHaveAttribute('aria-pressed', 'true');
  await expect(selectedRow).toContainText(
    /Range [\d.]+ nm · CPA <?[\d.]+ (?:m|nm) · TCPA/,
  );
  await sort.scrollIntoViewIfNeeded();
  await captureChart(page, 'traffic-list-' + info.project.name);
  await heading.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-heading-' + info.project.name);
  publish!(0, 3, Math.PI / 2);
  await expect(sourceRow).toHaveCount(0);
  await expect(status).toHaveText('—');
  await expect(turn).toHaveText('—');
  await expect(eta).toHaveText('—');
  await expect(panel.getByText('Big Bay', { exact: true })).toHaveCount(0);
  await expect(heading).toHaveText('—');
  await expect(marker).toHaveAttribute('style', /rotateZ?\(90deg\)/);
  await expect(chart).toHaveAttribute('data-visible-traffic-headings', '0');
  await panel.getByRole('button', { name: 'Back to chart', exact: true }).click();
  await showChartControls(page);
  await expect(chartLabel).toHaveCount(0);
  await page.locator('.traffic-toggle').click();
  await expect(sort).toHaveValue('range');
  await expect(selectedRow).toHaveAttribute('aria-pressed', 'true');
});

test('copy the selected MMSI and offer manual selection when clipboard access fails', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    let rejectWrite = true;
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(value: string) {
          if (rejectWrite) {
            rejectWrite = false;
            throw new DOMException('Access denied', 'NotAllowedError');
          }
          document.documentElement.dataset.copiedText = value;
        },
      },
    });
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Inspect Crossing simulator' })
    .click();
  await page.getByRole('button',{name:'Open in Traffic'}).click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const copy = panel.getByRole('button', { name: 'Copy MMSI' });
  await copy.click();
  const fallback = panel.getByRole('textbox', { name: 'MMSI for manual copy' });
  await expect(fallback).toBeFocused();
  await expect(fallback).toHaveValue('999000001');
  expect(
    await fallback.evaluate((el: HTMLInputElement) => [
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([0, 9]);
  await captureChart(page, 'copy-mmsi-' + info.project.name);
  await copy.click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-copied-text',
    '999000001',
  );
  await expect(panel.getByRole('status')).toHaveText('MMSI copied');
  await expect(fallback).toHaveCount(0);
});
