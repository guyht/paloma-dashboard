import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Rail typography is a contract, not a convention: these checks fail the build
// when a card restates a font family in the rail or when a size is used without
// the 10 px floor. They are static (no browser) so they run in every `npm test`.

const read = file => fs.readFileSync(file, 'utf8');
const theme = read('src/instruments/rail-theme.css');
const styles = read('public/styles.css');

function token(name) {
  const match = new RegExp('--' + name + '\\s*:([^;]+);').exec(theme);
  assert.ok(match, 'rail-theme.css defines --' + name);
  return match[1].trim();
}

const tokenNames = ['rail-min-size', 'rail-font-num', 'rail-num-weight', 'rail-num-size',
  'rail-num-size-md', 'rail-num-size-sm', 'rail-num-size-xs', 'rail-num-tracking',
  'rail-font-label', 'rail-label-size', 'rail-label-weight', 'rail-label-tracking',
  'rail-font-mono', 'rail-unit-size', 'rail-secondary-size'];
const sizeNames = ['rail-num-size', 'rail-num-size-md', 'rail-num-size-sm', 'rail-num-size-xs',
  'rail-label-size', 'rail-unit-size', 'rail-secondary-size'];

test('rail type tokens exist with the documented names', () => {
  for (const name of tokenNames) token(name);
});

test('every rail size token is at least the 10 px floor', () => {
  assert.equal(token('rail-min-size'), '10px');
  for (const name of sizeNames) {
    // The large numeral is a clamp(44 … 56); the steps are single px values.
    const px = name === 'rail-num-size'
      ? /^clamp\((\d+)px,[^,]+,\s*(\d+)px\)$/.exec(token(name))
      : /^([\d.]+)px$/.exec(token(name));
    assert.ok(px, '--' + name + ' is a px size or clamp');
    for (const value of px.slice(1)) {
      if (value !== undefined) assert.ok(parseFloat(value) >= 10, '--' + name + ' is at least 10 px');
    }
  }
  assert.match(token('rail-num-size'), /^clamp\(44px,\s*[\d.]+vw,\s*56px\)$/);
});

test('the floor is applied where a size is used, so a token override cannot go below 10 px', () => {
  const uses = [...theme.matchAll(/font-size:\s*([^;}]+)/g)].map(m => m[1].trim());
  assert.ok(uses.length >= 7, 'rail-theme.css sets font sizes');
  for (const value of uses) {
    assert.match(value, /^max\(var\(--rail-min-size\),\s*var\(--rail-[\w-]+\),?\)?$/,
      'rail font-size ' + value + ' is floored on --rail-min-size');
  }
  for (const rule of ['lbl', 'bignum']) {
    const block = new RegExp('#gaugesCol \\.' + rule + '\\{[^}]*font-size:([^;]+)').exec(styles);
    assert.ok(block, 'public/styles.css styles #gaugesCol .' + rule);
    assert.match(block[1], /max\(var\(--rail-min-size\),\s*var\(--rail-[\w-]+\)\)/,
      '#gaugesCol .' + rule + ' is floored');
  }
});

test('rail faces are the app typefaces, never a pixel face or a UA fallback', () => {
  assert.equal(token('rail-font-num'), 'var(--font-ui)');
  assert.equal(token('rail-font-label'), 'var(--font-label)');
  assert.equal(token('rail-font-mono'), 'var(--font-mono)');
  assert.doesNotMatch(theme.toLowerCase(), /arial/);
});

test('no rail source references Silkscreen', () => {
  const files = ['public/styles.css', 'public/index.html', 'src/instruments/rail-theme.css',
    ...fs.readdirSync('src/instruments').filter(f => /\.(svelte|ts|css)$/.test(f)).map(f => path.join('src/instruments', f))];
  for (const file of files) {
    if (/Silkscreen/i.test(read(file))) assert.fail(file + ' references Silkscreen');
  }
});

test('rail role classes consume the tokens instead of restating type', () => {
  for (const rule of ['rail-num', 'rail-label', 'rail-unit', 'rail-secondary']) {
    const block = new RegExp('#gaugesCol \\.' + rule + '\\s*\\{([^}]*)\\}').exec(theme);
    assert.ok(block, 'rail-theme.css styles .' + rule);
    assert.doesNotMatch(block[1], /font-family\s*:\s*['"]/, '.' + rule + ' takes a face from a token');
    assert.match(block[1], /font-size\s*:\s*max\(var\(--rail-min-size\),\s*var\(--rail-/, '.' + rule + ' takes a floored size from a token');
  }
  // The rail's base face is scoped, so no descendant can inherit another one.
  assert.match(theme, /#gaugesCol,\s*\n?\s*\.gauges\s*\{[\s\S]*font-family:\s*var\(--rail-font-num\)/);
  // Form controls get the label face inside the rail as well as at sheet level.
  assert.match(theme, /#gaugesCol :is\(button, input, select, textarea\)\s*\{\s*font-family:\s*var\(--rail-font-label\)/);
});
