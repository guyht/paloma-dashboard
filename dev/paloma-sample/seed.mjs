/* Fill the helm with a real Paloma sample instead of the bench fixture.
 *
 *   node dev/paloma-sample/seed.mjs
 *
 * Needs, in this directory (not committed — it is the boat's own data):
 *   self.json     GET /signalk/v1/api/vessels/self captured from the boat
 *   history.json  { "path": [[epochSeconds, value], ...] } from InfluxDB
 *
 * How it works: the REST snapshot is served to the app by intercepting
 * /vessels/self, and the history is written into the same IndexedDB recording
 * store the app writes itself ('paloma-helm-recordings'). Nothing in src/ is
 * bypassed — the energy screen reads exactly the paths it reads on the boat.
 */
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const self = JSON.parse(readFileSync(join(here, 'self.json'), 'utf8'));
const history = JSON.parse(readFileSync(join(here, 'history.json'), 'utf8'));
const app = process.env.HELM_URL ?? 'http://127.0.0.1:5173/';
const out = process.env.SHOT_DIR ?? '/tmp/paloma-shots';
const profile = process.env.PROFILE ?? '/tmp/paloma-profile';

const position = self.navigation?.position?.value;
if (!position) throw Error('self.json has no navigation.position');

const interval = 10000;
const series = Object.entries(history);
const buckets = new Map();
for (const [path, points] of series) {
  for (const [seconds, value] of points) {
    const time = Math.floor((seconds * 1000) / interval) * interval;
    const key = time;
    const row = buckets.get(key) ?? { time, readings: {} };
    row.readings[path] = value;
    buckets.set(key, row);
  }
}
const rows = [...buckets.values()].sort((a, b) => a.time - b.time);
console.log(`${series.length} paths -> ${rows.length} recording rows`);

const ctx = await chromium.launchPersistentContext(profile, {
  viewport: { width: 1440, height: 900 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
/* Replay the snapshot as if it had just arrived: the app only trusts readings
   younger than 10 s, so a captured file would otherwise render every tile as
   missing. The values stay the boat's own. */
function restamp(node, now) {
  if (!node || typeof node !== 'object') return node;
  if ('value' in node) return { ...node, timestamp: new Date(now).toISOString() };
  for (const key of Object.keys(node)) node[key] = restamp(node[key], now);
  return node;
}
const snapshot = () => JSON.stringify(restamp(structuredClone(self), Date.now()));
await page.route('**/signalk/v1/api/vessels/self', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: snapshot() }),
);
await page.goto(app, { waitUntil: 'load' });
await page.waitForTimeout(6000);

const seeded = await page.evaluate(
  async ({ rows, position }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('paloma-helm-recordings', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('points', { keyPath: ['vessel', 'time'] });
        store.createIndex('time', 'time');
      };
    });
    // Whatever vessel id the app already recorded under is the one its reader
    // queries with; fall back to the Signal K id for the boat itself.
    const existing = await new Promise((resolve) => {
      const request = db.transaction('points').objectStore('points').getAll(null, 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve([]);
    });
    const vessel = existing[0]?.vessel ?? 'self';
    const tx = db.transaction('points', 'readwrite');
    const store = tx.objectStore('points');
    let written = 0;
    for (const row of rows) {
      store.put({
        vessel,
        time: row.time,
        position: { lat: position.latitude, lon: position.longitude },
        readings: row.readings,
      });
      written += 1;
    }
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
    return { vessel, written };
  },
  { rows, position },
);
console.log('seeded', seeded);

/* Force daylight for the first shot; the preference persists across runs. */
await page.evaluate(() => localStorage.setItem('paloma-night', '0'));
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(5000);
await page.getByRole('button', { name: 'Boat screen' }).click();
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/paloma-energy-day.png` });

const readout = await page.evaluate(() => ({
  bank: document.querySelector('.bd-hero.large')?.textContent?.replace(/\s+/g, ' ').trim(),
  notes: [...document.querySelectorAll('.bd-note')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
  bars: document.querySelectorAll('.bd-day').length,
  lines: [...document.querySelectorAll('.bd-plot polyline')].map((n) => n.getAttribute('points').split(' ').length),
  empty: [...document.querySelectorAll('.bd-empty')].map((n) => n.textContent.trim()),
  overflow: (() => {
    const screen = document.querySelector('.boat-screen');
    return screen.scrollHeight - screen.clientHeight;
  })(),
}));
console.log(JSON.stringify(readout, null, 1));

/* Night is a persisted preference; set it directly so the shot is deterministic. */
await page.evaluate(() => localStorage.setItem('paloma-night', '1'));
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(5000);
await page.getByRole('button', { name: 'Boat screen' }).click();
await page.waitForTimeout(4000);
await page.screenshot({ path: `${out}/paloma-energy-night.png` });
await page.evaluate(() => localStorage.setItem('paloma-night', '0'));

await ctx.close();
