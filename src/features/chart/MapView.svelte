<script lang="ts">
  /**
   * The chart. MapLibre paints the raster; this component owns only the wiring:
   * fetch the catalogue, pick a chart the server actually serves, and keep the
   * camera on the vessel until the helm drags it.
   */
  import { onMount } from 'svelte';
  import { Map, Marker, NavigationControl, ScaleControl } from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import { catalogue, resolvePair, type Chart } from './catalog';
  import { drawTargets, loadTargets, clearTargets } from './AisLayer';
  import { drawRoutes, parseRoutes, parseWaypoints, clearRoutes } from './RouteLayer';
  import { loadTrack, drawTrack, clearTrack } from './TrackLayer';
  import { drawVessel, clearVessel } from './VesselLayer';
  import { overlaysFrom, addOverlay, removeOverlay, type Overlay } from './Overlays';
  import { measure, label as measureLabel_, lineFeature } from './Measure';
  import { tick } from 'svelte';
  import { WindParticles } from '../weather/ParticleLayer';
  import {
    addPoint,
    emptyDraft,
    isRoutable,
    legs,
    removeLast,
    routeId,
    routeUrl,
    toRouteResource,
    totalNm,
    type Draft
  } from '../routes/draft';
  import { distance } from '../../lib/geo/distance';
  import { signalk } from '../../lib/signalk/client';
  import { loadGrid, loadManifest, frameAt, defaultLayerFor, type Manifest, type Layer } from '../weather/manifest';
  import { clearField, drawField } from '../weather/FieldLayer';
  import { clearIsobars, drawIsobars } from '../weather/IsobarLayer';
  import TimeAxis from '../weather/TimeAxis.svelte';
  import HistoryPanel from '../history/HistoryPanel.svelte';
  import { helm } from '../../next/state.svelte';

  let { server = '' }: { server?: string } = $props();
  let host: HTMLDivElement;
  let map: Map | null = null;
  let status = $state<'loading' | 'ready' | 'empty' | 'failed'>('loading');
  let weatherOn = $state(false);
  let weatherBusy = $state(false);
  let manifest: Manifest | null = null;
  /* Plain variable, not $state: the UI never reads it, and a rune here was the
     one new thing in a refactor that broke map construction. */
  let activeLayer: Layer | null = null;
  let layers = $state<Layer[]>([]);
  let sheetOpen = $state(false);
  let historyOpen = $state(false);
  let charts = $state<Chart[]>([]);
  let selectedChart = $state<string | null>(null);
  let chartPickerOpen = $state(false);
  let overlays = $state<Overlay[]>([]);
  let activeOverlays = $state<string[]>([]);
  let overlayPickerOpen = $state(false);

  /* Measure: tap two points, read the range and bearing between them. A third
     tap starts a fresh measurement rather than growing a chain nobody asked for. */
  let measuring = $state(false);
  let measurePoints = $state<Array<[number, number]>>([]);
  let measureText = $state<string | null>(null);
  let measureMarkers: Marker[] = [];

  /* Route planning: taps build a draft line that is only a resource once saved,
     so an abandoned plan never appears on the chart as if it were committed. */
  let planning = $state(false);
  let draft = $state<Draft>(emptyDraft('Paloma route'));
  let planMessage = $state<string | null>(null);
  let reloadRoutes: (() => Promise<void>) | null = null;

  /* Animated wind streamlines. The field is baked beside the app, so this needs
     no Signal K and no network beyond the app's own files. */
  let windLayer: WindParticles | null = null;
  let windCanvas: HTMLCanvasElement | null = $state(null);
  let windOn = $state(false);

  async function toggleWind() {
    const w = window as unknown as { __windCalls?: number; __windMap?: boolean };
    w.__windCalls = (w.__windCalls ?? 0) + 1;
    w.__windMap = !!map;
    if (!map) return;
    if (windLayer) {
      windLayer.destroy();
      windLayer = null;
      windOn = false;
      return;
    }
    const stage = (v: string) => ((window as unknown as { __windStage?: string }).__windStage = v);
    try {
      stage('start');
      const base = new URL('.', location.href).pathname;
      const manifest = await (await fetch(`${base}next/weather/manifest.json`, { cache: 'no-store' })).json();
      const wind = (manifest.layers as Array<{ kind: string; frames: Array<{ url: string }> }>).find(
        (l) => l.kind === 'wind'
      );
      stage('manifest');
      if (!wind?.frames.length) throw new Error('no wind layer');
      const frame = wind.frames[Math.floor(wind.frames.length / 3)];
      const grid = await (await fetch(`${base}next/${frame.url}`, { cache: 'no-store' })).json();
      stage('grid');
      await tick();
      if (!windCanvas) throw new Error('no wind canvas');
      const layer = new WindParticles(map, windCanvas);
      layer.setField(grid, manifest.bounds);
      layer.start();
      windLayer = layer;
      windOn = true;
      stage('started');
    } catch (error) {
      (window as unknown as { __windErr?: string }).__windErr = String(error);
      windOn = false;
    }
  }

  function draftData() {
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: draft.points }
    };
  }

  function drawDraft() {
    if (!map) return;
    const data = draftData();
    const source = map.getSource('draft-route');
    if (source) {
      (source as { setData: (d: unknown) => void }).setData(data);
      return;
    }
    map.addSource('draft-route', { type: 'geojson', data });
    map.addLayer({
      id: 'draft-route-line',
      type: 'line',
      source: 'draft-route',
      paint: { 'line-color': '#00b8b0', 'line-width': 2.5, 'line-dasharray': [1, 1] }
    });
  }

  function clearPlan() {
    draft = emptyDraft(draft.name);
    if (map?.getLayer('draft-route-line')) map.removeLayer('draft-route-line');
    if (map?.getSource('draft-route')) map.removeSource('draft-route');
    drawDraft();
  }

  function togglePlan() {
    planning = !planning;
    planMessage = null;
    if (planning) measuring = false;
  }

  async function savePlan() {
    if (!isRoutable(draft)) return;
    const id = routeId();
    try {
      const res = await fetch(routeUrl(id), {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toRouteResource(draft))
      });
      if (!res.ok) throw new Error(String(res.status));
      planMessage = `Saved · ${totalNm(draft).toFixed(1)} nm`;
      await reloadRoutes?.();
      clearPlan();
    } catch {
      planMessage = 'Save failed';
    }
  }

  function clearMeasure() {
    for (const marker of measureMarkers) marker.remove();
    measureMarkers = [];
    if (map?.getLayer('measure-dash')) map.removeLayer('measure-dash');
    if (map?.getLayer('measure-line')) map.removeLayer('measure-line');
    if (map?.getSource('measure-line')) map.removeSource('measure-line');
    measurePoints = [];
    measureText = null;
  }

  function drawMeasure(a: [number, number], b: [number, number]) {
    if (!map) return;
    const m = measure(a, b);
    measureText = measureLabel_(m);
    const data = lineFeature(m);
    const source = map.getSource('measure-line');
    if (source) {
      (source as { setData: (d: unknown) => void }).setData(data);
    } else {
      map.addSource('measure-line', { type: 'geojson', data });
      map.addLayer({
        id: 'measure-line',
        type: 'line',
        source: 'measure-line',
        paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.65 }
      });
      map.addLayer({
        id: 'measure-dash',
        type: 'line',
        source: 'measure-line',
        paint: { 'line-color': '#d97e0b', 'line-width': 2.5, 'line-dasharray': [2, 1.5] }
      });
    }

    const chip = (text: string, strong = false) => {
      const el = document.createElement('div');
      el.textContent = text;
      el.style.cssText =
        `font:${strong ? 600 : 500} 11px ui-monospace,SFMono-Regular,monospace;background:#12161f;` +
        'color:#f2f4f8;padding:2px 6px;border-radius:6px;white-space:nowrap;pointer-events:none';
      return el;
    };
    measureMarkers.push(new Marker({ element: chip('A') }).setLngLat(a).addTo(map));
    measureMarkers.push(new Marker({ element: chip(measureText, true) }).setLngLat(b).addTo(map));
  }

  function toggleMeasure() {
    measuring = !measuring;
    if (!measuring) clearMeasure();
  }

  /* Lightning and radar are chart sources the server already serves; they are
     toggled like layers rather than chosen like charts, because a helm wants
     radar over the chart, not instead of it. */
  function toggleOverlay(id: string) {
    const chart = charts.find((c) => c.id === id);
    if (!map || !chart) return;
    if (activeOverlays.includes(id)) {
      removeOverlay(map, id);
      activeOverlays = activeOverlays.filter((o) => o !== id);
    } else if (addOverlay(map, chart)) {
      activeOverlays = [...activeOverlays, id];
    }
  }

  function removeCharts() {
    if (!map) return;
    for (const layer of map.getStyle().layers.filter((l) => l.id.startsWith('chart-'))) {
      if (map.getLayer(layer.id)) map.removeLayer(layer.id);
      const source = (layer as { source?: string }).source;
      if (source && map.getSource(source)) map.removeSource(source);
    }
  }

  function switchChart(id: string) {
    const chart = charts.find((c) => c.id === id);
    if (!map || !chart) return;
    removeCharts();
    addChart(chart);
    selectedChart = id;
    chartPickerOpen = false;
  }

  /** Choose a layer and repaint; the sheet is a view of the same state. */
  async function chooseLayer(layer: Layer) {
    activeLayer = layer;
    sheetOpen = false;
    if (weatherOn) await renderAt(Date.now());
  }

  async function renderAt(time: number) {
    if (!map || !manifest || !activeLayer) return;
    drawField(map, activeLayer, await loadGrid(server, frameAt(activeLayer, time)), manifest.bounds);

    // Pressure is contoured as well as tinted: isobars are what a sailor reads.
    const pressure = manifest.layers.find((l) => l.kind === 'pressure');
    if (pressure) {
      drawIsobars(map, pressure, await loadGrid(server, frameAt(pressure, time)), manifest.bounds);
    }
  }

  /* Weather is baked data served beside the app, not a Signal K resource: it
     must work whether or not the chart catalogue answers. */
  async function toggleWeather() {
    if (!map) return;
    if (weatherOn) { clearField(map); clearIsobars(map); weatherOn = false; return; }
    weatherBusy = true;
    try {
      manifest ??= await loadManifest(server);
      layers = manifest.layers;
      const want = defaultLayerFor(helm.mode);
      activeLayer = manifest.layers.find((l) => l.kind === want) ?? manifest.layers[0];
      await renderAt(Date.now());
      weatherOn = true;
    } catch {
      weatherOn = false;
    } finally {
      weatherBusy = false;
    }
  }

  const EMPTY_STYLE = {
    version: 8 as const,
    sources: {},
    layers: [{ id: 'sea', type: 'background' as const, paint: { 'background-color': '#dfe9ea' } }]
  };

  function addChart(chart: Chart) {
    if (!map || chart.kind !== 'raster' || !chart.url) return;
    const id = `chart-${chart.id}`;
    if (map.getSource(id)) return;
    map.addSource(id, {
      type: 'raster',
      tiles: [chart.url.replace(/{-y}/g, '{y}')],
      tileSize: 256,
      minzoom: chart.minzoom,
      maxzoom: chart.paintMax ?? chart.maxzoom,
      scheme: chart.scheme
    });
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } });

    /* The chart belongs at the bottom of the stack, directly above the sea
       colour. Inserting before a named overlay was not enough: on a boat with no
       routes or waypoints there are no overlays yet, so the raster landed on top
       and hid the vessel marker. Moving it under whatever comes second (after
       'sea') keeps it beneath every layer regardless of creation order. */
    const above = map.getStyle().layers.filter((l) => l.id !== id && l.id !== 'sea');
    if (above.length) map.moveLayer(id, above[0].id);
  }

  async function load() {
    try {
      const res = await fetch(`${server}/signalk/v2/api/resources/charts`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const rows = catalogue(await res.json(), server || location.origin);
      charts = rows.filter((c) => c.available);
      overlays = overlaysFrom(rows);
      const pair = resolvePair(rows, null);
      // The legacy helm paints C-MAP here; a generic first-available choice
      // picked a source that renders empty water at this zoom, which looked
      // exactly like a broken chart.
      // Navionics sonar is the helm's preferred chart; C-MAP is the fallback.
      // The z16 paint ceiling for Navionics is already enforced in catalog.ts,
      // so the deeper preview tile can never be painted as charted water.
      const preferred =
        rows.find((c) => c.available && c.kind === 'raster' && c.id === 'navionics-sonar') ??
        rows.find((c) => c.available && c.kind === 'raster' && /c-?map/i.test(`${c.id} ${c.name}`));
      const chosen = preferred ?? rows.find((c) => c.id === pair[0]);
      selectedChart = chosen?.id ?? null;
      if (!chosen) {
        status = 'empty';
        return;
      }
      addChart(chosen);
      status = 'ready';
    } catch {
      status = 'failed';
    }
  }

  /* The rail can be hidden; MapLibre needs telling the canvas changed size. */
  $effect(() => {
    helm.fullChart;
    map?.resize();
  });

  onMount(() => {
    try {
      map = new Map({
        container: host,
        style: EMPTY_STYLE,
        center: [0, 0],
        zoom: 10,
        attributionControl: { compact: true },
        fadeDuration: 0
      });
    } catch {
      /* A helm must still show its instruments when the chart cannot paint.
         Losing WebGL is a degraded chart, never a blank screen. */
      status = 'failed';
      return;
    }
    map.addControl(new NavigationControl({ showCompass: true }), 'top-right');
    map.addControl(new ScaleControl({ unit: 'nautical' }), 'bottom-right');
    // Exposed for the e2e suite: asserting on rendered layers needs a handle,
    // and querying the canvas tells us nothing about what MapLibre drew.
    (window as unknown as { __palomaMap?: Map }).__palomaMap = map;
    map.on('load', load);
    map.on('click', (event) => {
      if (planning) {
        draft = addPoint(draft, [event.lngLat.lng, event.lngLat.lat]);
        drawDraft();
        return;
      }
      if (!measuring) return;
      const point: [number, number] = [event.lngLat.lng, event.lngLat.lat];
      if (measurePoints.length >= 2) clearMeasure();
      measurePoints = measurePoints.length === 0 ? [point] : [measurePoints[0], point];
      if (measurePoints.length === 2) drawMeasure(measurePoints[0], measurePoints[1]);
    });

    /* AIS is independent of the chart catalogue and of the weather feed: if the
       server has contacts, they are drawn even when no chart can paint. */
    let aisTimer: number | undefined;
    const pollAis = async () => {
      if (!map) return;
      try { drawTargets(map, await loadTargets(server)); } catch { /* keep the last set */ }
    };
    map.on('load', () => { void pollAis(); aisTimer = window.setInterval(pollAis, 15_000); });

    /* Routes and waypoints come from the resources API; a failure here must not
       stop the chart painting. */
    const loadRoutes = async () => {
      if (!map) return;
      try {
        const [routesRes, wptsRes] = await Promise.all([
          fetch('/signalk/v2/api/resources/routes', { credentials: 'same-origin' }),
          fetch('/signalk/v2/api/resources/waypoints', { credentials: 'same-origin' })
        ]);
        const routes = routesRes.ok ? parseRoutes(await routesRes.json()) : [];
        const wpts = wptsRes.ok ? parseWaypoints(await wptsRes.json()) : [];
        drawRoutes(map, routes, wpts);
      } catch {
        /* no routes is a normal state, not an error worth surfacing */
      }
    };
    reloadRoutes = loadRoutes;
    map.on('load', () => { void loadRoutes(); });

    /* Own track for the last twelve hours: a helm wants where it has been, not
       the whole log. */
    const loadOwnTrack = async () => {
      if (!map) return;
      const to = Date.now();
      try { drawTrack(map, await loadTrack(to - 12 * 3_600_000, to, server)); } catch { /* no track is normal */ }
    };
    map.on('load', () => { void loadOwnTrack(); });

    // Follow the vessel until the helm takes the camera; a helm that drifts back
    // under an operator's finger is worse than one that never followed.
    /* The camera settles once. Before this it re-centred on every delta, and a
       boat at anchor with GPS jitter made the chart jump continuously. */
    let centred = false;
    let lastFix: [number, number] | null = null;
    /* Follow continuously rather than in jumps. Sailing at a few knots, a 200 m
       threshold made the camera hop every few seconds and left the boat off
       centre in between; setCenter keeps it under the crosshair without the
       animation a jump would draw attention to. Small GPS noise is below the
       threshold, so a moored boat still sits still. */
    const DRIFT_DEG = 0.0005; // ~55 m

    /* The first fix usually arrives before the style has loaded, and a jump at
       that point is discarded - which left the chart on whatever centre the
       style started with and the boat off screen. Apply it on load too. */
    map.on('load', () => {
      if (!lastFix || !map) return;
      map.jumpTo({ center: lastFix, zoom: map.getZoom() < 6 ? 13 : map.getZoom() });
      centred = true;
    });

    /* Two position sources disagree on this boat: the fix can jump tens of
       kilometres between one delta and the next, and following that drags the
       chart across the isthmus. A jump no vessel could make is treated as a
       source glitch and ignored; the next coherent fix recentres normally. */
    let lastGood: { lat: number; lon: number; at: number } | null = null;
    const plausible = (lat: number, lon: number, now: number) => {
      if (!lastGood) return true;
      const metres = distance({ latitude: lastGood.lat, longitude: lastGood.lon }, { latitude: lat, longitude: lon });
      const seconds = (now - lastGood.at) / 1000;
      return metres < 5_000 || seconds > 60;
    };

    const recentre = () => {
      if (map && lastFix) map.jumpTo({ center: lastFix });
    };

    const place = (lat: number, lon: number) => {
      if (!map) return;
      const now = Date.now();
      if (!plausible(lat, lon, now)) return;
      lastGood = { lat, lon, at: now };
      lastFix = [lon, lat];
      (window as unknown as { __palomaFix?: [number, number] }).__palomaFix = [lon, lat];
      drawVessel(map, lat, lon, signalk.num('navigation.courseOverGroundTrue'));
      if (!centred) {
        map.jumpTo({ center: [lon, lat], zoom: map.getZoom() < 6 ? 13 : map.getZoom() });
        centred = true;
        return;
      }
      const c = map.getCenter();
      if (Math.abs(c.lat - lat) > DRIFT_DEG || Math.abs(c.lng - lon) > DRIFT_DEG) {
        map.setCenter([lon, lat]);
      }
    };

    const stop = signalk.subscribe(() => {
      const lat = signalk.num('navigation.position.latitude');
      const lon = signalk.num('navigation.position.longitude');
      if (lat === null || lon === null) return;
      place(lat, lon);
    });

    return () => {
      stop();
      window.removeEventListener('paloma-centre', recentre);
      if (aisTimer) window.clearInterval(aisTimer);
      if (map) { clearTargets(map); clearRoutes(map); clearTrack(map); clearVessel(map); }
      map?.remove();
      map = null;
    };
  });
</script>

<div class="relative h-full w-full overflow-hidden rounded-xl border border-rule bg-[#dfe9ea]">
  <div bind:this={host} class="h-full w-full"></div>
  <canvas
    bind:this={windCanvas}
    class="pointer-events-none absolute inset-0 z-[2] h-full w-full"
    aria-hidden="true"
  ></canvas>

  <button
    type="button"
    onclick={() => (historyOpen = !historyOpen)}
    aria-pressed={historyOpen}
    class="absolute left-[92px] top-2 z-10 inline-flex h-9 items-center rounded-lg border border-rule bg-panel/95 px-2.5 text-[12px] font-medium text-ink shadow-sm aria-[pressed=true]:bg-ink aria-[pressed=true]:text-panel"
  >
    History
  </button>

  <button
    type="button"
    onclick={toggleMeasure}
    aria-pressed={measuring}
    class="absolute left-[368px] top-2 z-10 inline-flex h-9 items-center rounded-lg border border-rule bg-panel/95 px-2.5 text-[12px] font-medium text-ink shadow-sm aria-[pressed=true]:bg-ink aria-[pressed=true]:text-panel"
  >
    Measure
  </button>

  <button
    type="button"
    onclick={togglePlan}
    aria-label="Plan a route"
    aria-pressed={planning}
    class="absolute left-[444px] top-2 z-10 inline-flex h-9 items-center rounded-lg border border-rule bg-panel/95 px-2.5 text-[12px] font-medium text-ink shadow-sm aria-[pressed=true]:bg-ink aria-[pressed=true]:text-panel"
  >
    Route
  </button>

  {#if planning}
    <div class="absolute left-[368px] top-[52px] z-20 flex items-center gap-1 rounded-xl border border-rule bg-panel/98 p-1.5 shadow-lg">
      <span class="px-1.5 font-mono text-[11px] text-ink-dim">
        {draft.points.length} pts · {totalNm(draft).toFixed(1)} nm
      </span>
      <button
        type="button"
        onclick={() => { draft = removeLast(draft); drawDraft(); }}
        class="h-8 rounded-lg px-2 text-[11px] font-medium text-ink-dim hover:bg-rule/40"
      >Undo</button>
      <button
        type="button"
        onclick={clearPlan}
        class="h-8 rounded-lg px-2 text-[11px] font-medium text-ink-dim hover:bg-rule/40"
      >Clear</button>
      <button
        type="button"
        onclick={savePlan}
        disabled={!isRoutable(draft)}
        class="h-8 rounded-lg bg-ink px-2.5 text-[11px] font-semibold text-panel disabled:opacity-40"
      >Save</button>
    </div>
  {/if}

  {#if planMessage}
    <div class="pointer-events-none absolute left-[368px] top-[96px] z-20 rounded-lg bg-ink px-2 py-1 font-mono text-[11px] text-panel shadow">
      {planMessage}
    </div>
  {/if}

  <button
    type="button"
    onclick={toggleWind}
    aria-label="Wind streamlines"
    title="Animated wind streamlines"
    aria-pressed={windOn}
    class="absolute left-[506px] top-2 z-10 inline-flex h-9 items-center rounded-lg border border-rule bg-panel/95 px-2.5 text-[12px] font-medium text-ink shadow-sm aria-[pressed=true]:bg-ink aria-[pressed=true]:text-panel"
  >
    Streams
  </button>

  {#if overlays.length}
    <button
      type="button"
      onclick={() => (overlayPickerOpen = !overlayPickerOpen)}
      aria-expanded={overlayPickerOpen}
      class="absolute left-[292px] top-2 z-10 inline-flex h-9 items-center rounded-lg border border-rule bg-panel/95 px-2.5 text-[12px] font-medium text-ink shadow-sm aria-[expanded=true]:bg-ink aria-[expanded=true]:text-panel"
    >
      Overlays{activeOverlays.length ? ` · ${activeOverlays.length}` : ''}
    </button>

    {#if overlayPickerOpen}
      <div
        role="group"
        aria-label="Weather overlays"
        class="absolute left-[292px] top-[52px] z-20 flex w-56 flex-col gap-1 rounded-xl border border-rule bg-panel/98 p-2 shadow-lg"
      >
        {#each overlays as overlay (overlay.id)}
          <button
            type="button"
            onclick={() => toggleOverlay(overlay.id)}
            aria-pressed={activeOverlays.includes(overlay.id)}
            class="flex min-h-11 items-center justify-between rounded-lg px-2 text-left text-[13px] text-ink-dim hover:bg-rule/40 aria-[pressed=true]:bg-ink aria-[pressed=true]:font-medium aria-[pressed=true]:text-panel"
          >
            <span class="truncate">{overlay.name}</span>
            <span class="shrink-0 text-[10px] uppercase">{overlay.kind}</span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  {#if charts.length > 1}
    <button
      type="button"
      onclick={() => (chartPickerOpen = !chartPickerOpen)}
      aria-expanded={chartPickerOpen}
      class="absolute left-[166px] top-2 z-10 inline-flex h-9 max-w-[120px] items-center truncate rounded-lg border border-rule bg-panel/95 px-3 text-[12px] font-medium text-ink shadow-sm aria-[expanded=true]:bg-ink aria-[expanded=true]:text-panel"
    >
      {charts.find((c) => c.id === selectedChart)?.name ?? 'Chart'}
    </button>

    {#if chartPickerOpen}
      <div
        role="group"
        aria-label="Chart source"
        class="absolute left-[166px] top-[52px] z-20 flex w-56 flex-col gap-1 rounded-xl border border-rule bg-panel/98 p-2 shadow-lg"
      >
        {#each charts as chart (chart.id)}
          <button
            type="button"
            onclick={() => switchChart(chart.id)}
            aria-pressed={selectedChart === chart.id}
            class="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 text-left text-[13px] text-ink-dim hover:bg-rule/40 aria-[pressed=true]:bg-ink aria-[pressed=true]:font-medium aria-[pressed=true]:text-panel"
          >
            <span class="truncate">{chart.name}</span>
            <span class="shrink-0 font-mono text-[10px]">{chart.serverCached ? 'PI' : 'NET'}</span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  {#if historyOpen}
    <div class="absolute bottom-2 left-2 z-20 w-[340px] max-w-[calc(100%-1rem)]">
      <HistoryPanel server={server} />
    </div>
  {/if}

  <button
    type="button"
    onclick={toggleWeather}
    aria-pressed={weatherOn}
    disabled={weatherBusy}
    class="absolute left-2 top-2 z-10 inline-flex h-9 items-center gap-2 rounded-lg border border-rule bg-panel/95 px-3 text-[12px] font-medium text-ink shadow-sm disabled:opacity-50 aria-[pressed=true]:bg-ink aria-[pressed=true]:text-panel"
  >
    {weatherBusy ? 'Loading…' : 'Weather'}
  </button>

  {#if weatherOn}
    <button
      type="button"
      onclick={() => (sheetOpen = !sheetOpen)}
      aria-expanded={sheetOpen}
      class="absolute left-2 top-[52px] z-10 inline-flex h-9 items-center rounded-lg border border-rule bg-panel/95 px-3 text-[12px] font-medium text-ink shadow-sm aria-[expanded=true]:bg-ink aria-[expanded=true]:text-panel"
    >
      {activeLayer?.name ?? 'Layers'}
    </button>

    {#if sheetOpen}
      <div
        role="group"
        aria-label="Weather layer"
        class="absolute left-2 top-[96px] z-20 flex w-44 flex-col gap-1 rounded-xl border border-rule bg-panel/98 p-2 shadow-lg"
      >
        {#each layers as layer (layer.id)}
          <button
            type="button"
            onclick={() => chooseLayer(layer)}
            aria-pressed={activeLayer?.id === layer.id}
            class="flex min-h-11 items-center justify-between rounded-lg px-2 text-left text-[13px] text-ink-dim hover:bg-rule/40 aria-[pressed=true]:bg-ink aria-[pressed=true]:font-medium aria-[pressed=true]:text-panel"
          >
            <span>{layer.name}</span>
            <span class="font-mono text-[11px]">{layer.unit}</span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  {#if weatherOn}
    <div class="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex justify-center">
      <TimeAxis onchange={(t) => renderAt(t)} />
    </div>
  {/if}
  {#if status !== 'ready'}
    <!-- Status overlay must not eat clicks: the chart controls sit above it
         and Playwright found it intercepting pointer events. -->
    <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
      <span class="rounded-lg bg-panel/90 px-3 py-1.5 text-[12px] font-medium text-ink-dim">
        {status === 'loading' ? 'Loading charts…' : status === 'empty' ? 'No chart the server can paint' : 'Chart catalogue unavailable'}
      </span>
    </div>
  {/if}
</div>
