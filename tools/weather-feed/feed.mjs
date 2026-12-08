#!/usr/bin/env node
// Paloma weather feed — writes the weather manifest contract defined in
// weather/src/weather-data.ts (parseManifest / parseFrame).
//
//   node feed.mjs --bbox <w,s,e,n> --out <dir> [--step 0.25] [--days 5]
//                 [--frame-hours 3] [--max-frames 32] [--preview]
//                 [--current marine|harmonics] [--harmonics <file.json>]
//
// Layers written: wind, gust, pressure, precip, wave, wavePeriod,
// waveDirection, swell, swellPeriod, swellDirection, current.
//
// Sources (free, no key):
//   forecast: ECMWF Open Data 0.25° via Open-Meteo, NOAA GFS 0.25° fallback
//   marine:   Open-Meteo Marine (waves, swell, ocean current)
//   current:  --current harmonics reads a local station harmonic file
//
// Behaviour that matters:
//   * incremental: one file per (layer, valid time); existing frames and any
//     sibling directory in --out are never deleted or rewritten wholesale;
//   * atomic: manifest.json is replaced by rename only after every frame it
//     references has been written, so a reader never sees a half manifest;
//   * fails closed: a failing source drops its layers, and if fewer than four
//     layers with at least eight frames remain, nothing is written at all and
//     the previous manifest stays untouched.

import { mkdir, writeFile, rename, readFile, open } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const EXIT_USAGE = 2
const MIN_LAYERS = 4
const MIN_FRAMES = 8

const FORECAST_BASE = process.env.WEATHER_FEED_FORECAST_BASE || 'https://api.open-meteo.com/v1/forecast'
const MARINE_BASE = process.env.WEATHER_FEED_MARINE_BASE || 'https://marine-api.open-meteo.com/v1/marine'
const FORECAST_MODELS = ['ecmwf_ifs025', 'gfs025']

const args = process.argv.slice(2)
const flag = k => args.includes('--' + k)
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 && i + 1 < args.length ? args[i + 1] : d }

function die(code, message) {
  console.error('feed: ' + message)
  process.exit(code)
}

const nums = (arg('bbox', '') || '').split(',').map(n => Number(n.trim()))
if (nums.length !== 4 || nums.some(n => !Number.isFinite(n))) die(EXIT_USAGE, 'usage: --bbox <w,s,e,n>')
const [W, S, E, N] = nums
// Same rules as parseManifest, so a bad bbox can never reach the writer.
if (!(W >= -180 && W < 180 && E > W && E <= W + 360 && S >= -85 && N <= 85 && N > S)) {
  die(EXIT_USAGE, 'bbox must be w,s,e,n with -180<=w<180, w<e<=w+360, -85<=s<n<=85')
}

const step = Number(arg('step', '0.25'))
if (!(step > 0 && step <= 10)) die(EXIT_USAGE, '--step must be a positive number of degrees')
const days = Math.min(7, Math.max(1, Math.round(Number(arg('days', '5')) || 5)))
const frameHours = Math.max(1, Math.round(Number(arg('frame-hours', '3')) || 3))
const maxFrames = Math.min(144, Math.max(MIN_FRAMES, Math.round(Number(arg('max-frames', '32')) || 32)))
const outArg = arg('out', '')
if (!outArg) die(EXIT_USAGE, 'usage: --out <dir>')
const outDir = resolve(outArg)
const preview = flag('preview')
const force = flag('force')
const batchSize = Math.min(100, Math.max(1, Math.round(Number(arg('batch', '50')) || 50)))
// Open-Meteo counts one call per location, not per HTTP request: a batch of 50
// points is 50 of the free tier's ~600 calls/minute. Pace accordingly.
const callsPerMinute = Math.min(600, Math.max(60, Math.round(Number(arg('rate', '480')) || 480)))
const batchPauseMs = Math.max(0, Math.round(batchSize / callsPerMinute * 60000))
const timeoutMs = Math.max(5000, Math.round(Number(arg('timeout', '60000')) || 60000))
const currentMode = arg('current', 'marine')
if (!['marine', 'harmonics'].includes(currentMode)) die(EXIT_USAGE, '--current must be marine or harmonics')
const harmonicsFile = arg('harmonics', '')

// ---------------------------------------------------------------- geometry
const lats = [], lons = []
for (let y = 0; ; y++) { const v = +(N - y * step).toFixed(6); if (v < S - 1e-9) break; lats.push(v) }
for (let x = 0; ; x++) { const v = +(W + x * step).toFixed(6); if (v > E + 1e-9) break; lons.push(v) }
const width = lons.length, height = lats.length
if (width < 2 || height < 2) die(EXIT_USAGE, 'grid needs at least 2x2 points; reduce --step')
if (width > 512 || height > 512) die(EXIT_USAGE, `grid ${width}x${height} exceeds the contract limit of 512; increase --step`)
const bounds = [W, S, E, N]
const points = []
for (const lat of lats) for (const lon of lons) points.push([lat, lon])

// ---------------------------------------------------------------- helpers
const round = (n, p) => (typeof n === 'number' && Number.isFinite(n)) ? Math.round(n * 10 ** p) / 10 ** p : null
const toRad = d => d * Math.PI / 180
const sleep = ms => new Promise(r => setTimeout(r, ms))
const iso = t => new Date(t).toISOString()
const stamp = t => iso(t).replace(/[-:]/g, '').replace('.000', '')

// Latest 6-hourly cycle at or before now; frames are filtered to start at it.
function modelRun(now = Date.now()) {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Math.floor(d.getUTCHours() / 6) * 6)
}
const parseOpenMeteoTime = t => Date.parse(t.length === 16 ? t + ':00Z' : t.endsWith('Z') ? t : t + 'Z')

async function fetchBatch(base, params, batch, attemptLimit = 3) {
  const lat = batch.map(p => p[0]).join(',')
  const lon = batch.map(p => p[1]).join(',')
  const url = `${base}?latitude=${lat}&longitude=${lon}&${params}&timezone=UTC`
  let last
  for (let attempt = 0; attempt < attemptLimit; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'paloma-weather-feed/1' },
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (res.status === 429) {
        const retry = Number(res.headers.get('retry-after'))
        throw Object.assign(new Error('HTTP 429 (rate limited)'), { retryMs: Number.isFinite(retry) ? Math.min(120000, retry * 1000) : 20000 })
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (body && body.error) throw new Error(`source error: ${body.reason || 'unknown'}`)
      const rows = Array.isArray(body) ? body : [body]
      if (rows.length !== batch.length) throw new Error(`expected ${batch.length} points, got ${rows.length}`)
      if (rows.some(r => !r || !r.hourly || !Array.isArray(r.hourly.time))) throw new Error('point without hourly data')
      return rows
    } catch (e) {
      last = e
      if (attempt < attemptLimit - 1) await sleep(e && e.retryMs ? e.retryMs : 600 * (attempt + 1))
    }
  }
  throw new Error(`${base}: ${last && last.message}`)
}

async function fetchAll(base, params) {
  const out = []
  for (let i = 0; i < points.length; i += batchSize) {
    out.push(...await fetchBatch(base, params, points.slice(i, i + batchSize)))
    if (i + batchSize < points.length) await sleep(batchPauseMs)
  }
  return out
}

function timesOf(rows) {
  const times = rows[0].hourly.time
  for (const r of rows) if (r.hourly.time.length !== times.length) throw new Error('point time axes disagree')
  return times.map(t => {
    const ms = parseOpenMeteoTime(t)
    if (!Number.isFinite(ms)) throw new Error(`unparsable time ${t}`)
    return ms
  })
}

function frameIndices(times, run) {
  const keep = []
  for (let i = 0; i < times.length; i++) {
    const t = times[i]
    if (t < run || t - run > days * 86400000) continue
    if (Math.round((t - run) / 3600000) % frameHours !== 0) continue
    keep.push(i)
  }
  return keep.slice(0, maxFrames)
}

function column(rows, key, ti) {
  const out = new Array(rows.length)
  for (let p = 0; p < rows.length; p++) {
    const v = rows[p]?.hourly?.[key]?.[ti]
    out[p] = typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  return out
}

function finiteCount(values) { let n = 0; for (const v of values) if (v !== null) n++; return n }

// ---------------------------------------------------------------- sources
async function loadForecast() {
  const params = [
    'hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,precipitation',
    'wind_speed_unit=kn',
    'precipitation_unit=mm',
    'cell_selection=nearest',
    `forecast_days=${days}`
  ].join('&')
  const failures = []
  for (const model of FORECAST_MODELS) {
    try {
      return { rows: await fetchAll(FORECAST_BASE, `${params}&models=${model}`), model }
    } catch (e) {
      failures.push(`${model}: ${e.message}`)
    }
  }
  throw new Error(failures.join('; '))
}

async function loadMarine() {
  const params = [
    'hourly=wave_height,wave_period,wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction,ocean_current_velocity,ocean_current_direction',
    'speed_unit=kn',
    'cell_selection=sea',
    `forecast_days=${days}`
  ].join('&')
  return { rows: await fetchAll(MARINE_BASE, params), model: 'open-meteo marine' }
}

// Local harmonic station: {station, constituents:[{speed (deg/h), amplitude (kn), phase (deg)}],
// flood:{direction}, ebb:{direction}}. The bbox gets one uniform stream along the
// station axis, which is what a single station can honestly claim.
function loadHarmonics(file) {
  if (!file) throw new Error('--current harmonics requires --harmonics <file.json>')
  let raw
  try { raw = readFileSync(resolve(file), 'utf8') } catch (e) { throw new Error(`cannot read harmonics file: ${e.message}`) }
  let doc
  try { doc = JSON.parse(raw) } catch (e) { throw new Error(`harmonics file is not JSON: ${e.message}`) }
  const constituents = Array.isArray(doc.constituents) ? doc.constituents : []
  if (!constituents.length) throw new Error('harmonics file needs a non-empty constituents array')
  for (const c of constituents) {
    if (!Number.isFinite(c.speed) || !Number.isFinite(c.amplitude) || !Number.isFinite(c.phase)) {
      throw new Error('each constituent needs numeric speed (deg/h), amplitude (kn) and phase (deg)')
    }
  }
  const flood = Number.isFinite(doc.flood?.direction) ? doc.flood.direction : 45
  const ebb = Number.isFinite(doc.ebb?.direction) ? doc.ebb.direction : (flood + 180) % 360
  return { station: String(doc.station || 'harmonic station'), constituents, flood, ebb }
}

// ---------------------------------------------------------------- layer spec
const LAYERS = [
  { id: 'wind', source: 'forecast', vector: true, precision: 1, vars: { speed: 'wind_speed_10m', dir: 'wind_direction_10m' } },
  { id: 'gust', source: 'forecast', precision: 1, vars: { value: 'wind_gusts_10m' } },
  { id: 'pressure', source: 'forecast', precision: 1, vars: { value: 'pressure_msl' } },
  { id: 'precip', source: 'forecast', precision: 2, floor: 0, vars: { value: 'precipitation' } },
  { id: 'wave', source: 'marine', precision: 2, vars: { value: 'wave_height' } },
  { id: 'wavePeriod', source: 'marine', precision: 1, vars: { value: 'wave_period' } },
  { id: 'waveDirection', source: 'marine', precision: 0, wrap360: true, vars: { value: 'wave_direction' } },
  { id: 'swell', source: 'marine', precision: 2, vars: { value: 'swell_wave_height' } },
  { id: 'swellPeriod', source: 'marine', precision: 1, vars: { value: 'swell_wave_period' } },
  { id: 'swellDirection', source: 'marine', precision: 0, wrap360: true, vars: { value: 'swell_wave_direction' } },
  { id: 'current', source: currentMode === 'harmonics' ? 'harmonics' : 'marine', vector: true, precision: 2, vars: { speed: 'ocean_current_velocity', dir: 'ocean_current_direction' } }
]

function buildLayer(spec, rows, times, indices) {
  const frames = []
  for (const ti of indices) {
    let values, north
    if (spec.source === 'harmonics') {
      const h = times[ti] / 3600000
      let signed = 0
      for (const c of spec.harmonics.constituents) signed += c.amplitude * Math.cos(toRad(c.speed * h - c.phase))
      const dir = signed >= 0 ? spec.harmonics.flood : spec.harmonics.ebb
      const rate = Math.abs(signed)
      values = new Array(width * height).fill(round(-rate * Math.sin(toRad(dir)), spec.precision))
      north = new Array(width * height).fill(round(-rate * Math.cos(toRad(dir)), spec.precision))
      if (!finiteCount(values)) continue
      frames.push({ valid: times[ti], payload: { values, north } })
      continue
    }
    if (spec.vector) {
      const speed = column(rows, spec.vars.speed, ti)
      const dir = column(rows, spec.vars.dir, ti)
      values = new Array(rows.length)
      north = new Array(rows.length)
      for (let p = 0; p < rows.length; p++) {
        const s = speed[p], d = dir[p]
        if (s === null || d === null) { values[p] = null; north[p] = null; continue }
        // Open-Meteo directions are "from"; the grid stores the flow vector.
        values[p] = round(-s * Math.sin(toRad(d)), spec.precision)
        north[p] = round(-s * Math.cos(toRad(d)), spec.precision)
      }
      const filled = finiteCount(values)
      if (!filled) continue
      if (filled < rows.length * 0.5) throw new Error(`${rows.length - filled}/${rows.length} points are land or nodata`)
      frames.push({ valid: times[ti], payload: { values, north } })
    } else {
      values = column(rows, spec.vars.value, ti).map(v => {
        if (v === null) return null
        // Model noise puts tiny negatives in accumulations, and direction can
        // arrive as 360; both are normalised rather than rejected downstream.
        let n = spec.floor !== undefined ? Math.max(spec.floor, v) : v
        if (spec.wrap360) n = ((n % 360) + 360) % 360
        return round(n, spec.precision)
      })
      const filled = finiteCount(values)
      if (!filled) continue
      if (filled < rows.length * 0.25) throw new Error(`${rows.length - filled}/${rows.length} points have no value`)
      frames.push({ valid: times[ti], payload: { values } })
    }
  }
  if (frames.length < MIN_FRAMES) throw new Error(`only ${frames.length} usable frames (need ${MIN_FRAMES})`)
  return frames
}

// ---------------------------------------------------------------- preview
function previewLayers(run) {
  const validTimes = []
  for (let i = 0; i < 13; i++) validTimes.push(run + i * frameHours * 3600000)
  const out = {}
  for (const spec of LAYERS) {
    out[spec.id] = validTimes.map((valid, index) => {
      const values = new Array(width * height)
      const north = spec.vector ? new Array(width * height) : undefined
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const p = y * width + x, t = index * 0.26
        const cx = 0.5 + index * 0.012, cy = 0.52 - index * 0.008
        const dx = x / (width - 1) - cx, dy = y / (height - 1) - cy
        const d = Math.hypot(dx, dy), angle = Math.atan2(dy, dx) + Math.PI * 0.54
        const ripple = 0.5 + 0.5 * Math.sin(x * 0.27 + y * 0.29 + t)
        const band = 0.5 + 0.5 * Math.cos(y * 0.24 - t), mass = Math.exp(-10 * d * d)
        const set = (v, n) => { values[p] = round(v, spec.precision); if (north) north[p] = round(n, spec.precision) }
        switch (spec.id) {
          case 'wind': set(-3 + Math.cos(angle) * (9 + 10 * mass) * (0.35 + 0.65 * band), -Math.sin(angle) * (8 + 7 * mass) * (0.4 + 0.6 * band)); break
          case 'current': set(-1.2 * mass + 0.8 * ripple, 0.55 * Math.sin(x * 0.18 - y * 0.15 + t)); break
          case 'gust': set(4 + 18 * mass + 8 * ripple); break
          case 'pressure': set(1034 - 16 * mass - 4 * band); break
          case 'precip': set(4 * mass * ripple); break
          case 'wave': set(0.4 + 3 * mass + 1.7 * band * ripple); break
          case 'wavePeriod': set(5 + 5 * mass + 1.5 * band); break
          case 'waveDirection': set((300 + 60 * Math.sin(x * 0.11 + y * 0.07)) % 360); break
          case 'swell': set(0.3 + 2 * mass + 1 * band); break
          case 'swellPeriod': set(9 + 4 * mass + 1.5 * ripple); break
          case 'swellDirection': set((290 + 40 * Math.cos(y * 0.13 + t * 0.3)) % 360); break
          default: set(0)
        }
      }
      return { valid, payload: north ? { values, north } : { values } }
    })
  }
  return out
}

// ---------------------------------------------------------------- writer
async function writeManifestAtomic(dir, manifest) {
  const tmp = join(dir, `.manifest.${process.pid}.tmp`)
  const handle = await open(tmp, 'w')
  try { await handle.writeFile(JSON.stringify(manifest) + '\n'); await handle.sync() } finally { await handle.close() }
  await rename(tmp, join(dir, 'manifest.json'))
}

async function readExistingManifest(dir) {
  try { return JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) } catch { return null }
}

async function main() {
  const now = Date.now()
  const run = modelRun(now)
  const notes = []
  const produced = {}
  const models = {}

  if (preview) {
    const existing = await readExistingManifest(outDir)
    if (existing && !existing.preview && !force) {
      die(1, `${outDir}/manifest.json holds a live manifest; refusing to overwrite it with preview data (use --force)`)
    }
    Object.assign(produced, previewLayers(run))
    notes.push('preview: synthetic fields, no network')
  } else {
    const needed = new Set(LAYERS.map(l => l.source))
    const rows = {}, times = {}, indices = {}
    if (needed.has('forecast')) {
      try { const f = await loadForecast(); rows.forecast = f.rows; models.forecast = f.model; notes.push(`forecast: ${f.model}`) }
      catch (e) { notes.push(`forecast dropped: ${e.message}`) }
    }
    if (needed.has('marine')) {
      try { const m = await loadMarine(); rows.marine = m.rows; models.marine = m.model; notes.push(`marine: ${m.model}`) }
      catch (e) { notes.push(`marine dropped: ${e.message}`) }
    }
    if (needed.has('harmonics')) {
      try { rows.harmonics = loadHarmonics(harmonicsFile); models.harmonics = rows.harmonics.station; notes.push(`current: harmonic station ${rows.harmonics.station}`) }
      catch (e) { notes.push(`harmonics dropped: ${e.message}`) }
    }
    if (!Object.keys(rows).length) die(1, 'every source failed; nothing written: ' + notes.join(' | '))

    for (const key of Object.keys(rows)) {
      if (key === 'harmonics') continue
      times[key] = timesOf(rows[key])
      indices[key] = frameIndices(times[key], run)
      if (indices[key].length < MIN_FRAMES) notes.push(`${key}: only ${indices[key].length} frames in range`)
    }

    for (const spec of LAYERS) {
      if (!rows[spec.source]) continue
      try {
        if (spec.source === 'harmonics') {
          const axis = Object.keys(indices).find(k => indices[k].length >= MIN_FRAMES)
          if (!axis) { notes.push('current dropped: no time axis for harmonics'); continue }
          produced[spec.id] = buildLayer({ ...spec, harmonics: rows.harmonics }, null, times[axis], indices[axis])
        } else {
          if (!indices[spec.source] || indices[spec.source].length < MIN_FRAMES) { notes.push(`${spec.id} dropped: no usable time axis`); continue }
          produced[spec.id] = buildLayer(spec, rows[spec.source], times[spec.source], indices[spec.source])
        }
      } catch (e) {
        notes.push(`${spec.id} dropped: ${e.message}`)
      }
    }
  }

  const ids = Object.keys(produced)
  if (ids.length < MIN_LAYERS) die(1, `only ${ids.length} layers produced (need ${MIN_LAYERS}); nothing written: ` + notes.join(' | '))

  // Frames first (idempotent, one file per layer/valid time), manifest last.
  await mkdir(outDir, { recursive: true })
  const manifestLayers = {}
  for (const id of ids) {
    const dir = join(outDir, id)
    await mkdir(dir, { recursive: true })
    const frames = []
    for (const frame of produced[id]) {
      const name = `${id}-${stamp(frame.valid)}.json`
      await writeFile(join(dir, name), JSON.stringify(frame.payload) + '\n')
      frames.push({ valid: iso(frame.valid), url: `${id}/${name}` })
    }
    manifestLayers[id] = { run: iso(run), bounds, width, height, frames }
  }

  const manifest = {
    v: 1,
    source: preview ? 'Paloma preview (synthetic)' : 'Open-Meteo ECMWF/GFS + marine',
    maxAgeMinutes: 720,
    layers: manifestLayers,
    ...(preview ? { preview: true } : {})
  }
  await writeManifestAtomic(outDir, manifest)
  await writeFile(join(outDir, 'meta.json'), JSON.stringify({
    run: iso(run), generatedAt: iso(now), preview, bounds, step, width, height,
    frameHours, days, models, layers: Object.fromEntries(ids.map(id => [id, produced[id].length])), notes
  }, null, 2) + '\n')

  console.log(JSON.stringify({
    ok: true, out: outDir, grid: `${width}x${height}`, step,
    layers: Object.fromEntries(ids.map(id => [id, produced[id].length])), notes
  }))
}

main().catch(e => {
  console.error('feed: ' + (e && e.stack || e))
  process.exit(1)
})
