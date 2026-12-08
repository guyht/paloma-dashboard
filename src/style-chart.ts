import { Map as ChartMap, Marker, MercatorCoordinate, NavigationControl, type StyleSpecification, type RasterDEMSourceSpecification, type TerrainSpecification } from 'maplibre-gl'

type Camera = { lon: number; lat: number; zoom: number }
type Point = { lon: number; lat: number }
type Bounds = [number, number, number, number]
type ReliefConfig = { tiles: string; encoding: 'terrarium' | 'mapbox'; minzoom: number; maxzoom: number; bounds: Bounds; attribution: string }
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

const styleTerrain = new WeakMap<ChartMap, TerrainSpecification>()

function reliefSource(): RasterDEMSourceSpecification | undefined {
  const relief = (window as Window & { BoatProfile?: { relief?: ReliefConfig } }).BoatProfile?.relief
  if (!relief || !['terrarium', 'mapbox'].includes(relief.encoding)) return
  const { bounds, minzoom, maxzoom, attribution } = relief
  if (!bounds || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] < -180 || bounds[2] > 180 || bounds[1] < -85.051129 || bounds[3] > 85.051129 ||
      bounds[0] >= bounds[2] || bounds[1] >= bounds[3] ||
      !Number.isInteger(minzoom) || !Number.isInteger(maxzoom) || minzoom < 0 || minzoom > maxzoom || maxzoom > 22) return
  try {
    const url = new URL(relief.tiles, location.href)
    const template = url.pathname.replace(/%7B/gi, '{').replace(/%7D/gi, '}')
    const suffix = '/{z}/{x}/{y}.png'
    if (url.origin !== location.origin || url.username || url.password || url.search || url.hash ||
        !template.endsWith(suffix) || /[{}]/.test(template.slice(0, -suffix.length))) return
    // Attribution becomes HTML in MapLibre; profile credits here are plain text.
    const credit = document.createElement('span')
    credit.textContent = attribution
    return { type: 'raster-dem', tiles: [url.origin + template], encoding: relief.encoding,
      minzoom, maxzoom, bounds, tileSize: 256, attribution: credit.innerHTML }
  } catch { return }
}

function openMap(host: HTMLElement, url: string, camera: Camera, interactive: boolean) {
  let nativeTerrain: TerrainSpecification | undefined
  const map = new ChartMap({
    container: host, style: url, transformStyle: (_, style) => {
      nativeTerrain = style.terrain
      return prepareStyle(style, url, !interactive)
    },
    center: [camera.lon, camera.lat], zoom: camera.zoom, bearing: 0, pitch: interactive ? 45 : 0,
    minZoom: -2, maxZoom: 24, maxPitch: interactive ? 75 : 0, renderWorldCopies: false,
    interactive, attributionControl: { compact: true }, trackResize: interactive,
    ...(interactive ? {} : { transformConstrain: (center, zoom) => ({ center, zoom }) })
  })
  map.once('load', () => { if (nativeTerrain) styleTerrain.set(map, nativeTerrain) })
  return map
}

class StylePane {
  private map?: ChartMap
  private url = ''
  private status = 'loading'
  private size = ''

  activeMap() { return this.map && this.status === 'complete' ? this.map : undefined }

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
        map.on('error', () => { if (this.map === map) { this.status = 'failed'; this.changed() } })
        map.on('webglcontextlost', () => { this.status = 'webgl'; this.changed() })
        map.on('webglcontextrestored', () => { this.status = 'loading'; this.changed() })
      } catch { this.status = 'webgl' }
    }
    const map = this.map
    if (map) {
      const size = this.host.clientWidth + '/' + this.host.clientHeight
      if (size !== this.size) { map.resize(); this.size = size }
      const center = map.getCenter()
      if (Math.abs(center.lng - camera.lon) > 1e-8 || Math.abs(center.lat - camera.lat) > 1e-8 || Math.abs(map.getZoom() - camera.zoom) > 1e-8) {
        if (this.status !== 'webgl') this.status = 'loading'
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

function mountRelief(map: ChartMap, distance: (a: Point, b: Point) => string, changed: () => void) {
  const host = map.getContainer()
  const panel = document.querySelector<HTMLElement>('#sceneControls')!
  const status = panel.querySelector<HTMLOutputElement>('output')!
  const measure = panel.querySelector<HTMLButtonElement>('#sceneMeasure')!
  const tools = panel.querySelector<HTMLElement>('#sceneRulerTools')!
  const centerButtons = ['A', 'B'].map(id => panel.querySelector<HTMLButtonElement>('#sceneEndpoint' + id)!)
  const clearButton = panel.querySelector<HTMLButtonElement>('#sceneMeasureClear')!
  const relief = reliefSource()
  let terrainSource: string | undefined
  if (relief) {
    terrainSource = 'paloma-signed-relief'
    while (map.getSource(terrainSource)) terrainSource += '-local'
  }
  const priorMaxPitch = map.getMaxPitch(), priorPitch = map.getPitch(), priorBearing = map.getBearing()
  const canvas = map.getCanvas(), canvasContainer = map.getCanvasContainer()
  const previousTabIndex = canvas.getAttribute('tabindex')
  const handlers = [map.dragPan, map.dragRotate, map.scrollZoom, map.touchZoomRotate, map.touchPitch, map.doubleClickZoom, map.keyboard]
  const hadHandlers = handlers.map(handler => handler.isEnabled())
  const position = () => {
    const center = map.getCenter()
    return { lon: center.lng, lat: center.lat, zoom: map.getZoom() }
  }
  const start = position()
  const controls = new NavigationControl({ showZoom: false, visualizePitch: true })
  const credit = panel.querySelector<HTMLElement>('#sceneReliefCredit')!
  credit.textContent = relief ? (new DOMParser().parseFromString(relief.attribution || '', 'text/html').body.textContent || '') : ''
  const overview = panel.querySelector<HTMLButtonElement>('#sceneOverview')!
  overview.hidden = !relief
  overview.onclick = () => {
    const b = relief?.bounds
    if (!b || !relief) return
    const extent: [[number, number], [number, number]] = [[b[0], b[1]], [b[2], b[3]]]
    const framed = map.cameraForBounds(extent, { padding: Math.min(45, host.clientWidth / 12), bearing: 0 })
    if (framed) map.easeTo({ ...framed, zoom: Math.max(relief.minzoom! + .4, framed.zoom ?? 0), pitch: 55, duration: 550 })
  }
  let measuring = false
  const endpoints: [Marker?, Marker?] = []
  const loadedRelief = new Set<string>()
  let reliefFailed = false
  const summary = () => {
    if (!relief) return map.getTerrain() ? 'Terrain from chart elevation data' : 'Pitched chart · no elevation data'
    const c = map.getCenter()
    const b = relief.bounds!
    if (c.lng < b[0] || c.lng > b[2] || c.lat < b[1] || c.lat > b[3]) return 'Outside land and seabed data coverage'
    // At a pitched regional view the camera target can be exactly on an
    // unloaded tile edge, while the visible surface is filled by its neighbors.
    const w = host.clientWidth, h = host.clientHeight
    const positions = [c, ...[.32,.5,.68].flatMap(y => [.35,.5,.65].map(x => map.unproject([w*x,h*y])))]
    const hasRelief = positions.some(location => {
      if (location.lng < b[0] || location.lng > b[2] || location.lat < b[1] || location.lat > b[3]) return false
      const point = MercatorCoordinate.fromLngLat(location)
      for (let z = relief.minzoom!; z <= relief.maxzoom!; z++) {
        const n = 2 ** z
        if (loadedRelief.has(z + '/' + Math.min(n - 1, Math.floor(point.x * n)) + '/' + Math.min(n - 1, Math.floor(point.y * n)))) {
          return Number.isFinite(map.queryTerrainElevation(location))
        }
      }
      return false
    })
    if (!hasRelief) return 'Land and seabed data unavailable'
    if (reliefFailed) return 'Land and seabed relief · some tiles unavailable'
    return 'Land and seabed relief · vessel overlays shown in 2D'
  }
  const showSummary = () => { if (!measuring) status.textContent = summary() }
  function reportMeasure() {
    clearButton.disabled = !endpoints.some(Boolean)
    if (!measuring) return
    const [a, b] = endpoints.map(marker => marker?.getLngLat())
    status.textContent = a && b ? distance({ lon: a.lng, lat: a.lat }, { lon: b.lng, lat: b.lat }) :
      a || b ? 'Select the other endpoint' : 'Select two points on the chart'
  }
  function clearMeasure() {
    for (const marker of endpoints.splice(0)) marker?.remove()
    reportMeasure()
  }
  function place(slot: 0 | 1, point: [number, number]) {
    let marker = endpoints[slot]
    if (!marker) {
      const el = document.createElement('span')
      el.className = 'scene-endpoint'
      el.textContent = slot === 0 ? 'A' : 'B'
      el.title = 'Drag endpoint ' + el.textContent
      marker = new Marker({ element: el, draggable: true }).setLngLat(point).addTo(map)
      marker.on('dragend', reportMeasure)
      endpoints[slot] = marker
    }
    marker.setLngLat(point)
    reportMeasure()
  }
  function toggle() {
    measuring = !measuring
    tools.hidden = !measuring
    measure.setAttribute('aria-pressed', String(measuring))
    for (const marker of endpoints) marker?.setDraggable(measuring)
    if (measuring) reportMeasure()
    else showSummary()
  }
  const listeners = new AbortController()
  measure.setAttribute('aria-pressed', 'false')
  measure.addEventListener('click', toggle, { signal: listeners.signal })
  centerButtons.forEach((button, index) => button.addEventListener('click', () => {
    const center = map.getCenter()
    place(index === 0 ? 0 : 1, [center.lng, center.lat])
  }, { signal: listeners.signal }))
  clearButton.addEventListener('click', () => {
    clearMeasure()
    centerButtons[0].focus()
  }, { signal: listeners.signal })
  const onSource = map.on('sourcedata', event => {
    if (!relief || event.sourceId !== map.getTerrain()?.source || !event.coord || !event.tile?.dem) return
    const { z, x, y } = event.coord.canonical
    loadedRelief.add(z + '/' + x + '/' + y)
    if (loadedRelief.size > 1024) loadedRelief.delete(loadedRelief.values().next().value!)
  })
  const onIdle = map.on('idle', showSummary)
  const onMove = map.on('moveend', () => { showSummary(); changed() })
  const onError = map.on('error', event => {
    if (relief && 'sourceId' in event && event.sourceId === map.getTerrain()?.source) reliefFailed = true
    if (relief && reliefFailed) showSummary()
  })
  const onClick = map.on('click', event => {
    if (!measuring || (endpoints[0] && endpoints[1])) return
    place(endpoints[0] ? 1 : 0, [event.lngLat.lng, event.lngLat.lat])
  })
  if (relief && terrainSource) {
    map.addSource(terrainSource, relief)
    map.setTerrain({ source: terrainSource, exaggeration: 1 })
  } else if (styleTerrain.has(map)) map.setTerrain(styleTerrain.get(map)!)
  canvas.setAttribute('tabindex', '0')
  canvasContainer.classList.add('maplibregl-interactive')
  handlers.forEach(handler => handler.enable())
  map.setMaxPitch(75)
  map.jumpTo({ pitch: 55 })
  map.addControl(controls, 'top-right')
  status.textContent = relief ? 'Loading land and seabed data…' : summary()
  return {
    map,
    clear() {
      map.stop()
      const end = position()
      listeners.abort()
      ;[onSource, onIdle, onMove, onError, onClick].forEach(sub => sub.unsubscribe())
      measuring = false
      tools.hidden = true
      clearMeasure()
      overview.onclick = null
      map.removeControl(controls)
      handlers.forEach((handler, idx) => { if (!hadHandlers[idx]) handler.disable() })
      canvasContainer.classList.remove('maplibregl-interactive')
      if (previousTabIndex === null) canvas.removeAttribute('tabindex')
      else canvas.setAttribute('tabindex', previousTabIndex)
      map.setTerrain(null)
      if (terrainSource && map.getSource(terrainSource)) map.removeSource(terrainSource)
      map.jumpTo({ pitch: priorPitch, bearing: priorBearing })
      map.setMaxPitch(priorMaxPitch)
      return { start, end }
    }
  }
}

Object.assign(window, { PalomaStyle: { create: (host: HTMLElement, changed: () => void) => new StylePane(host, changed), explore, mountRelief } })
