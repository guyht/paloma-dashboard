import { Map as ChartMap, Marker, NavigationControl, type StyleSpecification } from 'maplibre-gl'

type Camera = { lon: number; lat: number; zoom: number }
type Point = { lon: number; lat: number }
type Vessel = Point & { id: string; label: string; own: boolean; stale: boolean }

function prepareStyle(style: StyleSpecification, base: string, flat: boolean) {
  // MapLibre resolves relative resources against the page. Signal K can serve
  // the style and its tiles from a different path or a different origin.
  function absolute(value: string) {
    const url = new URL(value, base)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error('Unsupported chart asset URL')
    return url.href.replace(/%7B/gi, '{').replace(/%7D/gi, '}')
  }
  for (const source of Object.values(style.sources)) {
    if ('url' in source && source.url) source.url = absolute(source.url)
    if ('tiles' in source && source.tiles) source.tiles = source.tiles.map(absolute)
    if (source.type === 'geojson' && typeof source.data === 'string') source.data = absolute(source.data)
    if (source.type === 'video') source.urls = source.urls.map(absolute)
  }
  if (style.glyphs) style.glyphs = absolute(style.glyphs)
  if (typeof style.sprite === 'string') style.sprite = absolute(style.sprite)
  else if (Array.isArray(style.sprite)) style.sprite = style.sprite.map(sprite => ({ ...sprite, url: absolute(sprite.url) }))
  // Both pane cameras share the dashboard's Mercator coordinate system.
  style.projection = { type: 'mercator' }
  if (flat) delete style.terrain
  return style
}

function openMap(host: HTMLElement, url: string, camera: Camera, interactive: boolean) {
  return new ChartMap({
    container: host, style: url, transformStyle: (_, style) => prepareStyle(style, url, !interactive),
    center: [camera.lon, camera.lat], zoom: camera.zoom, bearing: 0, pitch: interactive ? 45 : 0,
    minZoom: -2, maxZoom: 24, maxPitch: interactive ? 75 : 0, renderWorldCopies: false,
    interactive, attributionControl: { compact: true }, trackResize: interactive,
    ...(interactive ? {} : { transformConstrain: (center, zoom) => ({ center, zoom }) })
  })
}

class StylePane {
  private map?: ChartMap
  private url = ''
  private status = 'loading'
  private size = ''

  constructor(private host: HTMLElement, private changed: () => void) {}

  suspend() {
    this.map?.remove()
    this.map = undefined
    this.url = ''
    this.size = ''
  }

  update(url: string, camera: Camera) {
    this.host.hidden = false
    this.host.dataset.renderer = 'maplibre-style'
    if (url !== this.url) {
      this.suspend()
      this.url = url
      this.status = 'loading'
      try {
        const map = this.map = openMap(this.host, url, camera, false)
        map.getCanvas().removeAttribute('tabindex')
        map.on('idle', () => {
          if (this.map === map && this.status === 'loading') { this.status = 'complete'; this.changed() }
        })
        map.on('error', () => {
          if (this.map === map && this.status !== 'webgl') { this.status = 'failed'; this.changed() }
        })
        map.on('webglcontextlost', () => {
          if (this.map === map) { this.status = 'webgl'; this.changed() }
        })
        map.on('webglcontextrestored', () => {
          if (this.map === map) { this.status = 'loading'; this.changed() }
        })
      } catch { this.status = 'webgl' }
    }
    const map = this.map
    if (map && this.status !== 'webgl') {
      const size = this.host.clientWidth + '/' + this.host.clientHeight
      if (size !== this.size) { map.resize(); this.size = size }
      const center = map.getCenter()
      if (Math.abs(center.lng - camera.lon) > 1e-8 || Math.abs(center.lat - camera.lat) > 1e-8 || Math.abs(map.getZoom() - camera.zoom) > 1e-8) {
        this.status = 'loading'
        map.jumpTo({ center: [camera.lon, camera.lat], zoom: camera.zoom })
      }
    }
    return this.status
  }
}

function explore(url: string, camera: Camera, vessels: () => Vessel[], distance: (a: Point, b: Point) => string) {
  const dialog = document.querySelector<HTMLDialogElement>('#sceneDialog')!
  const status = dialog.querySelector<HTMLOutputElement>('output')!
  const host = dialog.querySelector<HTMLElement>('.scene-map')!
  const measure = dialog.querySelector<HTMLButtonElement>('#sceneMeasure')!
  const warning = dialog.querySelector<HTMLElement>('.scene-warning')!
  warning.hidden = true
  measure.disabled = true
  dialog.showModal()
  status.textContent = 'Loading chart…'
  let map: ChartMap
  try { map = openMap(host, url, camera, true) }
  catch { status.textContent = '3D requires WebGL. Close to return to the chart.'; return }
  measure.disabled = false
  map.addControl(new NavigationControl({ visualizePitch: true }))
  const markers = new Map<string, Marker>()
  let points: Point[] = [], measuring = false
  const endpoints: Marker[] = []
  const summary = () => map.getTerrain() ? 'Terrain from chart elevation data' : 'Pitched chart · no elevation data'
  function refresh() {
    const current = new Set<string>()
    for (const vessel of vessels()) {
      current.add(vessel.id)
      let marker = markers.get(vessel.id)
      if (!marker) {
        const el = document.createElement('button')
        el.className = vessel.own ? 'scene-vessel own' : 'scene-vessel'
        el.addEventListener('click', e => { if (!measuring) { e.stopPropagation(); status.textContent = el.title } })
        marker = new Marker({ element: el }).setLngLat([vessel.lon, vessel.lat]).addTo(map)
        markers.set(vessel.id, marker)
      }
      marker.setLngLat([vessel.lon, vessel.lat])
      marker.getElement().title = vessel.label + (vessel.stale ? ' · stale' : '')
      marker.getElement().setAttribute('aria-label', marker.getElement().title)
      marker.getElement().classList.toggle('stale', vessel.stale)
    }
    for (const [id, marker] of markers) if (!current.has(id)) { marker.remove(); markers.delete(id) }
  }
  function clearMeasure() {
    points = []
    for (const marker of endpoints.splice(0)) marker.remove()
  }
  function toggle() {
    measuring = !measuring
    clearMeasure()
    measure.setAttribute('aria-pressed', String(measuring))
    status.textContent = measuring ? 'Select two points on the chart' : summary()
  }
  measure.setAttribute('aria-pressed', 'false')
  measure.addEventListener('click', toggle)
  map.on('load', () => { status.textContent = summary() })
  map.on('error', () => { warning.hidden = false })
  map.on('click', event => {
    if (!measuring) return
    if (points.length === 2) clearMeasure()
    const point = { lon: event.lngLat.lng, lat: event.lngLat.lat }
    points.push(point)
    const el = document.createElement('span')
    el.className = 'scene-endpoint'
    el.textContent = String(points.length)
    endpoints.push(new Marker({ element: el }).setLngLat(event.lngLat).addTo(map))
    status.textContent = points.length === 2 ? distance(points[0], point) : 'Select the second point'
  })
  refresh()
  const interval = window.setInterval(refresh, 1000)
  dialog.addEventListener('close', () => {
    clearInterval(interval)
    measure.removeEventListener('click', toggle)
    for (const marker of markers.values()) marker.remove()
    clearMeasure()
    map.remove()
  }, { once: true })
}

Object.assign(window, { PalomaStyle: { create: (host: HTMLElement, changed: () => void) => new StylePane(host, changed), explore } })
