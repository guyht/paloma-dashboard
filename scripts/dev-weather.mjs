/**
 * Local weather fixture.
 *
 * The helm needs a weather feed to develop against; the boat's real feed runs on
 * the Pi. This writes a synthetic but honest feed in the same contract the app
 * parses, so the weather surface can be built and tested on a laptop. It is
 * explicitly a fixture: smooth synthetic fields, not a forecast.
 *
 *   node scripts/dev-weather.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = 'public/next/weather';
const WIDTH = 48;
const HEIGHT = 32;
const BOUNDS = [-85, 4, -70, 12];
const FRAMES = 12; // -24 h .. +48 h at 6 h steps
const STEP_HOURS = 6;
const HOUR = 3_600_000;

const round = (n) => Math.round(n * 100) / 100;

/** A travelling ridge: pressure high in the north-west, a trough to the east. */
function pressureGrid(t) {
  const [w, s, e, n] = BOUNDS;
  const values = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const u = x / (WIDTH - 1);
      const v = y / (HEIGHT - 1); // 0 = north
      const ridge = 1016 - 10 * v + 4 * Math.sin((u + t * 0.08) * Math.PI * 2);
      const trough =
        -8 * Math.exp(-(((u - (0.72 - t * 0.05)) / 0.18) ** 2 + ((v - 0.35) / 0.3) ** 2));
      const value = ridge + trough;
      values.push(Number.isFinite(value) ? round(value) : null);
    }
  }
  return values;
}

/** Wind speed, stronger in the southerlies, easing with distance offshore. */
function windGrid(t) {
  const values = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const u = x / (WIDTH - 1);
      const v = y / (HEIGHT - 1);
      const base = 9 + 9 * v + 4 * Math.sin((u * 3 + t * 0.4) * Math.PI);
      values.push(round(Math.max(0, base)));
    }
  }
  return values;
}

/** Swell height, small in the lee of the islands, building to the south. */
function swellGrid(t) {
  const values = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const u = x / (WIDTH - 1);
      const v = y / (HEIGHT - 1);
      const lee = -0.7 * Math.exp(-(((u - 0.35) / 0.12) ** 2 + ((v - 0.45) / 0.18) ** 2));
      values.push(round(Math.max(0.1, 0.4 + 2.6 * v + lee + 0.1 * Math.sin(t + u * 4))));
    }
  }
  return values;
}

/** Rain rate, a band sweeping north-east. */
function rainGrid(t) {
  const values = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const u = x / (WIDTH - 1);
      const v = y / (HEIGHT - 1);
      const band = Math.exp(-(((u - (0.3 + t * 0.06)) / 0.12) ** 2));
      values.push(round(12 * band * Math.max(0, 1 - Math.abs(v - 0.6) * 1.8)));
    }
  }
  return values;
}

const now = Date.UTC(
  new Date().getUTCFullYear(),
  new Date().getUTCMonth(),
  new Date().getUTCDate(),
  Math.floor(new Date().getUTCHours() / STEP_HOURS) * STEP_HOURS
);

/*
 * Wind direction, in degrees the wind comes *from*, as a smooth field that
 * curves across the basin the way a trade-wind pattern would. Speed alone
 * cannot animate: a particle needs a heading to be blown along.
 */
function windDirectionGrid(t) {
  const values = [];
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const u = i / (WIDTH - 1);
      const v = j / (HEIGHT - 1);
      const degrees = 45 + 55 * u - 25 * v + 12 * Math.sin(t * 0.35 + u * 3);
      values.push(Math.round(((degrees % 360) + 360) % 360));
    }
  }
  return values;
}

const layers = [
  { id: 'wind', name: 'Wind', unit: 'kn', kind: 'wind', field: windGrid, direction: windDirectionGrid },
  { id: 'swell', name: 'Swell', unit: 'm', kind: 'swell', field: swellGrid },
  { id: 'rain', name: 'Rain', unit: 'mm/h', kind: 'rain', field: rainGrid },
  { id: 'pressure', name: 'Pressure', unit: 'hPa', kind: 'pressure', field: pressureGrid }
];

const manifest = { generatedAt: new Date(now).toISOString(), bounds: BOUNDS, width: WIDTH, height: HEIGHT, layers: [] };

for (const layer of layers) {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const step = i - FRAMES / 3; // a third of the window is behind us
    const time = now + step * STEP_HOURS * HOUR;
    const name = `${layer.id}-${String(i).padStart(2, '0')}.json`;
    const path = join(OUT, name);
    mkdirSync(dirname(path), { recursive: true });
    const grid = { width: WIDTH, height: HEIGHT, values: layer.field(step) };
    if (layer.direction) grid.directions = layer.direction(step);
    writeFileSync(path, JSON.stringify(grid));
    frames.push({ time: new Date(time).toISOString(), url: `weather/${name}` });
  }
  manifest.layers.push({ id: layer.id, name: layer.name, unit: layer.unit, kind: layer.kind, frames });
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`weather fixture: ${manifest.layers.length} layers x ${FRAMES} frames -> ${OUT}`);
