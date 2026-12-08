import './style-chart'
import { attachWeatherMap, detachWeatherMap, setWeatherChart, weatherAboveBasemap } from './weather'
import { addProtocol, setMaxParallelImageRequests, Map as RasterMap, type RasterSourceSpecification, type Tile } from 'maplibre-gl'
import { chartRequest } from './chart-protocol'

type Coverage = 'complete' | 'loading' | 'partial' | 'failed' | 'webgl'
type ChartSource = {
  key: string
  min: number
  max: number
  /* Deepest zoom that still carries real chart imagery. Providers that
   * watermark a preview tile above some level set this lower than `max`; the
   * raster source overzooms the last real level instead of fetching the
   * placeholder, which would read as charted water at the helm. */
  paintMax?: number
  bounds: [number, number, number, number] | null
  url(z: number, x: number, y: number): string
}
type Camera = { lon: number; lat: number; zoom: number }
type SourceState = {
  id: string
  source: ChartSource
  states: Map<string, 'loaded' | number>
  changed(): void
}

let sequence = 0
const sources = new Map<string, SourceState>()

function record(state: SourceState, key: string, value: 'loaded' | 'failed') {
  state.states.delete(key)
  state.states.set(key, value === 'failed' ? Date.now() : value)
  // Only retain status, never images. This exceeds the map's own tile cache.
  if (state.states.size > 2048) state.states.delete(state.states.keys().next().value!)
  state.changed()
}

addProtocol('paloma-raster', async (request, controller) => {
  const target = chartRequest(request.url)
  const state = target ? sources.get(target.id) : undefined
  if (!target || !state) throw new DOMException('Chart source changed', 'AbortError')
  const key = [target.z, target.x, target.y].join('/')
  if (state.states.get(key) === 'loaded') state.states.delete(key)
  try {
    // The SW and the Pi see the original URL, including the WMS bbox precision,
    // TMS row convention and cache generation. No synthetic URL reaches either cache.
    const response = await fetch(state.source.url(target.z, target.x, target.y), { signal: controller.signal })
    if (!response.ok) throw Object.assign(new Error('Chart tile unavailable'), { status: response.status })
    const data = await response.arrayBuffer()
    if (!data.byteLength) throw new Error('Chart tile is empty')
    return { data }
  } catch (error) {
    if (!controller.signal.aborted && sources.has(target.id)) record(state, key, 'failed')
    throw error
  }
})

function tileKey({ z, x, y }: { z: number; x: number; y: number }) {
  return [z, x, y].join('/')
}

function paintedMax(source: ChartSource) {
  return source.paintMax === undefined ? source.max : Math.min(source.max, source.paintMax)
}

class RasterPane {
  private map?: RasterMap
  private state?: SourceState
  private loaded = false
  private unavailable = false
  private width = 0
  private height = 0
  private camera?: Camera

  activeMap() { return this.loaded ? this.map : undefined }

  constructor(private host: HTMLElement, private changed: () => void) {}

  suspend() {
    if (this.state) sources.delete(this.state.id)
    this.state = undefined
    this.loaded = false
    this.camera = undefined
    const map = this.map
    this.map = undefined
    if (map && this.host.id === 'primaryRaster') detachWeatherMap(map)
    map?.remove()
    this.host.hidden = true
    delete this.host.dataset.renderer
    delete this.host.dataset.coverage
  }

  private loseRenderer() {
    this.unavailable = true
    this.suspend()
    this.changed()
  }

  private attachSource() {
    const map = this.map, state = this.state
    if (!map || !this.loaded || !state) return
    const { source, id } = state
    const spec: RasterSourceSpecification = {
      type: 'raster', tiles: ['paloma-raster://' + id + '/{z}/{x}/{y}'],
      tileSize: 256, minzoom: source.min, maxzoom: paintedMax(source)
    }
    if (source.bounds) spec.bounds = source.bounds
    map.addSource(id, spec)
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } })
  }

  private open(camera: Camera) {
    const map = new RasterMap({
      container: this.host, center: [camera.lon, camera.lat], zoom: camera.zoom,
      style: { version: 8, sources: {}, layers: [] }, interactive: false,
      attributionControl: false, renderWorldCopies: false, trackResize: false,
      minZoom: -2, maxZoom: 24, maxPitch: 0,
      canvasContextAttributes: { alpha: true },
      // The shared dashboard camera may show a partial world edge.
      transformConstrain: (center, zoom) => ({ center, zoom })
    })
    this.map = map
    map.getCanvas().removeAttribute('tabindex')
    map.getCanvas().addEventListener('webglcontextlost', () => {
      if (this.map === map) this.loseRenderer()
    }, { once: true })
    map.once('load', () => {
      if (this.map !== map) return
      this.loaded = true
      this.attachSource()
      if (this.host.id === 'primaryRaster') {
        attachWeatherMap(map)
        // The weather field is water-clipped and multiplied against these tiles.
        if (this.state) setWeatherChart(this.state.source)
      }
      this.changed()
    })
    map.on('sourcedata', event => {
      const state = this.state
      const tile: Tile | undefined = event.tile
      if (state && event.sourceId === state.id && tile?.state === 'loaded') {
        record(state, tileKey(tile.tileID.canonical), 'loaded')
      }
    })
    map.on('error', event => {
      if (this.map !== map) return
      const failure = event as typeof event & { sourceId?: string; tile?: Tile }
      const state = this.state
      if (failure.tile && state && failure.sourceId === state.id) {
        record(state, tileKey(failure.tile.tileID.canonical), 'failed')
      }
    })
    map.on('idle', this.changed)
  }

  update(source: ChartSource, camera: Camera): Coverage {
    if (this.unavailable) return 'webgl'
    this.host.hidden = false
    if (!this.map) {
      try { this.open(camera) }
      catch { this.loseRenderer(); return 'webgl' }
    }
    try {
      const map = this.map!
      if (source.key !== this.state?.source.key) {
        if (this.state) {
          const id = this.state.id
          sources.delete(id)
          if (map.getLayer(id)) map.removeLayer(id)
          if (map.getSource(id)) map.removeSource(id)
        }
        const id = 'chart-' + ++sequence
        this.state = { id, source, states: new Map(), changed: this.changed }
        sources.set(id, this.state)
        this.attachSource()
        if (this.host.id === 'primaryRaster') {
          weatherAboveBasemap(map, id)
          setWeatherChart(source)
        }
      }
      if (this.width !== this.host.clientWidth || this.height !== this.host.clientHeight || !this.camera) {
        this.width = this.host.clientWidth
        this.height = this.host.clientHeight
        map.resize()
      }
      if (!this.host.closest('[data-chart-3d]') && (!this.camera || camera.lon !== this.camera.lon || camera.lat !== this.camera.lat || camera.zoom !== this.camera.zoom)) {
        this.camera = camera
        map.jumpTo({ center: [camera.lon, camera.lat], zoom: camera.zoom })
      }
      this.host.dataset.renderer = 'maplibre'
      if (!this.loaded) return 'loading'
      const visible = map.coveringTiles({ tileSize: 256, minzoom: source.min, maxzoom: paintedMax(source), roundZoom: true })
      if (!visible.length) return 'partial'
      let missing = 0, failed = 0
      const retry = []
      for (const id of visible) {
        const key = tileKey(id.canonical)
        const status = this.state.states.get(key)
        if (typeof status === 'number') {
          failed++
          if (Date.now() - status >= 30_000) {
            retry.push(id.canonical)
            this.state.states.set(key, Date.now())
          }
        } else if (status !== 'loaded') missing++
      }
      if (retry.length) map.refreshTiles(this.state.id, retry)
      // Every visible tile failed: nothing is painted, so report it rather than
      // leave a blank frame that reads as water with no chart on it.
      if (failed === visible.length) return 'failed'
      if (failed) return 'partial'
      return missing ? 'loading' : 'complete'
    } catch {
      return 'failed'
    }
  }
}

let concurrency = 0
Object.assign(window, {
  PalomaRaster: {
    create: (element: HTMLElement, changed: () => void) => new RasterPane(element, changed),
    setConcurrency(limit: number) {
      if (limit !== concurrency) {
        concurrency = limit
        setMaxParallelImageRequests(limit)
      }
    }
  }
})
