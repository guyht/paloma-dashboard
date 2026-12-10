import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('show passage conditions independently at each leg arrival', async ({
  page,
}, info) => {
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
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  const leg = panel.locator('article').first();
  await expect(leg).toContainText(
    /Wind \d+\.\d kn · Gust \d+\.\d kn · Waves \d+\.\d m/,
  );
  await expect(leg.getByRole('heading', { name: 'Leg 1' })).toBeVisible();
  await expect(panel).toContainText(/\d+\.\d{2} nm · \d+ min\s+under way/);
  const comparison = panel.getByRole('table', { name: 'Departure comparison' });
  await expect(comparison.getByRole('row')).toHaveCount(4);
  await expect(
    comparison.getByRole('cell', { name: /^\d+\.\d kn$/ }),
  ).toHaveCount(3);
  const eta = await leg.locator('p').first().innerText();
  await panel
    .getByRole('combobox', { name: 'Departure', exact: true })
    .selectOption({ label: 'In 2 hours' });
  await expect(leg.locator('p').first()).not.toHaveText(eta);
  await comparison.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-' + info.project.name);
  const profile = panel.getByRole('img', { name: /Forecast wind and gusts/ });
  await expect(profile.locator('circle')).toHaveCount(4);
  await expect(profile.locator('g line')).toHaveCount(2);
  await profile.scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-wind-' + info.project.name);
  await page.route('**/weather/manifest.json', async (interception) => {
    const manifest = await (await interception.fetch()).json();
    delete manifest.layers.gust;
    await interception.fulfill({ json: manifest });
  });
  await page.reload();
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  await expect(leg).toContainText(
    /Wind \d+\.\d kn · Gust — kn · Waves \d+\.\d m/,
  );
  await expect(profile.locator('circle')).toHaveCount(2);
  await panel.getByLabel('Boat speed (kn)').fill('0.01');
  await expect(leg).toContainText('Wind — kn · Gust — kn · Waves — m');
  await expect(
    comparison.getByRole('cell', { name: '— kn', exact: true }),
  ).toHaveCount(3);
  await expect(leg).toContainText('ETA');
  await expect(profile).toHaveCount(0);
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
