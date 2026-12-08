// Pure geometry and time arithmetic for the shared TimeAxis.
//
// The axis is a fixed −24 h … +48 h window with "now" pinned at 33 %.
// It never fetches and never owns data: the host supplies frame times and
// receives `time` events. Keeping these rules free of the DOM lets the
// weather overlay and the history bar share one tested implementation.

export const HOUR = 3_600_000
export const PAST_HOURS = 24
export const FUTURE_HOURS = 48
export const SPAN_HOURS = PAST_HOURS + FUTURE_HOURS
/** 24 / 72 — the now-pin never moves while scrubbing. */
export const NOW_FRACTION = PAST_HOURS / SPAN_HOURS

export type Tick = {
  time: number
  fraction: number
  major: boolean
  /** Day-boundary text ("Today"/"Tmrw"/weekday); empty on six-hour ticks. */
  label: string
  /** 24 h clock hour on six-hour ticks ("14", "02"); empty on day boundaries. */
  hour: string
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function axisStart(anchor: number) {
  return anchor - PAST_HOURS * HOUR
}

export function axisEnd(anchor: number) {
  return anchor + FUTURE_HOURS * HOUR
}

/** Fraction across the fixed window, clamped to its edges. */
export function fractionAt(time: number, anchor: number) {
  return clamp((time - axisStart(anchor)) / (SPAN_HOURS * HOUR), 0, 1)
}

/** Inverse of fractionAt. */
export function timeAt(fraction: number, anchor: number) {
  return axisStart(anchor) + clamp(fraction, 0, 1) * SPAN_HOURS * HOUR
}

/**
 * Earliest scrubbable instant. Forecast mode stops at the live edge; a host
 * that has recorded history (WX-6) may unlock the past.
 */
export function scrubFloor(anchor: number, allowPast = false) {
  return allowPast ? axisStart(anchor) : anchor
}

/**
 * Snap a requested instant to the axis. A fast drag follows the model frames
 * (3-hourly in practice); a slow drag resolves to one-hour steps so the
 * cursor can be parked between frames. Anything left of the live edge is
 * unavailable while history is not loaded.
 */
export function snapTime(time: number, options: {
  anchor: number
  frames?: readonly number[]
  slow?: boolean
  allowPast?: boolean
}) {
  const { anchor, frames = [], slow = false, allowPast = false } = options
  const floor = scrubFloor(anchor, allowPast)
  const ceiling = axisEnd(anchor)
  let target = clamp(Number.isFinite(time) ? time : floor, floor, ceiling)
  const step = slow ? HOUR : 3 * HOUR
  if (!slow && frames.length) {
    const usable = frames.filter(frame => Number.isFinite(frame) && frame >= floor && frame <= ceiling).sort((a, b) => a - b)
    let nearest: number | null = null
    for (const frame of usable) if (nearest === null || Math.abs(frame - target) < Math.abs(nearest - target)) nearest = frame
    // Only claim the frame when the drag is actually close to the model grid;
    // an empty region (e.g. the past before history loads) falls back to hours.
    if (nearest !== null && Math.abs(nearest - target) <= 1.5 * HOUR) return nearest
  }
  target = anchor + Math.round((target - anchor) / step) * step
  return clamp(target, floor, ceiling)
}

/** The frame sequence play advances through: forecast frames at/after now. */
export function playbackFrames(frames: readonly number[], anchor: number, allowPast = false) {
  const floor = allowPast ? axisStart(anchor) : anchor - 30 * 60_000
  return frames.filter(frame => Number.isFinite(frame) && frame >= floor && frame <= axisEnd(anchor)).sort((a, b) => a - b)
}

/**
 * Next instant for Play at one frame per 900 ms.
 * Forecast playback loops the forecast range; playback that reaches the
 * live edge from the past stops there instead of replaying a forecast.
 */
export function nextPlaybackTime(current: number, frames: readonly number[], anchor: number, allowPast = false): { time: number; stop: boolean } {
  const usable = playbackFrames(frames, anchor, allowPast)
  if (!usable.length) return { time: anchor, stop: true }
  if (current < anchor - 1) {
    const forward = usable.find(frame => frame > current)
    if (forward !== undefined && forward < anchor) return { time: forward, stop: false }
    return { time: anchor, stop: true }
  }
  const next = usable.find(frame => frame > current + 1)
  if (next !== undefined) return { time: next, stop: false }
  // Wrap to the first forecast frame at or after the live edge.
  const loopStart = usable.find(frame => frame >= anchor - 1) ?? anchor
  return { time: loopStart, stop: false }
}

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short' })
/** 24 h clock, no minutes. Local time, plain arithmetic so ICU cannot pick 24:00. */
const hourText = (time: number) => String(new Date(time).getHours()).padStart(2, '0')
const DAY = 86_400_000

const dayStart = (time: number) => {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/**
 * Six-hourly minor ticks and day-boundary labels across the whole window.
 * Labels describe relative days when near the anchor and weekdays otherwise.
 */
export function axisTicks(anchor: number): Tick[] {
  const start = axisStart(anchor)
  const end = axisEnd(anchor)
  const anchorDay = dayStart(anchor)
  let time = dayStart(start)
  while (time < start) time += 6 * HOUR
  const ticks: Tick[] = []
  let lastLabel = -1
  for (; time <= end; time += 6 * HOUR) {
    const day = dayStart(time)
    const major = time === day
    const offset = Math.round((day - anchorDay) / DAY)
    const fraction = fractionAt(time, anchor)
    let label = ''
    let hour = ''
    if (major) {
      const text = offset === 0 ? 'Today'
        : offset === 1 ? 'Tmrw'
        : offset === -1 ? 'Yest.'
        : WEEKDAY.format(time)
      // Do not stack two day labels when the window starts just after midnight.
      if (fraction - lastLabel > 0.14) { label = text; lastLabel = fraction }
    } else {
      // Every six-hour mark carries its hour; the day boundary's own tick keeps
      // the day name instead, so the two never share an x position.
      hour = hourText(time)
    }
    ticks.push({ time, fraction, major, label, hour })
  }
  return ticks
}

export const sameMinute = (a: number, b: number) => Math.floor(a / 60_000) === Math.floor(b / 60_000)
