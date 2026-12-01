import test from 'node:test'
import assert from 'node:assert/strict'
import { createSignalKStream, indexBindings } from '../src/signalk.ts'

test('a reconnect resubscribes once and discards old stream events', t => {
  const sockets = []
  class FixtureSocket {
    constructor() { this.messages = []; sockets.push(this) }
    send(value) { this.messages.push(JSON.parse(value)) }
    close() { this.onclose?.() }
  }
  const original = globalThis.WebSocket
  globalThis.WebSocket = FixtureSocket
  t.after(() => { globalThis.WebSocket = original })
  const paths = indexBindings({ first: { path: 'sensors.depth' }, second: { path: 'sensors.depth' } })
  assert.deepEqual(paths.get('sensors.depth'), ['first', 'second'])
  const packets = []
  const stream = createSignalKStream(paths.keys(), {
    url: () => 'ws://fixture', connecting() {}, opened() {}, closed() {},
    message: packet => packets.push(packet)
  })
  stream.connect()
  const first = sockets[0]
  first.onopen()
  assert.equal(first.messages[0].subscribe.filter(s => s.path === 'sensors.depth').length, 1)
  assert.equal(first.messages[1].context, 'vessels.*')
  stream.connect()
  sockets[1].onopen()
  first.onmessage({ data: '{"self":"previous"}' })
  sockets[1].onmessage({ data: '{"self":"current"}' })
  sockets[1].onmessage({ data: 'null' })
  assert.deepEqual(packets, [{ self: 'current' }])
})
