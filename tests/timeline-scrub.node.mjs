import test from 'node:test';
import assert from 'node:assert/strict';
import { attachScrubbing, cursorUTC } from '../src/timelineScrub.ts';

// Exercise the actual event listeners without a browser or a map.
function timeline(t, max = 168) {
  const frames = new Map();
  let id = 0;
  const clock = {
    requestAnimationFrame(callback) { frames.set(id, callback); return id++; },
    cancelAnimationFrame(handle) { frames.delete(handle); },
  };
  for (const [key, fn] of Object.entries(clock)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = fn;
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : delete globalThis[key]);
  }
  function tick() {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback());
  }
  const bar = new EventTarget();
  let reads = 0;
  const range = Object.assign(new EventTarget(), {
    min: '-24', max: String(max), valueAsNumber: 0,
    focus() {}, setPointerCapture(id) { this.captured = id; },
    getBoundingClientRect() { reads++; return { left: 50, width: 400 }; },
  });
  const hours = [];
  let paused = false;
  range.addEventListener('input', () => hours.push(range.valueAsNumber));
  const detach = attachScrubbing(bar, range, () => { paused = true; });
  function point(type, hour, pointerId = 1) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      clientX: 58 + (hour + 24) * 384 / (max + 24),
      isPrimary: pointerId === 1, button: 0, pointerId, pointerType: 'touch',
    });
    range.dispatchEvent(event);
    return event;
  }
  return { bar, range, hours, point, paused: () => paused, detach, tick, frames, reads: () => reads };
}

test('a quick drag measures and selects only the latest whole hour per frame across Now', t => {
  const { point, range, hours, paused, frames, tick, reads } = timeline(t);
  assert.ok(point('pointerdown', 7).defaultPrevented);
  assert.equal(range.captured, 1);
  assert.ok(paused());
  for (const hour of [8, 49, 53.2]) point('pointermove', hour);
  assert.deepEqual(hours, []);
  assert.equal(reads(), 0);
  assert.equal(frames.size, 1);
  tick();
  assert.equal(reads(), 1);
  assert.deepEqual(hours, [53]);
  for (const hour of [53, 1, 0, -1]) {
    point('pointermove', hour);
    tick();
  }
  point('pointermove', -7);
  point('pointerup', -9);
  assert.equal(frames.size, 0);
  assert.deepEqual(hours, [53, 1, 0, -1, -9]);
  point('pointermove', 15);
  tick();
  assert.deepEqual(hours, [53, 1, 0, -1, -9]);
});

test('drag stays in bounds, ignores other fingers and stops on cancellation or lost capture', t => {
  const { point, hours, detach, frames, tick } = timeline(t, 48);
  point('pointerdown', 70);
  point('pointerdown', 6, 2);
  point('pointermove', -5, 2);
  tick();
  point('pointermove', -30);
  tick();
  point('pointermove', 10);
  point('pointercancel', 0);
  point('pointermove', 4);
  assert.equal(frames.size, 0);
  point('pointerdown', 13);
  point('lostpointercapture', 0);
  point('pointermove', 23);
  assert.equal(frames.size, 0);
  point('pointerdown', 17);
  detach();
  point('pointerdown', 24);
  assert.equal(frames.size, 0);
  tick();
  assert.deepEqual(hours, [48, -24]);
});

function wheel(bar, deltaX, deltaY, deltaMode = 0, { timeStamp = 0, ...extra } = {}) {
  const event = Object.assign(new Event('wheel', { bubbles: true, cancelable: true }), {
    deltaX, deltaY, deltaMode, ...extra,
  });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  bar.dispatchEvent(event);
  return event;
}

test('trackpad accumulates both axes at 48px/hour and commits once per frame', t => {
  const { bar, hours, paused, detach, frames, tick } = timeline(t);
  const first = wheel(bar, 1.5, -0.5);
  assert.ok(first.defaultPrevented);
  assert.ok(first.cancelBubble);
  assert.ok(paused());
  for (let i = 1; i < 31; i++) wheel(bar, 1.5, -0.5);
  assert.equal(frames.size, 0);
  wheel(bar, 1.5, -0.5);
  wheel(bar, 0, 120);
  assert.deepEqual(hours, []);
  assert.equal(frames.size, 1);
  tick();
  assert.deepEqual(hours, [3]);
  wheel(bar, 0, 24);
  tick();
  wheel(bar, -96, -60);
  tick();
  assert.deepEqual(hours, [3, 4, 2]);
  wheel(bar, 0, 48);
  detach();
  assert.equal(frames.size, 0);
  assert.ok(!wheel(bar, 0, 48).defaultPrevented);
  tick();
  assert.deepEqual(hours, [3, 4, 2]);
});

test('line and page wheels reverse immediately at the ends, including a new horizon', t => {
  const { bar, hours, range, tick } = timeline(t, 48);
  range.valueAsNumber = 47;
  wheel(bar, 0, 3, 1);
  tick();
  assert.ok(wheel(bar, 0, 130).defaultPrevented);
  wheel(bar, 0, -1, 2);
  tick();
  wheel(bar, 0, -5000);
  wheel(bar, 1, 0, 2);
  tick();
  range.max = '120';
  wheel(bar, 9000, 10);
  tick();
  assert.deepEqual(hours, [48, 47, -23, 120]);
});

test('pinch, a captured finger and unrelated gestures cannot advance the wheel cursor', t => {
  const { bar, hours, range, point, paused, tick } = timeline(t);
  wheel(bar, 0, 150, 0, { ctrlKey: true });
  assert.equal(paused(), false);
  wheel(bar, 0, 42);
  point('pointerdown', 5);
  wheel(bar, 0, 48);
  point('pointerup', 5);
  wheel(bar, 0, 10);
  // Native inputs such as keyboard or assistive technology stay authoritative.
  range.valueAsNumber = 6;
  range.dispatchEvent(new Event('input'));
  wheel(bar, 0, 42);
  tick();
  assert.deepEqual(hours, [5, 6]);
});

test('native input cancels queued wheel movement and any sub-hour remainder', t => {
  const { bar, range, hours, frames, tick } = timeline(t);
  wheel(bar, 0, 90);
  range.valueAsNumber = 6;
  range.dispatchEvent(new Event('input'));
  tick();
  assert.deepEqual(hours, [6]);
  wheel(bar, 0, 90);
  range.dispatchEvent(new Event('input')); // Same value, still a new gesture.
  assert.equal(frames.size, 0);
  wheel(bar, 0, 6);
  tick();
  assert.deepEqual(hours, [6, 6]);
});

test('native input supersedes a pending drag, even if its release arrives later', t => {
  const { range, hours, point, frames, tick } = timeline(t);
  point('pointerdown', 10);
  range.valueAsNumber = -1;
  range.dispatchEvent(new Event('input'));
  assert.equal(frames.size, 0);
  tick();
  point('pointerup', 11);
  assert.deepEqual(hours, [-1]);
});

test('a programmatic jump before paint wins over a queued wheel step', t => {
  const { bar, range, hours, tick } = timeline(t);
  range.valueAsNumber = 12;
  wheel(bar, 0, 48);
  range.valueAsNumber = 0;
  tick();
  assert.deepEqual(hours, []);
  wheel(bar, 0, 48);
  tick();
  assert.deepEqual(hours, [1]);
});

test('a later scroll never inherits queued hours or pixels from a stalled gesture', t => {
  const { bar, hours, tick } = timeline(t);
  wheel(bar, 0, 92);
  wheel(bar, 0, 6, 0, { timeStamp: 1000 });
  tick();
  assert.deepEqual(hours, []);
});

test('a pointer supersedes a pending wheel even when it starts at the displayed hour', t => {
  const { bar, hours, point, tick } = timeline(t);
  wheel(bar, 0, 90);
  point('pointerdown', 0);
  tick();
  point('pointerup', 0);
  wheel(bar, 0, 6);
  tick();
  assert.deepEqual(hours, []);
});

test('the compact UTC cursor uses the requested instant, not the nearest model run', () => {
  const instant = Date.parse('2026-12-31T19:07:53-05:00');
  assert.deepEqual(cursorUTC(instant), {
    iso: '2027-01-01T00:07:53.000Z', day: '01 Jan', clock: '00:07 UTC',
  });
});

test('a collapsed rail during a resize cannot select a bogus time', t => {
  const { range, hours, point, tick } = timeline(t);
  point('pointerdown', 5);
  tick();
  range.getBoundingClientRect = () => ({ left: 0, width: 0 });
  point('pointermove', 12);
  tick();
  point('pointerup', 13);
  assert.deepEqual(hours, [5]);
});

test('a continuous range preserves sub-hour wind time forward and back', t => {
  const { range, point, hours, tick } = timeline(t);
  range.step = 'any';
  point('pointerdown', 1.5);
  tick();
  point('pointermove', 2.75);
  tick();
  point('pointerup', 1.25);
  assert.deepEqual(hours, [1.5, 2.75, 1.25]);
  range.dispatchEvent(Object.assign(new Event('keydown', {cancelable: true}), {key:'ArrowRight'}));
  assert.equal(range.valueAsNumber, 2.25);
});

test('a trackpad scrubs a continuous field in either direction without waiting a whole hour', t => {
  const { range, bar, hours, tick } = timeline(t);
  range.step = 'any';
  wheel(bar, 0, 12);
  tick();
  wheel(bar, 0, -6);
  tick();
  assert.deepEqual(hours, [.25, .125]);
});
