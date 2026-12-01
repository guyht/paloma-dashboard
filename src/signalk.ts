/** Signal K stream transport. The dashboard owns the lifecycle and vessel state. */
type Bindings = Record<string, { path: string }>
type StreamHandlers = {
  url(): string
  connecting(): void
  opened(): void
  message(packet: Record<string, unknown>): void
  closed(): void
}

export function indexBindings(bindings: Bindings) {
  const paths = new Map<string, string[]>()
  for (const [key, { path }] of Object.entries(bindings)) {
    const existing = paths.get(path)
    if (existing) existing.push(key)
    else paths.set(path, [key])
  }
  return paths
}

function subscriptions(paths: Iterable<string>) {
  const self = new Set([...paths, 'navigation.anchor.*', 'notifications.navigation.anchor'])
  return [
    { context: 'vessels.self', subscribe: Array.from(self, path => ({ path, period: 1000 })) },
    { context: 'vessels.*', subscribe: [
      { path: 'navigation.position', period: 5000 },
      { path: 'navigation.courseOverGroundTrue', period: 5000 },
      { path: 'navigation.speedOverGround', period: 5000 },
      { path: 'name', period: 60000 }
    ] }
  ]
}

export function createSignalKStream(paths: Iterable<string>, handlers: StreamHandlers) {
  const messages = subscriptions(paths).map(request => JSON.stringify(request))
  let active: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined

  function disconnected() {
    active = null
    handlers.closed()
    retry = setTimeout(connect, 10_000)
  }

  function connect() {
    clearTimeout(retry)
    if (active) {
      active.onclose = null
      active.close()
      active = null
    }
    handlers.connecting()
    let socket: WebSocket
    try {
      socket = new WebSocket(handlers.url())
    } catch {
      disconnected()
      return
    }
    active = socket
    socket.onopen = () => {
      if (active !== socket) return
      for (const message of messages) socket.send(message)
      handlers.opened()
    }
    socket.onmessage = event => {
      if (active !== socket) return
      let packet
      try { packet = JSON.parse(event.data) } catch { return }
      if (!packet || typeof packet !== 'object' || Array.isArray(packet)) return
      if (Array.isArray(packet.updates)) {
        packet.updates = packet.updates.filter((update: { values?: unknown } | null) =>
          update && Array.isArray(update.values) &&
          update.values.every(value => value && typeof value.path === 'string'))
      } else if (typeof packet.self !== 'string' || packet.updates !== undefined) return
      handlers.message(packet)
    }
    socket.onclose = () => { if (active === socket) disconnected() }
  }
  return { connect, get socket() { return active } }
}

if (typeof window !== 'undefined') Object.assign(window, { PalomaStream: { indexBindings, createSignalKStream } })
