// Focused browser proof for the shared TimeAxis at helm width (1024 px).
// One component, two hosts; drag, now-pin, play loop, back-to-now.
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, webkit } from 'playwright'
import { createServer } from 'vite'

const port = 5199
const origin = `http://127.0.0.1:${port}`

// Run the Vite dev server in-process. A spawned `npx vite` child survives a
// SIGTERM to npx and keeps the runner's stdout pipe open, which hangs CI.
async function startServer() {
  const server = await createServer({
    logLevel: 'error',
    server: { port, strictPort: true, host: '127.0.0.1' }
  })
  await server.listen()
  return server
}

test('TimeAxis: smooth 1024 px scrub, frozen now-pin, looping play, two hosts', async t => {
  const server = await startServer()
  const browser = await (process.env.PALOMA_BROWSER === 'webkit' ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin + '/tests/time-axis.html')
    await page.waitForFunction(() => window.axis && document.querySelector('.time-axis'))
    const rail = page.locator('.ta-rail')
    const box = await rail.boundingBox()
    assert.ok(box.width > 800, 'the axis spans the chart bottom edge at 1024 px')

    // WX-4: every six-hour mark carries its hour, the day names keep their own
    // row, and no two labels (hour or day) share a pixel at helm width.
    const labelRects = await page.evaluate(() => {
      const grab = sel => [...document.querySelectorAll(sel)]
        .filter(el => getComputedStyle(el).display !== 'none')
        .map(el => {
          const r = el.getBoundingClientRect()
          return { text: el.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        })
      const railBox = document.querySelector('.ta-rail').getBoundingClientRect()
      return {
        hours: grab('.ta-hour-label'),
        days: grab('.ta-day-label'),
        marks: document.querySelectorAll('.ta-hour').length,
        rail: { left: railBox.left, right: railBox.right, height: railBox.height }
      }
    })
    assert.ok(labelRects.marks >= 9, 'the window still carries its six-hour marks')
    assert.equal(labelRects.hours.length, labelRects.marks, 'every six-hour mark shows its hour')
    for (const label of labelRects.hours) {
      assert.match(label.text, /^\d{2}$/, 'hour text is a 24 h clock hour with no minutes')
      assert.ok(label.left >= labelRects.rail.left - 1 && label.right <= labelRects.rail.right + 1, 'hour labels stay on the rail')
    }
    const allLabels = [...labelRects.hours, ...labelRects.days]
    for (let i = 0; i < allLabels.length; i++) {
      for (let j = i + 1; j < allLabels.length; j++) {
        const a = allLabels[i], b = allLabels[j]
        const overlap = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
        assert.ok(!overlap, `labels "${a.text}" and "${b.text}" overlap at 1024 px`)
      }
    }

    const pin = await page.evaluate(() => {
      const el = document.querySelector('.ta-now')
      const rail = document.querySelector('.ta-rail').getBoundingClientRect()
      return (el.getBoundingClientRect().left - rail.left) / rail.width
    })
    assert.ok(Math.abs(pin - 1 / 3) < 0.002, 'now starts at 33 %, not at the pointer')

    // Fast drag from now to roughly +30 h, sampling the cursor on every step.
    const startX = box.x + box.width / 3
    const y = box.y + box.height / 2
    await page.mouse.move(startX, y)
    await page.mouse.down()
    const cursorXs = new Set()
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(startX + (box.width * 0.5) * i / 12, y)
      await page.waitForTimeout(12)
      cursorXs.add(await page.evaluate(() => document.querySelector('.ta-cursor').style.left))
    }
    await page.mouse.up()
    assert.ok(cursorXs.size >= 10, 'the cursor follows the drag without stepping at 1024 px')
    const drag = await page.evaluate(() => ({ frames: window.axisFrames, now: window.axisNow, events: window.events.slice() }))
    assert.ok(drag.events.length >= 6, 'a drag emits a sequence of times')
    for (const event of drag.events) {
      assert.ok(drag.frames.includes(event.time), 'each emitted time lands on a model frame')
    }
    assert.ok(drag.events.at(-1).time > drag.now + 18 * 3600_000, 'the drag reaches the late forecast')

    const pinDuring = await page.evaluate(() => {
      const el = document.querySelector('.ta-now')
      const rail = document.querySelector('.ta-rail').getBoundingClientRect()
      return (el.getBoundingClientRect().left - rail.left) / rail.width
    })
    assert.ok(Math.abs(pinDuring - 1 / 3) < 0.002, 'the now-pin never moves while scrubbing')
    const boxAfter = await rail.boundingBox()
    for (const key of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(boxAfter[key] - box[key]) < 0.5, `scrubbing must not move the rail (${key})`)
    }

    // Back to now is always present and returns the cursor to the live edge.
    const nowButton = page.getByRole('button', { name: 'Back to now' })
    assert.equal(await nowButton.isVisible(), true)
    await nowButton.click()
    const live = await page.evaluate(() => ({ time: window.axis.time, now: window.axisNow }))
    assert.ok(Math.abs(live.time - Date.now()) < 60_000, 'back-to-now returns to the live edge')

    // Play advances one frame per 900 ms and loops a short forecast range.
    await page.evaluate(() => window.axis.setFrames(window.axisFrames.slice(0, 3), { keepTime: true }))
    await page.evaluate(() => window.axis.setTime(window.axisNow, { emit: false, snap: false }))
    const before = await page.evaluate(() => window.events.length)
    await page.getByRole('button', { name: 'Play' }).click()
    await page.waitForFunction(n => window.events.length >= n + 3, before, { timeout: 6000 })
    const play = await page.evaluate(n => {
      const events = window.events.slice(n)
      return { times: events.map(event => event.time), at: events.map(event => event.at), now: window.axisNow }
    }, before)
    const hour = 3600_000
    assert.equal(play.times[0], play.now + 3 * hour, 'first step is one forecast frame (3 h)')
    assert.equal(play.times[1], play.now + 6 * hour, 'second step is the next frame')
    assert.ok(play.times[2] >= play.now - 1000 && play.times[2] < play.times[1], 'play wraps inside the forecast range')
    assert.ok(play.at[1] - play.at[0] >= 800 && play.at[1] - play.at[0] <= 1200, 'one frame per 900 ms')
    assert.equal(await page.getByRole('button', { name: 'Pause' }).getAttribute('aria-pressed'), 'true')
    await page.getByRole('button', { name: 'Pause' }).click()

    // One component, two hosts: the same instance moves to the history bar
    // with its cursor intact, and the weather host is left clean.
    const carried = await page.evaluate(() => {
      window.axis.setTime(window.axisNow + 6 * 3600_000, { emit: false, snap: false })
      window.mountHistory()
      return window.axis.time - window.axisNow
    })
    assert.ok(Math.abs(carried - 18 * 3600_000) < 1, 'the cursor survives the host change')
    assert.equal(await page.locator('#history .time-axis').count(), 1)
    assert.equal(await page.locator('#chart .time-axis').count(), 0)
    assert.equal(await page.locator('#bottomBar').isVisible(), true)
    const bar = await page.locator('#bottomBar').boundingBox()
    assert.equal(bar.height, 44, 'the previous bottom bar is unchanged when the axis leaves the chart')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})

// WX-4 at phone size: the rail is ~245 px for 13 marks, so the hour row stands
// down and the day names plus the cursor bubble carry the time.
test('TimeAxis at 390 px: hour row suppressed, one row, no label collisions', async t => {
  const server = await startServer()
  const browser = await (process.env.PALOMA_BROWSER === 'webkit' ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin + '/tests/time-axis.html')
    await page.waitForFunction(() => window.axis && document.querySelector('.time-axis'))
    // The fixture chart is a fixed 1024 px stage; make it phone-wide like the
    // real weather host, then let the axis re-place its labels.
    await page.addStyleTag({ content: '#chart{width:100vw!important} #history{width:100vw!important}' })
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    await page.waitForTimeout(100)

    const state = await page.evaluate(() => {
      const railBox = document.querySelector('.ta-rail').getBoundingClientRect()
      const axisBox = document.querySelector('.time-axis').getBoundingClientRect()
      const nowBox = document.querySelector('.ta-nowbtn').getBoundingClientRect()
      const grab = sel => [...document.querySelectorAll(sel)]
        .filter(el => getComputedStyle(el).display !== 'none')
        .map(el => {
          const r = el.getBoundingClientRect()
          return { text: el.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        })
      return {
        rail: { left: railBox.left, right: railBox.right, width: railBox.width, height: railBox.height },
        axisHeight: axisBox.height,
        nowButton: { left: nowBox.left, right: nowBox.right, top: nowBox.top, bottom: nowBox.bottom },
        hours: grab('.ta-hour-label'),
        days: grab('.ta-day-label'),
        marks: document.querySelectorAll('.ta-hour').length
      }
    })
    assert.ok(state.rail.width < 320, 'the phone rail is narrow')
    assert.equal(state.hours.length, 0, 'hour labels are suppressed below 520 px')
    assert.ok(state.marks >= 9, 'the six-hour marks themselves stay')
    assert.ok(state.axisHeight <= 70, 'the axis stays one row')
    assert.ok(state.days.length >= 2, 'day names still label the window')
    for (const day of state.days) {
      assert.ok(day.left >= state.rail.left - 1 && day.right <= state.rail.right + 1, `day label "${day.text}" stays inside the rail`)
      const hitsNow = day.left < state.nowButton.right - 0.5 && state.nowButton.left < day.right - 0.5 &&
        day.top < state.nowButton.bottom - 0.5 && state.nowButton.top < day.bottom - 0.5
      assert.ok(!hitsNow, `day label "${day.text}" must not run under the Now button`)
    }
    for (let i = 0; i < state.days.length; i++) {
      for (let j = i + 1; j < state.days.length; j++) {
        const a = state.days[i], b = state.days[j]
        const overlap = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
        assert.ok(!overlap, `day labels "${a.text}" and "${b.text}" overlap at 390 px`)
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})

// A six-hour mark that lands exactly on the axis end is the case a real helm
// hits for six hours a day: the hour label is centred on the tick, so half of
// it sits past the rail. CI caught this at 12:10 UTC; the anchor is set to a
// boundary here so the check does not depend on when the suite runs.
test('TimeAxis: an hour mark on the axis end keeps its label on the rail', async t => {
  const server = await startServer()
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin + '/tests/time-axis.html')
    await page.waitForFunction(() => window.axis && document.querySelector('.time-axis'))
    const boundary = await page.evaluate(() => {
      const d = new Date()
      d.setMinutes(0, 0, 0)
      d.setHours(d.getHours() - (d.getHours() % 6))
      const anchor = d.getTime()
      window.axis.setAnchor(anchor)
      return anchor
    })
    await page.waitForTimeout(200)
    const state = await page.evaluate(() => {
      const railBox = document.querySelector('.ta-rail').getBoundingClientRect()
      const grab = sel => [...document.querySelectorAll(sel)]
        .filter(el => getComputedStyle(el).display !== 'none')
        .map(el => ({ text: el.textContent, left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right }))
      return {
        rail: { left: railBox.left, right: railBox.right },
        hours: grab('.ta-hour-label'),
        clamped: document.querySelectorAll('.ta-hour-start, .ta-hour-end').length
      }
    })
    assert.ok(state.hours.length >= 8, 'the window still carries its hour labels: ' + JSON.stringify(state))
    for (const hour of state.hours) {
      assert.ok(hour.left >= state.rail.left - 1 && hour.right <= state.rail.right + 1,
        `hour label "${hour.text}" stays inside the rail at a boundary anchor (${boundary}): ${JSON.stringify(state)}`)
    }
    assert.ok(state.clamped >= 1, 'the boundary hour label is pinned inside the rail: ' + JSON.stringify(state))
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})

// The red window is not the instant of the boundary but the half hour after it:
// the last six-hour tick starts on the rail's right edge and crawls inward, so
// its centred label keeps spilling past it for ~30 minutes. CI met that window
// at 12:17 and 12:22 UTC and went red on every open PR. Freeze the anchor just
// after the boundary, where the exact-boundary check above is already satisfied
// by a label pinned flush with the rail.
test('TimeAxis at 1024 px: hour labels stay inside the rail through the six-hour boundary window', async t => {
  const server = await startServer()
  const browser = await (process.env.PALOMA_BROWSER === 'webkit' ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    for (const stamp of ['2026-12-08T12:00', '2026-12-08T12:05', '2026-12-08T12:10']) {
      await page.goto(origin + '/tests/time-axis.html?now=' + stamp)
      await page.waitForFunction(() => window.axis && document.querySelector('.time-axis'))
      const state = await page.evaluate(() => {
        const grab = sel => [...document.querySelectorAll(sel)]
          .filter(el => getComputedStyle(el).display !== 'none')
          .map(el => {
            const r = el.getBoundingClientRect()
            return {
              text: el.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
              flipped: el.parentElement.classList.contains('ta-hour-end')
            }
          })
        const railBox = document.querySelector('.ta-rail').getBoundingClientRect()
        return {
          hours: grab('.ta-hour-label'),
          days: grab('.ta-day-label'),
          marks: document.querySelectorAll('.ta-hour').length,
          rail: { left: railBox.left, right: railBox.right, width: railBox.width }
        }
      })
      assert.ok(state.rail.width > 800, `${stamp}: the axis spans the chart bottom edge at 1024 px`)
      assert.equal(state.hours.length, state.marks, `${stamp}: every six-hour mark shows its hour`)
      for (const label of state.hours) {
        const past = Math.max(state.rail.left - label.left, label.right - state.rail.right)
        assert.ok(past <= 1,
          `${stamp}: hour label "${label.text}" stays on the rail (${past.toFixed(2)} px outside the rail)`)
      }
      assert.ok(state.hours.at(-1).flipped, `${stamp}: the hour tick at the right edge is flipped inside the rail`)
      const allLabels = [...state.hours, ...state.days]
      for (let i = 0; i < allLabels.length; i++) {
        for (let j = i + 1; j < allLabels.length; j++) {
          const a = allLabels[i], b = allLabels[j]
          const overlap = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
          assert.ok(!overlap, `${stamp}: labels "${a.text}" and "${b.text}" overlap at 1024 px`)
        }
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})
