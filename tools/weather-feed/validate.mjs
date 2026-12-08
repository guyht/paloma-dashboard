#!/usr/bin/env node
// Validates a feed output with the real contract parser, not a copy of the rules.
// Imports weather/src/weather-data.ts (Node >= 22.18 strips the types) and runs
// parseManifest + parseFrame over every frame the manifest points at.
//
//   node validate.mjs <out-dir> [--contract <weather-data.ts>] [--min-layers 4] [--min-frames 8]
//
// Exit 0 only if the app's own parser accepts the bytes on disk.

import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !args[i - 1].includes('=')))
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 && i + 1 < args.length ? args[i + 1] : d }

const dir = resolve(positional[0] || '.')
const contract = resolve(opt('contract', new URL('../../weather/src/weather-data.ts', import.meta.url).pathname))
const minLayers = Number(opt('min-layers', '1'))
const minFrames = Number(opt('min-frames', '1'))

const errors = []
const fail = m => errors.push(m)

let contractModule
try {
  contractModule = await import(pathToFileURL(contract).href)
} catch (e) {
  console.error(`validate: cannot load the contract at ${contract}: ${e.message}`)
  process.exit(2)
}
const { parseManifest, parseFrame } = contractModule

let manifestBytes, manifest
try {
  manifestBytes = await readFile(join(dir, 'manifest.json'), 'utf8')
  manifest = JSON.parse(manifestBytes)
} catch (e) {
  console.error(`validate: cannot read ${join(dir, 'manifest.json')}: ${e.message}`)
  process.exit(1)
}

const base = 'https://feed.invalid/weather/manifest.json'
let parsed
try {
  parsed = parseManifest(manifest, base)
} catch (e) {
  console.error('FAIL  parseManifest rejected the manifest: ' + e.message)
  process.exit(1)
}

const ids = Object.keys(parsed.layers)
if (ids.length < minLayers) fail(`only ${ids.length} layers, need ${minLayers}`)

let frameTotal = 0
for (const id of ids) {
  const layer = parsed.layers[id]
  if (layer.frames.length < minFrames) fail(`${id}: ${layer.frames.length} frames, need ${minFrames}`)
  const rawFrames = manifest.layers[id].frames
  for (let i = 0; i < layer.frames.length; i++) {
    const frame = layer.frames[i]
    const file = join(dir, String(rawFrames[i].url).replace(/^\/+/, ''))
    let payload
    try {
      payload = JSON.parse(await readFile(file, 'utf8'))
    } catch (e) {
      fail(`${id} ${new Date(frame.valid).toISOString()}: cannot read frame (${e.message})`)
      continue
    }
    try {
      const grid = parseFrame(payload, layer, frame.valid)
      if (layer.kind === 'forecast' && !grid.values.length) fail(`${id}: empty grid`)
    } catch (e) {
      fail(`${id} ${new Date(frame.valid).toISOString()}: parseFrame rejected the frame (${e.message})`)
      continue
    }
    frameTotal++
  }
}

// A stale compile would silently validate the wrong rules; report which contract was used.
const ver = contractModule.layerIds ? contractModule.layerIds.length + ' layer ids' : 'unknown contract'

if (errors.length) {
  console.error('FAIL')
  for (const e of [...new Set(errors)].slice(0, 40)) console.error('  - ' + e)
  if (errors.length > 40) console.error(`  ... ${errors.length - 40} more`)
  process.exit(1)
}

const summary = ids.map(id => `${id} ${parsed.layers[id].width}x${parsed.layers[id].height}x${parsed.layers[id].frames.length}`).join('  ')
console.log(`PASS  ${summary}`)
console.log(`      ${ids.length} layers, ${frameTotal} frames validated against the contract (${ver})`)
