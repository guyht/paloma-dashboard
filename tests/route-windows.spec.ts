import { test, expect } from '@playwright/test';
import { reviewRoute } from './route-picker';
import { routeProfile, compareWindows } from '../src/lens';
import type { Layer, Manifest } from '../src/weather';

const hr = 3600000;
test.use({ serviceWorkers: 'block' });
const start = Date.UTC(2026, 11, 15, 0);
function layer(): Layer {
  return { bounds: [0, 0, 2, 2], width: 3, height: 3, run: new Date(start).toISOString(),
    frames: Array.from({ length: 10 }, (_, i) => ({
      valid: new Date(start + i * 3 * hr).toISOString(), url: '',
      grid: { values: Array(9).fill(i === 1 ? 31 : 10) },
    })) };
}

test('follow each leg at its ETA and find weather hidden between waypoints', async () => {
  const path = routeProfile([[0,0], [0.6,0], [0.6,0.1]], 6)!;
  expect(path.points.at(-1)).toEqual([0.6,0.1]);
  const turn = path.points.findIndex(p => p[0] === 0.6 && p[1] === 0);
  expect(path.elapsed[turn] / hr).toBeCloseTo(6, 1);
  expect(path.duration / hr).toBeCloseTo(7, 1);
  expect(path.legs.at(-1)).toBe(2);
  expect(path.elapsed.every((t, i) => !i || (t > path.elapsed[i-1] && t - path.elapsed[i-1] <= 3 * hr))).toBe(true);
  const feed: Manifest = { source: 'test', cached: false, maxAgeMinutes: 360, layers: { wind: layer(), gust: layer(), wave: layer() } };
  const calls = new Set<object>();
  const load = async (l: Layer, i: number) => {
    expect(calls.has(l.frames[i])).toBe(false); calls.add(l.frames[i]); return l.frames[i].grid!;
  };
  const [now, later] = await compareWindows(feed, path, start, start, [0,12], load, new AbortController().signal);
  expect(now.points[turn].eta).toBeCloseTo(start + path.elapsed[turn]);
  expect(now.points[turn].values[1]).toBe(10);
  expect(now.max[1]).toBe(31);
  expect(later.max[1]).toBe(10);
  feed.layers.wave!.frames.splice(1,1);
  const [gap] = await compareWindows(feed, path, start, start, [0], async(l,i)=>l.frames[i].grid!,new AbortController().signal);
  expect(gap.max).toEqual([31,31,null]);
});

test('preserve leg numbers through repeats, wrap the date line and bound long runs', () => {
  const line = routeProfile([[179.9,0],[179.9,0],[-179.9,0]], 6)!;
  expect(Math.abs(line.points[1][0])).toBeCloseTo(180);
  expect(line.legs[1]).toBe(2);
  expect(routeProfile([[0,0],[0,0]],6)).toBeUndefined();
  expect(routeProfile([[0,0],[1,0]],0)).toBeUndefined();
  expect(routeProfile([[0,0],[160,0]],0.1)).toBeUndefined();
});

test('route scan is opt-in and keeps the existing departure selection in sync', async ({page}) => {
  const writes: string[] = [];
  await page.route('**/signalk/**', r => {
    if (r.request().method() === 'GET' && r.request().url().endsWith('/resources/routes'))
      return r.fulfill({ json: { test: { name: 'Trial', feature: { type: 'Feature', properties: {},
        geometry: { type: 'LineString', coordinates: [[-79.9,9.36],[-79.86,9.4],[-79.82,9.43]] } } } } });
    if (r.request().method() === 'GET') return r.continue();
    writes.push(r.request().method()); return r.abort();
  });
  await page.goto('/'); await reviewRoute(page);
  const scan = page.getByRole('region', {name:'Along the route'});
  await scan.getByRole('button',{name:'Scan between waypoints'}).click();
  await scan.getByRole('button',{name:'Inspect departure +12 h'}).click();
  await expect(page.getByRole('combobox', {name:'Departure', exact:true})).toHaveValue('12');
  await expect(scan).toContainText('Leg 1');
  const slider = scan.getByLabel('Inspect route sample');
  await slider.press('End');
  await expect(scan).toContainText('Arrival');
  await scan.getByRole('button',{name:'Find peak gust'}).click();
  await expect(scan).toContainText('Gust peak');
  const max = await scan.locator('[aria-pressed=true] span').nth(1).innerText();
  await expect(scan.getByRole('button',{name:'Find peak gust'})).toContainText(max + ' kn');
  await expect(scan).toContainText(/\d+ of \d+ samples/);
  expect(await scan.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  expect(writes).toEqual([]);
});

test('outside the wind grid: explain the limit instead of offering empty peaks', async ({ page }) => {
  await page.route('**/signalk/v2/api/resources/routes', r => r.fulfill({ json: {
    outside: { name: 'Remote', feature: { type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: [[1,0],[1.2,0]] } } },
  } }));
  await page.goto('/'); await reviewRoute(page);
  const scan = page.getByRole('region', { name: 'Along the route' });
  await expect(scan).toContainText('Outside this forecast area');
  await expect(scan.getByRole('button')).toHaveCount(0);
});

test('a stalled sea feed across a minute tick cannot starve wind and gust peaks', async ({page}) => {
  await page.clock.setFixedTime(new Date(start + 58_000));
  await page.route('**/signalk/v2/api/resources/routes', r => r.fulfill({ json: {
    long: { name: 'Long passage', feature: { type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: [[0,0],[6,0]] } } },
  } }));
  const layers = Object.fromEntries(['wind','gust','wave'].map(key => [key, {
    bounds: [-1,-1,7,1], width: 2, height: 2, run: new Date(start).toISOString(),
    frames: Array.from({length:33}, (_,i) => ({
      valid: new Date(start + i*3*hr).toISOString(), url: `${key}/${i}.json`,
    })),
  }]));
  let stalled = false, waveRequests = 0;
  await page.route('**/weather/manifest.json', r => r.fulfill({json:{v:1,source:'Slow sea',layers,maxAgeMinutes:360}}));
  await page.route('**/weather/{wind,gust,wave}/*.json', r => {
    const key = new URL(r.request().url()).pathname.split('/').at(-2);
    if (key === 'wave' && stalled) { waveRequests++; return; }
    return r.fulfill({json:{values:Array(4).fill(key === 'wind' ? 14 : key === 'gust' ? 21 : 2)}});
  });
  await page.goto('/'); await reviewRoute(page,'long');
  const scan = page.getByRole('region',{name:'Along the route'});
  await expect(page.getByRole('table',{name:'Departure comparison'})).toContainText('14.0 kn');
  stalled = true;
  await scan.getByRole('button',{name:'Scan between waypoints'}).click();
  await expect.poll(() => waveRequests).toBeGreaterThan(0);
  await page.clock.setFixedTime(new Date(start + 62_000));
  const retry = scan.getByRole('button',{name:'Retry missing frames'});
  await expect(retry).toBeVisible({timeout:22000});
  const cells = scan.locator('[aria-pressed=true] span');
  await expect(cells).toHaveText(['14.0','21.0','—']);
  await expect(scan.getByRole('button',{name:'Find peak sea'})).toBeDisabled();
  stalled = false;
  await retry.click();
  await expect(cells).toHaveText(['14.0','21.0','2.0'],{timeout:10000});
  await expect(retry).toHaveCount(0);
});
