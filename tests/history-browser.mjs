// Runs the standalone history fixtures under node --test so CI covers them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';

const script = path.resolve(import.meta.dirname, 'history-proof.mjs');

function run(env) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('close', code => resolve({ code, out }));
  });
}

test('history playback repopulates the rail and restores live values', { timeout: 240000 }, async () => {
  const { code, out } = await run({ HISTORY_DEGRADED: '' });
  assert.equal(code, 0, out);
  assert.match(out, /history scrub, recorded rail, ghost\/track and back-to-live OK/);
});

test('history playback degrades to the greyed state without a recording endpoint', { timeout: 240000 }, async () => {
  const { code, out } = await run({ HISTORY_DEGRADED: '1' });
  assert.equal(code, 0, out);
  assert.match(out, /degraded greyed state OK/);
});

// signalk-to-influxdb2 answers one column per $source; the app must bind each
// path to the column that actually carries the window, not the first one.
test('history binds each reading to the densest $source column', { timeout: 240000 }, async () => {
  const { code, out } = await run({ HISTORY_MULTISOURCE: '1' });
  assert.equal(code, 0, out);
  assert.match(out, /multi-source history binds the dense \$source column OK/);
});

// Amber is the "not live" mark and nothing else: card labels keep their live
// ink, only the banner, the RECORDED tags and the axis past band stay amber.
for (const theme of ['day', 'night']) {
  test(`history amber scope: ${theme} labels keep their ink and only the live-state marks are amber`, { timeout: 240000 }, async () => {
    const { code, out } = await run({ HISTORY_AMBER: '1', HISTORY_THEME: theme });
    assert.equal(code, 0, out);
    assert.match(out, /amber scope OK/);
    assert.equal((out.match(/amber scope OK/g) || []).length, 2, out);
  });
}
