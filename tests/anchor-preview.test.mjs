import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../public/anchor.js', import.meta.url), 'utf8'), context);
const Anchor = context.PalomaAnchor;

function candidate(overrides = {}) {
  return Object.assign({
    identity: 'vessels.self', usable: true, fix: { lat: 9.386, lon: -79.952 }, notification: 'normal',
    snapshot: { on: true, position: { lat: 9.386, lon: -79.952 }, zone: { type: 'circle', radius: 35 } },
  }, overrides);
}

test('preview starts from a stable authoritative snapshot and drafts position and radius', () => {
  const preview = Anchor.createPreview();
  const json = value => JSON.stringify(value);
  assert.equal(preview.start(candidate()), true);
  assert.equal(json(preview.original), json({ position: { lat: 9.386, lon: -79.952 }, zone: { type: 'circle', radius: 35 } }));
  assert.equal(json(preview.draft), json(preview.original));
  assert.equal(preview.move({ lat: 9.4, lon: -79.9 }), true);
  assert.equal(preview.resize(60), true);
  assert.equal(json(preview.draft), json({ position: { lat: 9.4, lon: -79.9 }, zone: { type: 'circle', radius: 60 } }));
  // The authoritative snapshot is copied, never mutated.
  assert.equal(json(preview.original), json({ position: { lat: 9.386, lon: -79.952 }, zone: { type: 'circle', radius: 35 } }));
  assert.equal(preview.move({ lat: 91, lon: 0 }), false);
  assert.equal(preview.resize(0), false);
});

test('preview refuses to start without a fresh, usable, on-watch normal snapshot', () => {
  const preview = Anchor.createPreview();
  for (const invalid of [
    null, candidate({ usable: false }), candidate({ fix: null }), candidate({ identity: null }),
    candidate({ notification: 'warn' }), candidate({ snapshot: { on: false, position: { lat: 9, lon: -79 }, zone: { type: 'circle', radius: 35 } } }),
    candidate({ snapshot: { on: true, position: null, zone: { type: 'circle', radius: 35 } } }),
    candidate({ snapshot: { on: true, position: { lat: 9, lon: -79 }, zone: { type: 'circle', radius: 0 } } }),
  ]) {
    assert.equal(preview.start(invalid), false);
    assert.equal(preview.draft, null);
  }
});

test('a changed server snapshot cancels the draft instead of applying it to new authority', () => {
  const preview = Anchor.createPreview();
  assert.equal(preview.start(candidate()), true);
  assert.equal(preview.check(candidate()), true);
  const moved = candidate({ snapshot: { on: true, position: { lat: 9.5, lon: -79.9 }, zone: { type: 'circle', radius: 35 } } });
  assert.equal(preview.check(moved), false);
  assert.equal(preview.draft, null);
  assert.equal(preview.check(candidate()), false);
  preview.cancel();
  assert.equal(preview.original, null);
});

test('setZone stays read-only because the integration has no atomic update guard', async () => {
  const watch = Anchor.create({ fetcher: () => Promise.reject(new Error('network disabled')) });
  assert.equal(await watch.command('setZone', {}), false);
  assert.equal(watch.message, Anchor.geometryApplyUnavailable);
});
