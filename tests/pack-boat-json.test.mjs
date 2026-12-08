// The tarball must never carry a vessel profile, and installing it must leave
// the vessel's own boat.json byte-identical. Both are checked against real
// `npm pack` output and a real rehearsal install, not against source alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '..')
const installer = join(repo, 'scripts/install-package.sh')
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex')

// A vessel profile: real sources, and a shape the dashboard actually binds.
const vesselProfile = JSON.stringify({
  $schema: './boat.schema.json',
  version: 1,
  items: { navigation: { enabled: true, signals: { sog: { path: 'navigation.speedOverGround', source: 'ngt.12' } } } }
}, null, 2) + '\n'

async function pack() {
  const destination = await mkdtemp(join(tmpdir(), 'paloma-pack-'))
  const output = execFileSync('npm', ['pack', '--json', '--pack-destination', destination],
    { cwd: repo, encoding: 'utf8' })
  const [entry] = JSON.parse(output)
  return { tarball: join(destination, entry.filename), entry }
}

async function scratchPackage() {
  const directory = await mkdtemp(join(tmpdir(), 'paloma-install-'))
  const packageDir = join(directory, 'node_modules/paloma-dashboard')
  await mkdir(join(packageDir, 'public'), { recursive: true })
  await writeFile(join(packageDir, 'public/boat.json'), vesselProfile, { mode: 0o600 })
  return { directory, packageDir, boat: join(packageDir, 'public/boat.json') }
}

test('npm pack ships no vessel profile and a packaged default instead', async () => {
  const { tarball, entry } = await pack()
  try {
    const listed = entry.files.map(file => file.path)
    assert.equal(listed.includes('public/boat.json'), false,
      'the archive carries public/boat.json, which would overwrite the vessel profile on install')
    assert.equal(listed.includes('public/boat.default.json'), true,
      'the archive ships no default profile, so a fresh install would start from a 404')
    assert.equal(listed.includes('public/index.html'), true)
    const names = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split('\n')
    assert.equal(names.includes('package/public/boat.json'), false)
  } finally {
    await rm(resolve(tarball, '..'), { recursive: true, force: true })
  }
})

test('installing the tarball over a vessel leaves boat.json byte-identical', async () => {
  const { tarball } = await pack()
  const { directory, packageDir, boat } = await scratchPackage()
  try {
    const before = sha256(await readFile(boat))
    const beforeMode = (await stat(boat)).mode & 0o777
    const result = spawnSync('bash', [installer, '--package', packageDir, tarball], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.equal(sha256(await readFile(boat)), before, 'install changed the vessel profile')
    assert.equal((await stat(boat)).mode & 0o777, beforeMode, 'install changed the vessel profile mode')
    assert.equal(await readFile(boat, 'utf8'), vesselProfile)
    assert.ok((await stat(join(packageDir, 'public/index.html'))).size > 0)
    assert.match(result.stdout, /boat\.json after\s+[0-9a-f]{64} \(unchanged\)/)
  } finally {
    await rm(directory, { recursive: true, force: true })
    await rm(resolve(tarball, '..'), { recursive: true, force: true })
  }
})

test('an archive that ships boat.json is refused rather than allowed to overwrite the vessel', async () => {
  const { directory, packageDir, boat } = await scratchPackage()
  const archiveDir = await mkdtemp(join(tmpdir(), 'paloma-badpack-'))
  try {
    const payload = join(archiveDir, 'package/public')
    await mkdir(payload, { recursive: true })
    await writeFile(join(payload, 'index.html'), '<!DOCTYPE html><title>bad</title>\n')
    await writeFile(join(payload, 'boat.json'), JSON.stringify({ items: { navigation: { signals: { sog: { source: null } } } } }))
    const hostile = join(archiveDir, 'hostile.tgz')
    execFileSync('tar', ['-czf', hostile, '-C', archiveDir, 'package'])

    const before = sha256(await readFile(boat))
    const result = spawnSync('bash', [installer, '--package', packageDir, hostile], { encoding: 'utf8' })
    assert.equal(result.status, 2, 'installer accepted an archive carrying a vessel profile')
    assert.match(result.stderr, /refused/)
    assert.equal(sha256(await readFile(boat)), before, 'refused install still changed the vessel profile')
  } finally {
    await rm(archiveDir, { recursive: true, force: true })
    await rm(directory, { recursive: true, force: true })
  }
})

test('a first install seeds boat.json from the packaged default, mode 600', async () => {
  const { tarball } = await pack()
  const directory = await mkdtemp(join(tmpdir(), 'paloma-first-'))
  const packageDir = join(directory, 'node_modules/paloma-dashboard')
  try {
    const result = spawnSync('bash', [installer, '--package', packageDir, tarball], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr || result.stdout)
    const boat = join(packageDir, 'public/boat.json')
    const seeded = await readFile(boat)
    assert.equal((await stat(boat)).mode & 0o777, 0o600)
    assert.equal(sha256(seeded), sha256(await readFile(join(packageDir, 'public/boat.default.json'))))
  } finally {
    await rm(directory, { recursive: true, force: true })
    await rm(resolve(tarball, '..'), { recursive: true, force: true })
  }
})
