// Focused browser proof for the shared TimeAxis at helm width (1024 px).
// One component, two hosts; drag, now-pin, play loop, back-to-now.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import test from 'node:test'
import { chromium, webkit } from 'playwright'

const port = 5199
const origin = `http://127.0.0.1:${port}`

async function startServer() {
  const child = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe']
  })
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(origin + '/tests/time-axis.html')
      if (response.ok) return child
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  child.kill('SIGTERM')
  throw new Error('Vite fixture server did not start')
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
    server.kill('SIGTERM')
  }
})
