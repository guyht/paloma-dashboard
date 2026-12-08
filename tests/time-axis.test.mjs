import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOUR, NOW_FRACTION, SPAN_HOURS, axisEnd, axisStart, axisTicks, fractionAt, nextPlaybackTime,
  playbackFrames, snapTime, timeAt
} from '../src/time-axis-model.ts'

// Fixed local anchor: 2026-12-07 18:00 local, mid-week and not a DST edge.
const anchor = new Date(2026, 11, 7, 18, 0, 0, 0).getTime()
const at = (hours) => anchor + hours * HOUR
const forecast = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48].map(at)

test('now is pinned at one third of the −24 h … +48 h window', () => {
  assert.equal(SPAN_HOURS, 72)
  assert.equal(NOW_FRACTION, 1 / 3)
  assert.equal(fractionAt(anchor, anchor), 1 / 3)
  assert.equal(fractionAt(axisStart(anchor), anchor), 0)
  assert.equal(fractionAt(axisEnd(anchor), anchor), 1)
  assert.ok(Math.abs(timeAt(NOW_FRACTION, anchor) - anchor) < 1)
})

test('fraction and time round-trip across the whole window', () => {
  for (const hours of [-24, -17, -1, 0, 3, 18, 47, 48]) {
    const time = at(hours)
    assert.ok(Math.abs(timeAt(fractionAt(time, anchor), anchor) - time) < 1)
  }
})

test('fast drag snaps to supplied model frames; slow drag resolves to the hour', () => {
  // +5 h is nearest the 6 h frame (1 h away) rather than 3 h (2 h away).
  assert.equal(snapTime(at(5), { anchor, frames: forecast }), at(6))
  assert.equal(snapTime(at(5.6), { anchor, frames: forecast }), at(6))
  // Slow drag keeps 1 h resolution, independent of the frame grid.
  assert.equal(snapTime(at(5), { anchor, frames: forecast, slow: true }), at(5))
  assert.equal(snapTime(at(5.4), { anchor, frames: forecast, slow: true }), at(5))
  // With no frames, fast drag uses 3 h steps aligned to the UTC hour.
  assert.equal(snapTime(at(4.4), { anchor }), at(3))
  assert.equal(snapTime(at(4.6), { anchor }), at(6))
})

test('the left half is unavailable until history is loaded', () => {
  assert.equal(snapTime(at(-6), { anchor, frames: forecast }), anchor)
  assert.equal(snapTime(at(-6), { anchor, frames: forecast, allowPast: true }), at(-6))
  assert.equal(snapTime(at(-30), { anchor, allowPast: true }), axisStart(anchor))
  assert.equal(snapTime(at(60), { anchor }), axisEnd(anchor))
})

test('play advances one frame at a time and loops the forecast range', () => {
  const times = playbackFrames(forecast, anchor)
  assert.equal(times[0], anchor)
  assert.equal(times.at(-1), at(48))
  let cursor = anchor
  const seen = []
  for (let i = 0; i < 4; i++) {
    const next = nextPlaybackTime(cursor, forecast, anchor)
    cursor = next.time
    seen.push(cursor)
    assert.equal(next.stop, false)
  }
  assert.deepEqual(seen, [at(3), at(6), at(9), at(12)])
  const wrapped = nextPlaybackTime(at(48), forecast, anchor)
  assert.deepEqual(wrapped, { time: anchor, stop: false })
})

test('playback reaching the live edge from the past stops instead of replaying', () => {
  const next = nextPlaybackTime(at(-6), forecast, anchor)
  assert.deepEqual(next, { time: anchor, stop: true })
  // Observed frames may be sparse and irregular; each is still one 900 ms step.
  const observed = [at(-9), at(-6), at(-2), anchor]
  assert.deepEqual(nextPlaybackTime(at(-9), observed, anchor, true), { time: at(-6), stop: false })
  assert.deepEqual(nextPlaybackTime(at(-2), observed, anchor, true), { time: anchor, stop: true })
})

test('day boundaries and six-hourly ticks span the whole window', () => {
  const ticks = axisTicks(anchor)
  assert.ok(ticks.length >= 10)
  assert.ok(ticks.every((tick, i) => tick.fraction >= 0 && tick.fraction <= 1 && (!i || tick.time > ticks[i - 1].time)))
  const labels = ticks.filter(tick => tick.label).map(tick => tick.label)
  assert.ok(labels.includes('Today'))
  assert.ok(labels.includes('Tmrw'))
  // Never two labels stacked at the same edge.
  const labelled = ticks.filter(tick => tick.label).map(tick => tick.fraction)
  for (let i = 1; i < labelled.length; i++) assert.ok(labelled[i] - labelled[i - 1] > 0.14)
})
