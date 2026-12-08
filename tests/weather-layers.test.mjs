import test from 'node:test'
import assert from 'node:assert/strict'
import { parseManifest } from '../src/weather-data.ts'
import { availability, defaultField, defaultOverlays, fieldStorageKey, layerGroups, layerTiles, modeFromMap, overlayAvailability, readOverlays, resolveField } from '../src/weather-layers.ts'

const base = 'https://boat.test/weather/manifest.json'
const run = '2026-12-01T12:00:00Z'
const layer = { run, bounds: [-82, 7, -77, 11], width: 2, height: 2, frames: [{ valid: run, url: 'f0.json' }] }
const manifest = extra => parseManifest({ v: 1, source: 'Test model', maxAgeMinutes: 120, layers: { wind: layer, swell: layer, pressure: layer, ...extra } }, base)

test('the sheet is three groups of every layer, never a hidden one', () => {
  assert.deepEqual(layerGroups, ['Wind & air', 'Sea', 'Sky'])
  assert.equal(layerTiles.length, 13)
  assert.deepEqual([...new Set(layerTiles.map(tile => tile.group))], layerGroups)
  // Every declared layer id has exactly one tile.
  assert.equal(new Set(layerTiles.map(tile => tile.id)).size, 13)
})

test('an unavailable layer stays visible with the reason in its own words', () => {
  const m = manifest({})
  const radar = availability(m, 'radar')
  assert.equal(radar.available, false)
  assert.equal(radar.badge, 'NO FEED')
  assert.equal(radar.reason, 'Not in this feed')
  assert.equal(radar.warn, true)
  assert.equal(availability(m, 'lightning').available, false)
  // No feed yet is not the same claim as "this feed lacks it".
  assert.equal(availability(null, 'wind').available, false)
  assert.match(availability(null, 'wind').reason, /Waiting/)
})

test('an available layer says whether it is forecast or observed, or a preview', () => {
  const m = manifest({})
  const wind = availability(m, 'wind')
  assert.equal(wind.available, true)
  assert.equal(wind.badge, 'FORECAST')
  assert.equal(wind.warn, false)
  const observed = parseManifest({ v: 1, source: 'GLM', maxAgeMinutes: 30, layers: { lightning: { bounds: [-82, 7, -77, 11], frames: [{ valid: run, url: 's.json' }] } } }, base)
  assert.equal(availability(observed, 'lightning').badge, 'OBSERVED')
  const preview = parseManifest({ v: 1, source: 'Demo', maxAgeMinutes: 60, layers: { wind: layer } }, base)
  preview.preview = true
  assert.equal(availability(preview, 'wind').badge, 'PREVIEW')
})

test('the field is remembered per helm mode, with sail=wind and anchor=swell', () => {
  assert.deepEqual(defaultField, { sail: 'wind', anchor: 'swell' })
  assert.notEqual(fieldStorageKey('sail'), fieldStorageKey('anchor'))
  assert.equal(fieldStorageKey('anchor'), 'paloma-weather-field:anchor')
  // The dashboard calls its sailing mode "underway".
  assert.equal(modeFromMap('underway'), 'sail')
  assert.equal(modeFromMap('anchor'), 'anchor')
  assert.equal(modeFromMap(undefined), 'anchor')
})

test('a stored choice wins, then the mode default, then anything the feed carries', () => {
  const m = manifest({})
  assert.equal(resolveField('anchor', m, 'pressure'), 'pressure')
  assert.equal(resolveField('anchor', m, 'radar'), 'swell', 'a stored layer the feed lacks falls back')
  assert.equal(resolveField('anchor', m, 'nonsense'), 'swell')
  assert.equal(resolveField('sail', m, null), 'wind')
  const noDefaults = parseManifest({ v: 1, source: 'Sparse', maxAgeMinutes: 60, layers: { precip: layer } }, base)
  assert.equal(resolveField('anchor', noDefaults, null), 'precip', 'no swell and no wind still picks a real field')
  assert.equal(resolveField('sail', null, 'gust'), 'wind', 'nothing loaded still names a field')
})

test('overlay switches are independent, persisted, and unavailable ones say why', () => {
  assert.deepEqual(defaultOverlays, { isobars: true, arrows: true, route: true, waypoints: true, ais: true, strikes: false })
  const parsed = readOverlays(JSON.stringify({ route: false, strikes: true }))
  assert.equal(parsed.route, false)
  assert.equal(parsed.strikes, true)
  assert.equal(parsed.isobars, true, 'unset keys keep their default')
  assert.deepEqual(readOverlays('not json'), defaultOverlays)
  assert.deepEqual(readOverlays(null), defaultOverlays)
  assert.equal(overlayAvailability(manifest({}), 'strikes').available, false)
  assert.match(overlayAvailability(manifest({}), 'strikes').reason, /lightning/)
  assert.equal(overlayAvailability(manifest({}), 'isobars').available, true)
  assert.equal(overlayAvailability(manifest({}), 'arrows').available, true)
  assert.equal(overlayAvailability(manifest({}), 'route').available, true)
  const noPressure = parseManifest({ v: 1, source: 'Sparse', maxAgeMinutes: 60, layers: { wind: layer } }, base)
  assert.equal(overlayAvailability(noPressure, 'isobars').available, false)
})
