import './time-axis.css'
import {
  HOUR, NOW_FRACTION, axisEnd, axisStart, axisTicks, fractionAt, nextPlaybackTime,
  playbackFrames, snapTime, timeAt, type Tick
} from './time-axis-model'

export type TimeAxisHost = 'weather' | 'history'
export type TimeAxisDetail = { time: number; live: boolean; source: 'axis' }

type Options = {
  now?: number
  host?: TimeAxisHost
  allowPast?: boolean
  onTime?: (time: number, detail: TimeAxisDetail) => void
}

const timeText = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
})
const clockText = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })
const PLAY_MS = 900
const SLOW_DRAG_PX_PER_S = 90

// One TimeAxis implementation hosts both surfaces:
//  * `weather` — docked on the chart's bottom edge while the overlay is on;
//  * `history` — a full-width bar under the rail in history mode.
// The same instance can be mounted into either host without losing its cursor.
export class TimeAxis {
  readonly element: HTMLElement
  private readonly rail: HTMLElement
  private readonly ticks: HTMLElement
  private readonly past: HTMLElement
  private readonly nowPin: HTMLElement
  private readonly cursor: HTMLElement
  private readonly cursorTime: HTMLElement
  private readonly playButton: HTMLButtonElement
  private readonly nowButton: HTMLButtonElement
  private readonly readout: HTMLElement
  private readonly livePrefix: HTMLElement
  private readonly readoutTime: HTMLElement
  private readonly options: Options
  private hostElement: HTMLElement | null = null
  private anchor: number
  private cursorTimeValue: number
  private frameTimes: number[] = []
  private allowPast: boolean
  private playing = false
  private timer = 0
  private dragging = false
  private pointerId: number | null = null
  private lastX = 0
  private lastAt = 0
  private speed = 0
  private visuals: number[] = []
  private onResize: () => void

  constructor(host: HTMLElement, options: Options = {}) {
    this.options = options
    this.anchor = options.now ?? Date.now()
    this.cursorTimeValue = this.anchor
    this.allowPast = options.allowPast ?? false
    this.element = document.createElement('section')
    this.element.className = 'time-axis'
    this.element.dataset.host = options.host ?? 'weather'
    this.element.setAttribute('aria-label', 'Time axis')

    this.playButton = document.createElement('button')
    this.playButton.type = 'button'
    this.playButton.className = 'ta-play'
    this.playButton.setAttribute('aria-label', 'Play')
    this.playButton.setAttribute('aria-pressed', 'false')
    this.playButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8L19 12 8 5.6Z"/></svg>'

    this.rail = document.createElement('div')
    this.rail.className = 'ta-rail'
    this.rail.setAttribute('role', 'slider')
    this.rail.tabIndex = 0
    this.rail.setAttribute('aria-label', 'Weather time')

    this.ticks = document.createElement('div')
    this.ticks.className = 'ta-ticks'
    this.ticks.setAttribute('aria-hidden', 'true')
    this.past = document.createElement('div')
    this.past.className = 'ta-past'
    this.past.setAttribute('aria-hidden', 'true')
    this.past.innerHTML = '<span title="No recorded data on this server">No recorded data</span>'
    this.nowPin = document.createElement('div')
    this.nowPin.className = 'ta-now'
    this.nowPin.innerHTML = '<span>NOW</span>'
    this.cursor = document.createElement('div')
    this.cursor.className = 'ta-cursor'
    this.cursorTime = document.createElement('span')
    this.cursorTime.className = 'ta-cursor-time'
    this.cursor.append(this.cursorTime)
    this.rail.append(this.ticks, this.past, this.nowPin, this.cursor)

    this.nowButton = document.createElement('button')
    this.nowButton.type = 'button'
    this.nowButton.className = 'ta-nowbtn'
    this.nowButton.textContent = 'Now'
    this.nowButton.setAttribute('aria-label', 'Back to now')

    this.readout = document.createElement('output')
    this.readout.className = 'ta-readout'
    this.readout.setAttribute('aria-live', 'off')
    // The live prefix keeps its slot when the cursor leaves the live edge, so
    // the readout — and therefore the rail next to it — never changes width
    // mid-scrub.
    this.livePrefix = document.createElement('span')
    this.livePrefix.className = 'ta-live'
    this.livePrefix.textContent = 'Live · '
    this.readoutTime = document.createElement('span')
    this.readout.append(this.livePrefix, this.readoutTime)

    const meta = document.createElement('div')
    meta.className = 'ta-meta'
    meta.append(this.readout, this.nowButton)
    this.element.append(this.playButton, this.rail, meta)

    this.playButton.addEventListener('click', () => this.playing ? this.pause() : this.play())
    this.nowButton.addEventListener('click', () => this.backToNow())
    this.rail.addEventListener('pointerdown', this.down)
    this.rail.addEventListener('pointermove', this.move)
    this.rail.addEventListener('pointerup', this.up)
    this.rail.addEventListener('pointercancel', this.up)
    this.rail.addEventListener('keydown', this.key)
    this.onResize = () => { this.render(); this.markEdgeLabels() }
    window.addEventListener('resize', this.onResize)
    host.append(this.element)
    this.hostElement = host
    this.render()
  }

  /** The instant the axis is asking the host to display. */
  get time() { return this.cursorTimeValue }

  get isPlaying() { return this.playing }

  /** Model frame times last supplied by the host (read-only copy). */
  get frames() { return this.frameTimes.slice() }

  /** Host selects the live-edge reference (real now, or a synthetic preview run). */
  setAnchor(anchor: number) {
    if (!Number.isFinite(anchor) || anchor === this.anchor) return
    this.anchor = anchor
    this.render()
  }

  /** Move the same component to another host, retaining cursor and frames. */
  mount(host: HTMLElement) {
    if (this.hostElement === host) return
    host.append(this.element)
    this.hostElement = host
    this.render()
  }

  show() { this.element.hidden = false; this.render() }
  hide() { this.pause(); this.element.hidden = true }

  /**
   * Host supplies the model frame times. The axis never fetches them.
   * `allowPast` unlocks history recorded by the server (WX-6).
   */
  setFrames(frames: readonly number[], options: { allowPast?: boolean; keepTime?: boolean } = {}) {
    this.frameTimes = frames.filter(Number.isFinite).slice().sort((a, b) => a - b)
    if (options.allowPast !== undefined) this.allowPast = options.allowPast
    if (!options.keepTime) {
      const floor = this.allowPast ? axisStart(this.anchor) : this.anchor
      this.cursorTimeValue = Math.min(axisEnd(this.anchor), Math.max(floor, this.cursorTimeValue))
      this.cursorTimeValue = this.nearestFrame(this.cursorTimeValue)
    }
    this.playButton.disabled = playbackFrames(this.frameTimes, this.anchor, this.allowPast).length < 2
    if (this.playButton.disabled && this.playing) this.pause()
    this.render()
  }

  /** Host or play loop sets the cursor. Emits only when asked. */
  setTime(time: number, options: { emit?: boolean; snap?: boolean; slow?: boolean } = {}) {
    const target = options.snap === false
      ? Math.min(axisEnd(this.anchor), Math.max(this.allowPast ? axisStart(this.anchor) : this.anchor, time))
      : snapTime(time, { anchor: this.anchor, frames: this.frameTimes, slow: options.slow ?? true, allowPast: this.allowPast })
    this.cursorTimeValue = target
    this.render()
    if (options.emit) this.emit()
  }

  /**
   * Advance the live edge. While the user drags or playback runs the pin is
   * frozen, so it can never move under a scrubbing finger.
   */
  reanchor(now = Date.now(), options: { emitIfFollowing?: boolean } = {}) {
    if (this.dragging || this.playing) return
    const following = Math.abs(this.cursorTimeValue - this.anchor) < 1000
    const delta = now - this.anchor
    if (!Number.isFinite(delta) || Math.abs(delta) < 500) return
    this.anchor = now
    if (following) {
      this.cursorTimeValue = now
      this.render()
      if (options.emitIfFollowing !== false) this.emit()
    } else this.render()
  }

  play() {
    if (this.playing || this.playButton.disabled) return
    // Playing from the far end wraps to the live edge before advancing.
    const frames = playbackFrames(this.frameTimes, this.anchor, this.allowPast)
    if (this.cursorTimeValue >= axisEnd(this.anchor) - 1) this.cursorTimeValue = frames[0] ?? this.anchor
    this.playing = true
    this.playButton.setAttribute('aria-pressed', 'true')
    this.playButton.setAttribute('aria-label', 'Pause')
    this.playButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM13 5h3v14h-3z"/></svg>'
    this.render()
    const step = () => {
      if (!this.playing) return
      const next = nextPlaybackTime(this.cursorTimeValue, this.frameTimes, this.anchor, this.allowPast)
      this.cursorTimeValue = next.time
      this.render()
      this.emit()
      if (next.stop) { this.pause(); return }
      this.timer = window.setTimeout(step, PLAY_MS)
    }
    // The first frame change happens after one 900 ms frame, not instantly.
    this.timer = window.setTimeout(step, PLAY_MS)
  }

  pause() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = 0
    if (!this.playing) return
    this.playing = false
    this.playButton.setAttribute('aria-pressed', 'false')
    this.playButton.setAttribute('aria-label', 'Play')
    this.playButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8L19 12 8 5.6Z"/></svg>'
    this.render()
  }

  backToNow() {
    this.pause()
    this.anchor = Date.now()
    this.cursorTimeValue = this.allowPast ? this.anchor : this.nearestFrame(this.anchor)
    this.render()
    this.emit()
  }

  destroy() {
    this.pause()
    window.removeEventListener('resize', this.onResize)
    this.element.remove()
    this.hostElement = null
  }

  private nearestFrame(time: number) {
    if (!this.frameTimes.length) return time
    let nearest = this.frameTimes[0]
    for (const frame of this.frameTimes) if (Math.abs(frame - time) < Math.abs(nearest - time)) nearest = frame
    return nearest
  }

  private live() { return Math.abs(this.cursorTimeValue - this.anchor) < 60_000 }

  private emit() {
    const detail: TimeAxisDetail = { time: this.cursorTimeValue, live: this.live(), source: 'axis' }
    const event = new CustomEvent<TimeAxisDetail>('time', { detail, bubbles: true })
    this.hostElement?.dispatchEvent(event)
    this.options.onTime?.(this.cursorTimeValue, detail)
  }

  private edgeTime(clientX: number) {
    const rect = this.rail.getBoundingClientRect()
    return timeAt((clientX - rect.left) / Math.max(1, rect.width), this.anchor)
  }

  private down = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    event.preventDefault()
    this.pause()
    this.dragging = true
    this.pointerId = event.pointerId
    this.lastX = event.clientX
    this.lastAt = performance.now()
    this.speed = 0
    this.rail.setPointerCapture(event.pointerId)
    this.rail.focus({ preventScroll: true })
    this.scrub(event.clientX, event.clientX, 0)
  }

  private move = (event: PointerEvent) => {
    if (!this.dragging || event.pointerId !== this.pointerId) return
    event.preventDefault()
    this.scrub(this.lastX, event.clientX, performance.now() - this.lastAt)
    this.lastX = event.clientX
    this.lastAt = performance.now()
  }

  private scrub(fromX: number, toX: number, elapsed: number) {
    const distance = Math.abs(toX - fromX)
    if (elapsed > 0) this.speed = this.speed * 0.65 + (distance / elapsed * 1000) * 0.35
    const slow = this.speed > 0 && this.speed < SLOW_DRAG_PX_PER_S
    const raw = this.edgeTime(toX)
    const target = snapTime(raw, { anchor: this.anchor, frames: this.frameTimes, slow, allowPast: this.allowPast })
    // The cursor follows the finger continuously; the emitted time snaps.
    const visual = fractionAt(raw, this.anchor)
    this.cursorTimeValue = target
    this.render(visual)
    if (target !== this.lastEmitted) {
      this.lastEmitted = target
      this.emit()
    }
  }
  private lastEmitted = Number.NaN

  private up = (event: PointerEvent) => {
    if (!this.dragging || event.pointerId !== this.pointerId) return
    this.dragging = false
    this.pointerId = null
    this.speed = 0
    this.lastEmitted = Number.NaN
    if (this.rail.hasPointerCapture(event.pointerId)) this.rail.releasePointerCapture(event.pointerId)
    this.render()
  }

  private key = (event: KeyboardEvent) => {
    const step = event.shiftKey ? HOUR : 3 * HOUR
    let target: number | null = null
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') target = this.cursorTimeValue - step
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') target = this.cursorTimeValue + step
    else if (event.key === 'Home') target = this.allowPast ? axisStart(this.anchor) : this.anchor
    else if (event.key === 'End') target = axisEnd(this.anchor)
    else if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); this.playing ? this.pause() : this.play(); return }
    if (target === null) return
    event.preventDefault()
    this.pause()
    this.setTime(target, { emit: true, slow: event.shiftKey })
  }

  private labelMinute = Number.NaN
  private labelLive = false

  private render(visualFraction?: number) {
    const now = fractionAt(this.anchor, this.anchor)
    this.element.style.setProperty('--ta-now', (now * 100).toFixed(4) + '%')
    this.nowPin.style.left = (now * 100).toFixed(4) + '%'
    const fraction = visualFraction ?? fractionAt(this.cursorTimeValue, this.anchor)
    this.cursor.style.left = (fraction * 100).toFixed(4) + '%'
    const live = this.live()
    // Intl formatting is the expensive part of a scrub frame; the labels only
    // change once a minute, so keep the last strings instead of rebuilding
    // them on every pointermove.
    const minute = Math.floor(this.cursorTimeValue / 60_000)
    if (minute !== this.labelMinute || live !== this.labelLive) {
      this.labelMinute = minute
      this.labelLive = live
      const text = timeText.format(this.cursorTimeValue)
      this.cursorTime.textContent = clockText.format(this.cursorTimeValue)
      this.rail.setAttribute('aria-valuetext', text)
      this.readoutTime.textContent = text
      this.livePrefix.dataset.on = String(live)
      this.livePrefix.setAttribute('aria-hidden', 'true')
    }
    this.element.dataset.live = String(live)
    this.element.dataset.playing = String(this.playing)
    this.past.hidden = this.allowPast
    const unavailable = !this.allowPast
    this.past.style.width = unavailable ? (now * 100).toFixed(4) + '%' : '0%'
    this.rail.setAttribute('aria-valuemin', String(axisStart(this.anchor)))
    this.rail.setAttribute('aria-valuemax', String(axisEnd(this.anchor)))
    this.rail.setAttribute('aria-valuenow', String(this.cursorTimeValue))
    this.renderTicks()
  }

  private renderTicks() {
    const ticks: Tick[] = axisTicks(this.anchor)
    const signature = ticks.map(tick => tick.time).join(',')
    if (signature === this.ticks.dataset.signature) return
    this.ticks.dataset.signature = signature
    this.ticks.replaceChildren()
    for (const tick of ticks) {
      const mark = document.createElement('span')
      mark.className = tick.major ? 'ta-day' : 'ta-hour'
      mark.style.left = (tick.fraction * 100).toFixed(4) + '%'
      if (tick.major) {
        if (tick.label) {
          // Day names get their own span so a boundary at the right edge can be
          // flipped inside the rail instead of running under the Now button.
          const text = document.createElement('span')
          text.className = 'ta-day-label'
          text.textContent = tick.label
          mark.append(text)
        }
      } else if (tick.hour) {
        // The tick mark stays a 1 px hairline; the hour rides with it so CSS can
        // hide the text on the phone rail without losing the mark.
        const text = document.createElement('span')
        text.className = 'ta-hour-label'
        text.textContent = tick.hour
        mark.append(text)
      }
      this.ticks.append(mark)
    }
    this.markEdgeLabels()
  }

  /**
   * A day name at the far right would otherwise run past the rail into the Now
   * button; flip it to end-align with its own tick. An hour label sitting on a
   * six-hour mark that lands exactly on the axis end (the current hour is a
   * six-hour mark) is centred on the tick, so half of it is cut off by the
   * rail: pin it inside too, on whichever edge it overflows. Runs only when the
   * tick row is rebuilt or the rail is resized, never on a scrub frame.
   */
  private markEdgeLabels() {
    const marks = Array.from(this.ticks.querySelectorAll<HTMLElement>('.ta-day'))
    for (const mark of marks) mark.classList.remove('ta-day-end')
    const edge = this.ticks.getBoundingClientRect()
    if (edge.right <= 0) return
    for (const mark of marks) {
      const text = mark.firstElementChild as HTMLElement | null
      if (text && text.getBoundingClientRect().right > edge.right - 2) mark.classList.add('ta-day-end')
    }
    const hours = Array.from(this.ticks.querySelectorAll<HTMLElement>('.ta-hour'))
    for (const mark of hours) mark.classList.remove('ta-hour-start', 'ta-hour-end')
    for (const mark of hours) {
      const text = mark.firstElementChild as HTMLElement | null
      if (!text) continue
      const box = text.getBoundingClientRect()
      if (box.left < edge.left) mark.classList.add('ta-hour-start')
      else if (box.right > edge.right) mark.classList.add('ta-hour-end')
    }
  }
}

export default TimeAxis
