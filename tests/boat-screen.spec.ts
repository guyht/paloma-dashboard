import {captureScreen, showChartControls} from './capture';
import { expect, test } from '@playwright/test';

const tiles = 11;

test('the boat screen carries the old helm type and fits its screen', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Boat' }).click();

  const screen = page.locator('.boat-screen');
  await expect(screen).toBeVisible();
  await expect(page.locator('.bd-tile')).toHaveCount(tiles);
  await expect(page.locator('.bd-head h1')).toContainText('Boat');

  // The type identity is deliberate: the previous helm shipped these two
  // self-hosted families, and system-ui is only the fallback.
  expect(
    await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        silkscreen: document.fonts.check('400 12px "Silkscreen"'),
        chivo: document.fonts.check('400 12px "Chivo Mono"'),
        caption: getComputedStyle(document.querySelector('.bd-cap h2')!)
          .fontFamily,
        number: getComputedStyle(document.querySelector('.bd-hero b')!)
          .fontFamily,
        unit: getComputedStyle(document.querySelector('.bd-hero small')!)
          .fontFamily,
      };
    }),
  ).toMatchObject({
    silkscreen: true,
    chivo: true,
    // The helm's roles: labels in Silkscreen, every number in Chivo Mono.
    caption: expect.stringContaining('Silkscreen'),
    number: expect.stringContaining('Chivo Mono'),
    unit: expect.stringContaining('Chivo Mono'),
  });

  // At the helm's own viewport nothing may hang below the fold. A phone is
  // allowed to scroll the tile grid.
  if (info.project.use.viewport!.width >= 768) {
    const overflow = await screen.evaluate(
      (el) => el.scrollHeight - el.clientHeight,
    );
    expect(overflow).toBeLessThanOrEqual(2);
  }
});

test('a horizontal swipe swaps chart and boat screens', async ({
  page,
}, info) => {
  test.skip(
    info.project.name.startsWith('phone'),
    'the phone grid scrolls vertically',
  );
  await page.goto('/');
  await expect(page.locator('.workspace')).toBeVisible();

  const chart = page.getByRole('complementary', { name: 'Instruments' });
  const box = (await chart.boundingBox())!;
  // Start on the instrument rail, not the chart canvas: a drag there is a map pan.
  const x = box.x + box.width - 60;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 5; step += 1)
    await page.mouse.move(x - step * 24, box.y + box.height / 2);
  await page.mouse.up();

  await expect(page.locator('.boat-screen')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open Boat' }),
  ).toHaveAttribute('aria-current', 'page');

  // And back, swiping right anywhere on the dashboard.
  const boat = (await page.locator('.boat-screen').boundingBox())!;
  await page.mouse.move(boat.x + boat.width / 2, boat.y + 120);
  await page.mouse.down();
  for (let step = 1; step <= 5; step += 1)
    await page.mouse.move(boat.x + boat.width / 2 + step * 24, boat.y + 120);
  await page.mouse.up();
  await expect(page.locator('.workspace')).toBeVisible();
});

test.describe('intercepted power sensors', () => {
test.use({ serviceWorkers: 'block' });
test('show Panama energy history with measured loads and unclipped instruments', async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem('paloma-night', '1'));
  await page.route('**/signalk/v1/api/vessels/self', async (route) => {
    const response = await route.fetch();
    const tree = await response.json();
    const sample = (value: unknown) => ({
      value,
      timestamp: new Date().toISOString(),
    });
    tree.electrical = {
      venus: { dcPower: sample(500), totalPanelPower: sample(0) },
      inverters: { house: { power: sample(-200) } },
      batteries: {
        house: {
          voltage: sample(26.8),
          current: sample(100.9),
          power: sample(2704),
          capacity: { stateOfCharge: sample(0.45) },
        },
      },
    };
    tree.tanks = {
      fuel: { main: { capacity: sample(0.65), currentVolume: sample(0.3973) } },
      freshWater: {
        watermaker: {
          runTimeHours: sample(794.2),
          state: sample('OFF'),
          totalProduced: sample(1007.2),
        },
      },
    };
    tree.propulsion = {
      generator: {
        runTimeHours: sample(330.9),
        fuelUsed: sample(13.3),
        state: sample('RUNNING'),
        session: sample({ running: true }),
      },
    };
    await route.fulfill({ json: tree });
  });
  await page.route('**/signalk/v2/api/history/values?**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const start = Date.parse(query.get('from')!);
    const count = Math.floor((Date.parse(query.get('to')!) - start) / 300000);
    const paths = query
      .get('paths')!
      .split(',')
      .map((name) => name.split(':')[0]);
    const data = Array.from({ length: count }, (_, i) => {
      const hour = (i % 288) / 12;
      const solar = Math.max(0, Math.sin(((hour - 6) * Math.PI) / 12)) * 800;
      const values = [
        solar,
        100 + 40 * Math.sin(i / 4),
        -225,
        0.65 + 0.2 * Math.cos(i / 50),
        26 + Math.sin(i / 50),
        302 + Math.sin(i / 30),
        303 + Math.cos(i / 44),
        301 + Math.sin(i / 54),
        0.7 + Math.sin(i / 18) / 10,
        0.8 + Math.cos(i / 32) / 10,
        null,
        null,
      ];
      return [new Date(start + i * 300000).toISOString(), ...values];
    });
    return route.fulfill({
      json: {
        context: query.get('context'),
        values: paths.map((path) => ({ path })),
        data,
      },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  await page.getByRole('button', { name: 'House energy dashboard' }).click();
  await expect(page.locator('.boat-screen')).toContainText('Consumption 700 W');
  await expect(page.locator('.boat-screen')).toContainText('397.3');
  await expect(page.locator('.bd-hero.large')).toContainText('45.0%');
  await expect(page.locator('.bd-day')).toHaveCount(7);
  await expect(page.locator('.bd-tile svg')).toHaveCount(4);
  await page.locator('.plot').first().hover();
  await expect(page.locator('.plot-value')).toHaveCount(4);
  await captureScreen(page,'boat-inspection-'+info.project.name);
  await page.getByRole('button',{name:/House bank · SOC/}).click();
  await expect(page.locator('.enlarged')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.fonts.ready);
  await info.attach('Energy', {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
  expect(
    await page
      .locator('.bd-tile')
      .evaluateAll((tiles) =>
        tiles
          .filter(
            (tile) =>
              tile.scrollHeight > tile.clientHeight + 2 ||
              tile.scrollWidth > tile.clientWidth + 2,
          )
          .map((tile) => tile.querySelector('h2')?.textContent),
      ),
  ).toEqual([]);
});
});
