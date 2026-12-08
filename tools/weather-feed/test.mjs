// Tests for the weather feed job. Everything runs offline against a local
// fixture server that speaks the Open-Meteo shape, so these exercise the real
// fetch/validate/write path without touching the network.
//
//   node --test tools/weather-feed/test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseManifest, parseFrame } from '../../weather/src/weather-data.ts'

const here = dirname(fileURLToPath(import.meta.url))
const FEED = join(here, 'feed.mjs')
const VALIDATE = join(here, 'validate.mjs')

const FORECAST_VARS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'pressure_msl', 'precipitation']
const MARINE_VARS = ['wave_height', 'wave_period', 'wave_direction', 'swell_wave_height', 'swell_wave_period', 'swell_wave_direction', 'ocean_current_velocity', 'ocean_current_direction']

function hourAxis(hours) {
  const start = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())
  return Array.from({ length: hours }, (_, i) => new Date(start + i * 3600000).toISOString().slice(0, 16))
}
function valueFor(name, point, ti) {
  const phase = point * 0.7 + ti * 0.3
  switch (name) {
    case 'wind_speed_10m': return 12 + 4 * Math.sin(phase)
    case 'wind_direction_10m': return (200 + 40 * Math.cos(phase)) % 360
    case 'wind_gusts_10m': return 18 + 5 * Math.sin(phase)
    case 'pressure_msl': return 1010 + 6 * Math.sin(phase / 10)
    // deliberately includes a small negative, as the real model does
    case 'precipitation': return ti % 7 === 0 ? -0.01 : Math.abs(1.5 * Math.sin(phase / 3))
    case 'wave_height': return 1 + 0.4 * Math.sin(phase)
    case 'wave_period': return 7 + Math.sin(phase)
    case 'wave_direction': return (120 + 20 * Math.cos(phase)) % 360
    case 'swell_wave_height': return 0.7 + 0.2 * Math.sin(phase)
    case 'swell_wave_period': return 11 + Math.sin(phase)
    case 'swell_wave_direction': return 360 // normalised to 0 by the feed
    case 'ocean_current_velocity': return 0.6 + 0.2 * Math.sin(phase)
    case 'ocean_current_direction': return (40 + 25 * Math.cos(phase)) % 360
    default: return null
  }
}

const state = { forecast: 'ok', marine: 'ok', forecastHours: 72, marineHours: 72 }
let server, base

test.before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const kind = url.pathname.includes('/marine') ? 'marine' : 'forecast'
    const vars = kind === 'marine' ? MARINE_VARS : FORECAST_VARS
    if (state[kind] !== 'ok') {
      res.writeHead(state[kind] === '500' ? 500 : 429, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: true, reason: 'fixture failure' }))
    }
    const lats = (url.searchParams.get('latitude') || '').split(',').filter(Boolean)
    const lons = (url.searchParams.get('longitude') || '').split(',').filter(Boolean)
    const hours = kind === 'marine' ? state.marineHours : state.forecastHours
    const time = hourAxis(hours)
    const body = lats.map((_, p) => ({
      latitude: Number(lats[p]), longitude: Number(lons[p]),
      hourly: Object.fromEntries([['time', time], ...vars.map(v => [v, time.map((__, ti) => valueFor(v, p, ti))])])
    }))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  base = `http://127.0.0.1:${port}`
})
test.after(() => server.close())

function runFeed(outDir, extra = [], env = {}) {
  return new Promise(resolve => {
    execFile(process.execPath, [FEED, '--bbox', '-63,11,-58,16', '--step', '1', '--days', '3', '--out', outDir, ...extra], {
      env: {
        ...process.env,
        WEATHER_FEED_FORECAST_BASE: `${base}/v1/forecast`,
        WEATHER_FEED_MARINE_BASE: `${base}/v1/marine`,
        ...env
      }
    }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }))
  })
}

function runValidate(outDir) {
  return new Promise(resolve => {
    execFile(process.execPath, [VALIDATE, outDir, '--min-layers', '4', '--min-frames', '8'], (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr })
    })
  })
}

async function newOut() { return mkdtemp(join(tmpdir(), 'wxfeed-')) }

test('preview mode writes an offline manifest the real parser accepts', async () => {
  const out = await newOut()
  const run = await runFeed(out, ['--preview'])
  assert.equal(run.code, 0, run.stderr)
  const m = parseManifest(JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')), 'https://x.test/')
  assert.ok(Object.keys(m.layers).length >= 4)
  for (const id of Object.keys(m.layers)) assert.ok(m.layers[id].frames.length >= 8, id)
  const v = await runValidate(out)
  assert.equal(v.code, 0, v.stdout + v.stderr)
})

test('live path against fixtures produces every required layer and validates', async () => {
  const out = await newOut()
  const run = await runFeed(out)
  assert.equal(run.code, 0, run.stderr)
  const m = parseManifest(JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')), 'https://x.test/')
  for (const id of ['wind', 'gust', 'pressure', 'precip', 'wave', 'wavePeriod', 'waveDirection', 'swell', 'swellPeriod', 'swellDirection', 'current']) {
    assert.ok(m.layers[id], `missing ${id}`)
    assert.ok(m.layers[id].frames.length >= 8, `${id} frames`)
  }
  // negative accumulation is clamped, swell direction 360 is wrapped
  const stampOf = v => new Date(v).toISOString().replace(/[-:]/g, '').replace('.000', '')
  const first = stampOf(m.layers.precip.frames[0].valid)
  const precip = parseFrame(JSON.parse(await readFile(join(out, 'precip', `precip-${first}.json`), 'utf8')), m.layers.precip)
  assert.ok(precip.values.every(v => !Number.isFinite(v) || v >= 0))
  const swellName = stampOf(m.layers.swellDirection.frames[0].valid)
  const swell = parseFrame(JSON.parse(await readFile(join(out, 'swellDirection', `swellDirection-${swellName}.json`), 'utf8')), m.layers.swellDirection)
  assert.ok(swell.values.every(v => v === 0))
  const v = await runValidate(out)
  assert.equal(v.code, 0, v.stdout + v.stderr)
})

test('a failing marine source drops its layers instead of writing junk', async () => {
  const out = await newOut()
  state.marine = '500'
  try {
    const run = await runFeed(out)
    assert.equal(run.code, 0, run.stderr)
    const m = parseManifest(JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')), 'https://x.test/')
    assert.deepEqual(Object.keys(m.layers).sort(), ['gust', 'precip', 'pressure', 'wind'])
    const v = await runValidate(out)
    assert.equal(v.code, 0, v.stdout + v.stderr)
  } finally { state.marine = 'ok' }
})

test('too few frames in a source drops the source, the rest still publishes', async () => {
  const out = await newOut()
  state.forecastHours = 6
  try {
    const run = await runFeed(out)
    assert.equal(run.code, 0, run.stderr)
    const m = parseManifest(JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')), 'https://x.test/')
    assert.ok(!m.layers.wind)
    assert.ok(m.layers.wave)
  } finally { state.forecastHours = 72 }
})

test('every source failing writes nothing and leaves the previous manifest untouched', async () => {
  const out = await newOut()
  await mkdir(join(out, 'ecmwf'), { recursive: true })
  await writeFile(join(out, 'ecmwf', 'keep.json'), '{"keep":true}')
  const previous = '{"v":1,"source":"previous","maxAgeMinutes":60,"layers":{"wind":{"run":"2026-12-01T12:00:00Z","bounds":[-82,7,-77,11],"width":2,"height":2,"frames":[{"valid":"2026-12-01T12:00:00Z","url":"wind/w.json"}]}}}'
  await writeFile(join(out, 'manifest.json'), previous)
  state.forecast = '500'; state.marine = '500'
  try {
    const run = await runFeed(out)
    assert.equal(run.code, 1)
    assert.match(run.stderr, /every source failed/)
    assert.equal(await readFile(join(out, 'manifest.json'), 'utf8'), previous)
    assert.equal(await readFile(join(out, 'ecmwf', 'keep.json'), 'utf8'), '{"keep":true}')
  } finally { state.forecast = 'ok'; state.marine = 'ok' }
})

test('a successful run never deletes sibling directories', async () => {
  const out = await newOut()
  await mkdir(join(out, 'model-v2'), { recursive: true })
  await writeFile(join(out, 'model-v2', 'run.json'), '{"keep":1}')
  const run = await runFeed(out)
  assert.equal(run.code, 0, run.stderr)
  assert.equal(await readFile(join(out, 'model-v2', 'run.json'), 'utf8'), '{"keep":1}')
})

test('re-running rewrites the same frame files instead of growing the tree', async () => {
  const out = await newOut()
  assert.equal((await runFeed(out)).code, 0)
  const first = (await readdir(join(out, 'wind'))).length
  assert.equal((await runFeed(out)).code, 0)
  assert.equal((await readdir(join(out, 'wind'))).length, first)
})

test('an invalid bbox is refused before anything is written', async () => {
  const out = await newOut()
  const run = await new Promise(resolve => {
    execFile(process.execPath, [FEED, '--bbox', '-63,16,-58,11', '--out', out], (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stderr })
    })
  })
  assert.equal(run.code, 2)
  await assert.rejects(stat(join(out, 'manifest.json')))
})

test('preview refuses to overwrite a live manifest unless forced', async () => {
  const out = await newOut()
  assert.equal((await runFeed(out)).code, 0)
  const live = await readFile(join(out, 'manifest.json'), 'utf8')
  const blocked = await runFeed(out, ['--preview'])
  assert.equal(blocked.code, 1)
  assert.equal(await readFile(join(out, 'manifest.json'), 'utf8'), live)
  assert.equal((await runFeed(out, ['--preview', '--force'])).code, 0)
})

test('harmonic station current replaces the marine current layer', async () => {
  const out = await newOut()
  const station = join(out, '..', `harmonics-${process.pid}.json`)
  await writeFile(station, JSON.stringify({
    station: 'Fixture bar',
    constituents: [{ speed: 28.984104, amplitude: 1.2, phase: 0 }, { speed: 15.041069, amplitude: 0.4, phase: 90 }],
    flood: { direction: 20 }, ebb: { direction: 200 }
  }))
  const run = await runFeed(out, ['--current', 'harmonics', '--harmonics', station])
  assert.equal(run.code, 0, run.stderr)
  const m = parseManifest(JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')), 'https://x.test/')
  const layer = m.layers.current
  assert.ok(layer)
  const name = `current-${new Date(layer.frames[0].valid).toISOString().replace(/[-:]/g, '').replace('.000', '')}.json`
  const grid = parseFrame(JSON.parse(await readFile(join(out, 'current', name), 'utf8')), layer)
  const speed = Math.hypot(grid.values[0], grid.north[0])
  assert.ok(speed >= 0 && speed <= 20)
  const v = await runValidate(out)
  assert.equal(v.code, 0, v.stdout + v.stderr)
})
