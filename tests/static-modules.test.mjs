import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';

// These shipped modules are served directly and never parsed by Vite.
test('all unbundled dashboard scripts parse in the release Node runtime', () => {
  for (const name of readdirSync('public').filter(file => file.endsWith('.js'))) {
    const { status, stderr } = spawnSync(process.execPath, ['--check', 'public/' + name], { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
  }
});
