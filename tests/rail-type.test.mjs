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

// ---- the design cards built on those tokens (RAIL-3) ----------------------

const cards = read('src/instruments/rail-cards.css');
const cardSources = ['src/instruments/WindCard.svelte', 'src/DepthCard.svelte', 'src/instruments/CourseCard.svelte'];

test('rail card structure restates no type: sizes and faces come from the tokens', () => {
  // rail-cards.css is boxes plus one role that reuses the label tokens. Any
  // size it does state has to be floored on --rail-min-size, and a face must
  // come from a token, so it can never become a second source of rail type.
  assert.doesNotMatch(cards, /font-family\s*:\s*['"]/);
  for (const value of [...cards.matchAll(/font-size:\s*([^;}]+)/g)].map(m => m[1])) {
    assert.match(value, /max\(var\(--rail-min-size\)/, 'rail card size ' + value + ' is floored');
  }
  // The lowercase secondary role takes the label tokens, floor included.
  const word = /#gaugesCol \.rail-word \{([^}]*)\}/.exec(cards)[1];
  assert.match(word, /font-size:\s*max\(var\(--rail-min-size\),\s*var\(--rail-label-size\)\)/);
  assert.doesNotMatch(word, /text-transform/, '.rail-word is the mockup lower case, not caps');
});

test('the reworked cards use rail roles, never their own type or the old dial', () => {
  for (const file of cardSources) {
    const source = read(file);
    assert.doesNotMatch(source, /font-size\s*:/, file + ' sets no font size of its own');
    assert.doesNotMatch(source, /font-family\s*:/, file + ' sets no face of its own');
    assert.match(source, /class="rail-(head|val|line|foot)"/, file + ' uses the card structure');
    assert.match(source, /rail-(num|label|unit|secondary|word)/, file + ' uses rail role classes');
  }
  const wind = read('src/instruments/WindCard.svelte');
  assert.doesNotMatch(wind, /WIND<\/div>/, 'the old WIND heading is gone');
  assert.doesNotMatch(wind, /RST GUST|gustBtn/, 'the reset-gust control is gone');
  assert.doesNotMatch(wind, /<circle|needle|ticksG/, 'the compass dial is gone');
  assert.match(read('src/DepthCard.svelte'), /rail-label">Depth</, 'DEPTH is the short one-line label');
  // No sparkline draws text: the old chart scaled its axis labels down to ~5 px.
  const spark = read('src/instruments/Spark.svelte');
  assert.doesNotMatch(spark, /<text/, 'the sparkline draws no in-chart text');
  assert.match(spark, /rail-word/, 'its caption is a rail role at the label size');
});
