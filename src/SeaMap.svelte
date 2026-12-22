<script lang="ts">
  import WeatherPicker from './WeatherPicker.svelte';
  import RouteProbe from './RouteProbe.svelte';
  import type { WatchedContact } from './watched-traffic';
  import ContactCard from './ContactCard.svelte';
  import RoutePins from './RoutePins.svelte';
  import ChartReadout from './ChartReadout.svelte';
  import { readLocalDetail } from './chart-depth';
  import { chartDetails, type ChartPick } from './chart-details';
  import MeasureBar from './MeasureBar.svelte';
  import ChartGrid from './ChartGrid.svelte';
  import ChartHandles from './ChartHandles.svelte';
  import ChartActions, { type ChartAction } from './ChartActions.svelte';
  import { chartforgeSources, showVector, dimVector } from './chartforge';
  import { installChartSlots, loadOpenWaters, mountWaters, openWaters } from './open-waters';
  import { installChartLayers } from './chart-layers';
  import { nearLongitude, formatPosition, formatLeg, projectCourse, upwindLaylines } from './navigation';
  import { drawWeatherArrows } from './weather-arrows';
  import LayerMenu from './LayerMenu.svelte';
  import FlashLayer from './FlashLayer.svelte';
  import { drawWeatherFlow } from './weather-flow';
  import { WeatherCoast, type CoastGeometry } from './weather-coast';
  import { onMount, tick, untrack, type Snippet } from 'svelte';
  import {
    Map,
    Marker,

    setWorkerUrl,
    LngLatBounds,
    NavigationControl,
    ScaleControl,
  } from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { formatReading } from './telemetry';
  import { replayLines, savedTrackFeatures, speedBands, trackTime } from './track-display';
  import type { TideStation } from './tides';
  import type { RecordPoint } from './records';
  import { fields, fieldNames, scaleLabels, fieldGradient, weatherTime, type Field, type Overlay } from './weather';
  import type { Point } from './traffic';
  import type { SatelliteImage } from './satellite';
  import type { ChartNote } from './chart-notes.svelte';
  import type { Course } from './course';
  import { leg } from './routes.svelte';
  import type { RouteEditor, RouteSnapMark } from './routes.svelte';
  import circle from '@turf/circle';
  import { courseVectors, formatTrafficDistance, targetState, trafficAssessmentLabels, type Target, type TrafficContact } from './traffic';
  import { fitTrafficVectors } from './traffic-vector-view';
  import { placeTrafficChartLabels } from './traffic-chart-labels';
  import { chooseTrafficChartTargets } from './traffic-chart-budget';
  import { groupOverlappingTraffic, placeTrafficCluster } from './traffic-chart-clusters';
  import { trafficRangeRadii, trafficRangeRings } from './traffic-range-rings';
  import type { Watch } from './anchor';
  import { swingFeatures, type SwingHistory } from './anchor-swing';
  import type { GeoJSONSource, PaddingOptions } from 'maplibre-gl';
  import { onlineImagery, chartPair, discoverCharts, readHint, saveHint, type ObservationTiles, type RasterChart } from './charts';
  import { Anchor, Crosshair, Columns2, Layers, Eye, EyeOff, Ruler, ScanSearch, Navigation2, MoveUpRight, Radar, Route, CircleDot, Sailboat, CloudLightning, CloudRain } from '@lucide/svelte';
  import { Popover } from 'bits-ui';
  import ChartSources from './ChartSources.svelte';
  import coastline from 'world-atlas/land-10m.json?url';
  import { feature } from 'topojson-client';
  import type { ChartSession } from './chart-session.svelte';
  let {
    session, secondary, comparison, onsplit,
    mark,
    markRadius,
    tideSite,
    satellite,
    satelliteOpacity,
    strikes,
    annotations,
    noteFocus,
    onnoteselect,
    sailChart,
    windFrom,
    oncontextaction,
    onmarkpick,
    position,
    lastFix,
    fresh,
    watch,
    outsideBy,
    swingHistory,

    onroutepick,
    routeLayer,
    planning,
    reviewPoints,
    snapMarks,
    browseTracks,
    onrecordpick,
    replay,
    cursor,
    overlay,
    weather,
    fieldMenu, forecastNote, panelControl,
    forecastSummaryVisible = false,
    onfield,
    showObservations,
    oncoast,
    weatherPoint,
    onpick,
    editor,
    course,
    targets,
    trafficById,
    trafficUsesRange,
    selectedContactId: trafficSelection,
    watched,
    ontogglewatch,
    vectorMinutes,
    showRoute,
    showWaypoints,
    now,
    onselect,
    speed,
    courseRadians,
    heading,
  }: {
    session: ChartSession;
    secondary: boolean;
    comparison: boolean;
    onsplit: (enabled:boolean)=>void;
    targets: Target[];
    trafficById: ReadonlyMap<string, TrafficContact>;
    trafficUsesRange: boolean;
    selectedContactId?: string;
    watched: WatchedContact[];
    ontogglewatch: (contact: WatchedContact) => void;
    vectorMinutes: number;
    showRoute: boolean;
    showWaypoints: boolean;
    now: number;
    onselect: (id: string) => void;
    watch: Watch | null;
    outsideBy?: number;
    swingHistory?: SwingHistory;

    routeLayer: boolean;
    onroutepick:(id:string)=>void;
    planning: boolean;
    reviewPoints?: Point[];
    snapMarks: RouteSnapMark[];
    browseTracks: boolean;
    onrecordpick: (index: number) => void;
    replay: RecordPoint[];
    cursor: number;
    overlay: Overlay | null;
    weather: boolean;
    forecastNote?: string;
    panelControl?: Snippet;
    fieldMenu?: { field: Field; options: Field[]; status: string; observe:(name:string)=>void };
    forecastSummaryVisible?: boolean;
    onfield: (field: Field) => void;
    showObservations: boolean;
    oncoast: (coast: WeatherCoast) => void;
    weatherPoint?: Point;
    onpick: (p?: Point) => void;
    editor: RouteEditor;
    course: Course | null;
    satellite?: SatelliteImage;
    satelliteOpacity: number;
    strikes: Point[];
    annotations: ChartNote[];
    noteFocus?: Point;
    onnoteselect: (id: string) => void;
    mark?: Point;
    markRadius?: number;
    tideSite?: TideStation;
    sailChart: boolean;
    windFrom?: number;
    oncontextaction?: (action: ChartAction, point: Point) => void;
    onmarkpick?: (p: Point) => void;
    position?: [number, number];
    lastFix?: { position: Point; time: number };
    fresh: boolean;
    speed?: number;
    courseRadians?: number;
    heading?: number;
  } = $props();
  let actions = $state<ReturnType<typeof ChartActions>>();
  let host: HTMLDivElement, symbol: HTMLDivElement;
  let map = $state.raw<Map>();
  let marker: Marker;
  let anchorSymbol: HTMLDivElement;
  let anchorPin: Marker;
  let contactLabel: Marker;

  let error = $state('');
  let showLaylines = $state(false),
    tackAngle = $state<number | undefined>(45);
  const laylineStatus = $derived(
    !course?.next
      ? 'Choose a destination'
      : !fresh || !position
        ? 'Awaiting a current vessel fix'
        : windFrom === undefined
          ? 'Awaiting true wind direction'
          : !tackAngle || tackAngle < 1 || tackAngle > 89
            ? 'Set an angle between 1° and 89°'
            : 'Port dashed · Starboard dotted',
  );
  $effect(() => {
    if (!map || !coastReady) return;
    const mark = course?.next;
    const features: GeoJSON.Feature[] = [];
    if (
      sailChart &&
      showLaylines &&
      mark &&
      fresh &&
      position &&
      windFrom !== undefined &&
      tackAngle !== undefined
    ) {
      const metres = leg(position, mark).nm * 1852;
      for (const line of upwindLaylines(mark, windFrom, tackAngle, metres)) {
        features.push({
          type: 'Feature',
          properties: { tack: line.tack },
          geometry: { type: 'LineString', coordinates: [mark, line.end] },
        });
      }
    }
    map
      .getSource<GeoJSONSource>('laylines')
      ?.setData({ type: 'FeatureCollection', features });
  });
  let prediction = $state(true);

  $effect(()=>{
    if(session.fromBoat && fresh && position && !secondary){
      const fix=position;
      untrack(()=>{session.measurement=[fix,...session.measurement.slice(1)]});
    }
  });
  const measuringPoints=$derived(session.preview??session.measurement);
  let coastMissing = $state(false);
  let coastReady = $state(false);
  let arrivalBoundaryVisible = $state(false);
  let visibleStrikes = $state(0);
  let savedLegVisible = $state(false);
  let visibleRoutePoints = $state(0),
    visibleLaylines = $state(0),
    visibleVectors = $state(0),
    visibleHeadingVectors = $state(0),
    visibleVectorEndpoints = $state(0),
    visibleOffScaleEndpoints = $state(0);
  let trafficViewVersion = $state(0);
  const aisChartStorageKey = 'paloma-chart-ais';
  let chartTrafficEnabled = $state(true);
  let rangeRingsEnabled = $state(false);
  const rangeRadii = $derived(trafficRangeRadii(trafficUsesRange));
  const ringCenter = $derived(rangeRingsEnabled && !weather && fresh ? position : undefined);
  $effect(() => {
    if (!map || !coastReady) return;
    map.getSource<GeoJSONSource>('traffic-range-rings')?.setData(trafficRangeRings(ringCenter, rangeRadii));
  });
  const flagRoutes = $derived(routeLayer && session.showSaved && !session.measuring
    ? session.savedRoutes : []);
  let previewId = $state<string>();
  let previewRestore: (() => void) | undefined;
  let pick = $state.raw<ChartPick>();
  const previewRoute = $derived(flagRoutes.find(route => route.id === previewId));
  const saved = $derived(previewRoute ? [previewRoute] : []);
  function dismissPick(restore = true) {
    pick = undefined;
    previewId = undefined;
    const previous = previewRestore;
    previewRestore = undefined;
    if (restore) previous?.();
  }
  function previewSaved(id: string) {
    if (previewId === id) return dismissPick();
    const route = flagRoutes.find(r => r.id === id);
    if (!route || !map) return;
    pick = undefined;
    previewRestore ??= saveView();
    previewId = id;
    frameTrack(map, route.points, labelPadding(map));
  }
  function openPreview() {
    const id = previewId;
    dismissPick();
    if (id) onroutepick(id);
  }
  $effect(() => {
    if (!routeLayer || session.measuring || chooser || inspected || comparison || (previewId && !previewRoute))
      untrack(() => dismissPick());
  });
  $effect(() => {
    const pin = pick;
    if (!pin?.loading) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      if (pick === pin) pick = { ...pin, loading:false, incomplete:true };
    }, 6500);
    void readLocalDetail(pin, details, controller.signal).then(result => {
      if (pick === pin && !controller.signal.aborted) pick = result;
    });
    return () => { clearTimeout(timer); controller.abort(); };
  });
  $effect(() => {
    if (!map || !pick) return;
    const chart=map, pin=pick;
    // A change of scale invalidates the radius. A GPS follow update only moves the pin.
    const clear=()=>{ if(pick===pin) pick=undefined; };
    chart.on('zoomstart',clear);
    chart.on('dragstart',clear);
    return ()=>{ chart.off('zoomstart',clear); chart.off('dragstart',clear); };
  });
  $effect(() => {
    if (!map || !coastReady) return;
    map.getSource<GeoJSONSource>('saved-routes')?.setData({
      type: 'FeatureCollection',
      features: saved.flatMap(({ id, points }) => {
        const legs: GeoJSON.Feature<GeoJSON.LineString>[] = [];
        for (let i = 1; i < points.length; i++) {
          const start = points[i - 1], [lon, lat] = points[i];
          legs.push({
            type: 'Feature', properties: { id, index: i },
            geometry: { type: 'LineString', coordinates: [start, [nearLongitude(lon, start[0]), lat]] },
          });
        }
        return legs;
      }),
    });
  });
  const inspected = $derived(session.inspection?.id);
  const selectedContactId = $derived(inspected ?? trafficSelection);
  function closeContact() {
    session.inspection = undefined;
  }
  const canInspect = $derived(!planning && !weather && !session.measuring && !browseTracks && !onmarkpick && chartTrafficEnabled);
  const contact = $derived(inspected ? trafficById.get(inspected) : undefined);
  const inspectorOpen = $derived(canInspect && !!contact && session.inspection?.secondary === secondary);
  $effect(() => {
    if (!session.inspection) return;
    if (!contact || (!comparison && session.inspection.secondary) ||
        (session.inspection.secondary === secondary && !canInspect)) closeContact();
  });
  function fitContact(card: DOMRect) {
    if (!map || !fresh || !position || !contact?.metrics) return;
    const box = map.getContainer().parentElement!.getBoundingClientRect();
    // Keep both symbols in clear water, outside the inspector and tool stack.
    const padding = {
      top: Math.min(92, box.height * 0.42),
      bottom: Math.min(58, box.height * 0.25),
      left: Math.min(44, box.width * 0.23),
      right: Math.min(100, box.width * 0.4),
    };
    if (card.top < box.bottom - 1) {
      if (box.right - card.right > 300) padding.left = card.right - box.left + 42;
      else if (card.top - box.top > 235) padding.bottom = box.bottom - card.top + 42;
      else closeContact();
    }
    frameTrack(map, [position, contact.target.position], padding);
  }
  function enableInspection(button: HTMLButtonElement, id: string) {
    // Keep MapLibre's double-tap zoom and drag gestures off the contact.
    for (const type of ['mousedown','touchstart','dblclick']) {
      button.addEventListener(type, event => event.stopPropagation());
    }
    button.onclick = event => {
      event.stopPropagation();
      if (canInspect) session.inspection = { id, secondary };
    };
  }
  const chartTrafficVisible = $derived(weather || chartTrafficEnabled);
  function setChartTraffic(enabled: boolean) {
    chartTrafficEnabled = enabled;
    try { localStorage.setItem(aisChartStorageKey, enabled ? 'on' : 'off'); } catch {}
  }
  const chartTargets = $derived.by(() => {
    void trafficViewVersion;
    if (!chartTrafficVisible) return [];
    const reference = fresh ? position : map?.getCenter().toArray();
    return chooseTrafficChartTargets(targets, trafficById, reference, selectedContactId);
  });
  function trafficChartScale(chart: Map) {
    const canvas = chart.getContainer().parentElement!;
    const x = canvas.clientWidth / 2, y = canvas.clientHeight / 2;
    return leg(chart.unproject([x - 50, y]).toArray(), chart.unproject([x + 50, y]).toArray()).nm;
  }
  const trafficClusters = $derived.by(() => {
    void trafficViewVersion;
    if (!map || !coastReady || trafficChartScale(map) <= 3) return [];
    const chart = map;
    const canvas = chart.getContainer().parentElement!;
    const longitude = chart.getCenter().lng;
    return groupOverlappingTraffic(chartTargets.flatMap(target => {
      if (target.id === selectedContactId || trafficById.get(target.id)?.assessment !== 'clear') return [];
      const motion = targetState(target, now);
      if (motion !== 'Moving' && motion !== 'Stationary') return [];
      const point = chart.project([nearLongitude(target.position[0], longitude), target.position[1]]);
      if (point.x < 0 || point.x > canvas.clientWidth || point.y < 0 || point.y > canvas.clientHeight) return [];
      return [{ id: target.id, point }];
    }));
  });
  const individualTargets = $derived.by(() => {
    const grouped = new Set(trafficClusters.flatMap(group => group.members));
    return chartTargets.filter(target => !grouped.has(target.id));
  });
  $effect(()=>{
    void trafficViewVersion;
    if(!map || secondary)return;
    // Sample the visible canvas around the chart center.
    // At pitch use MapLibre's horizon-clipped footprint instead.
    const chart = map;
    const canvas = chart.getCanvas();
    const w = canvas.clientWidth / 2, h = canvas.clientHeight / 2;
    if (!w || !h) return;
    const { x, y } = chart.project(chart.getCenter());
    const b = chart.getPitch() ? chart.getBounds() : new LngLatBounds()
      .extend(chart.unproject([x - w, y - h]))
      .extend(chart.unproject([x + w, y - h]))
      .extend(chart.unproject([x + w, y + h]))
      .extend(chart.unproject([x - w, y + h]));
    session.viewport = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  });
  const areaForecast = $derived.by(() => {
    void trafficViewVersion;
    const cell = overlay?.forecastCellDegrees;
    if (!map || !coastReady || !cell || !overlay?.opacity || overlay.retrieved) return false;
    const bounds = map.getBounds();
    return (bounds.getEast() - bounds.getWest()) < 1.5 * cell[0] &&
      (bounds.getNorth() - bounds.getSouth()) < 1.5 * cell[1];
  });
  let charts = $state<RasterChart[]>([]);
  let observations = $state.raw<ObservationTiles[]>([]);
  let enabledObservations = $state<string[]>([]);
  let failedObservations = $state<string[]>([]);
  const recentRadar = $derived(weather && session.radar && now < session.radar.expires ? session.radar : undefined);
  const radarActive = $derived(!!recentRadar);
  const tileLayers = $derived.by(() => {
    const active = showObservations ? observations.filter(entry => enabledObservations.includes(entry.id)) : [];
    if (!showObservations) return active;
    if (radarActive) active.push(
      {id:'public-coverage',kind:'Radar',name:'Dark shading = no coverage',url:'https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png',maxzoom:7},
      ...session.scans.map((frame,i)=>({id:'scan-'+i,kind:'Radar' as const,name:'RainViewer',url:frame.url,maxzoom:7}))
    );
    return active;
  });
  const visibleObservations = $derived(tileLayers.filter(t=>!t.id.startsWith('scan-') || t.id==='scan-'+session.scanIndex));
  const observationSource = (id: string) => 'observed-tiles-' + id;
  function observationLabel({ id, name }: ObservationTiles) {
    if (failedObservations.includes(id)) return name + ' · Some tiles unavailable';
    if (id === 'public-coverage') return name;
    if (id.startsWith('scan-') && recentRadar)
      return name + ' · ' + (recentRadar.historical ? 'Past scan · ' : '') + weatherTime(recentRadar.time);
    return name + ' · Observation time unavailable';
  }
  $effect(() => {
    const chart = map;
    if (!chart || !coastReady) return;
    const active = tileLayers;
    failedObservations = [];
    for (const tiles of active) {
      const source = observationSource(tiles.id);
      chart.addSource(source, {
        type: 'raster', tiles: [tiles.url], tileSize: 256,
        bounds: tiles.bounds, minzoom: tiles.minzoom, maxzoom: tiles.maxzoom,
      });
      chart.addLayer({
        id: source, source, type: 'raster',
        layout:{visibility:tiles.id.startsWith('scan-')?'none':'visible'},
        paint: { 'raster-opacity': tiles.id === 'public-coverage' ? 0.36 : 0.78,
          'raster-opacity-transition': {duration:0}, 'raster-fade-duration': 0 },
      }, ['isobars', 'watch-fill'].find(id => chart.getLayer(id)));
    }
    return () => {
      for (const tiles of active) {
        const source = observationSource(tiles.id);
        if (chart.getLayer(source)) chart.removeLayer(source);
        if (chart.getSource(source)) chart.removeSource(source);
      }
    };
  });
  // Retain tile sources across scrubs. MapLibre can reuse each scan on reverse and replay.
  $effect(()=>{
    if (!map || !coastReady) return;
    for (const tile of tileLayers) {
      if (!tile.id.startsWith('scan-')) continue;
      const id=observationSource(tile.id);
      if (map.getLayer(id)) map.setLayoutProperty(id,'visibility',tile.id==='scan-'+session.scanIndex?'visible':'none');
    }
  });
  let selected = $state<RasterChart>();
  let hiddenField=$state<Field>();
  const canPeek=$derived(weather && !session.measuring && !!overlay && overlay.field!=='radar' && !overlay.archivedSource);
  const peeking=$derived(canPeek && hiddenField===overlay?.field);
  $effect(() => {
    // An uncached frame temporarily clears the overlay, not the field selection.
    const field = fieldMenu?.field ?? overlay?.field;
    if (!weather || session.measuring || (field !== undefined && field !== hiddenField))
      hiddenField = undefined;
  });
  // Reduce soundings and depth contrast only underneath Weather. Keep the
  // coastline, AIS, ownship, routes and all warning layers at full strength.
  $effect(()=>{
    if(!map || !selected || !map.getLayer('local-chart')) return;
    map.setPaintProperty('local-chart','raster-saturation',weather && !peeking ? -.78 : 0);
    map.setPaintProperty('local-chart','raster-opacity',weather && !peeking ? .32 : 1);
  });
  function region(chart:Map,cell:number,observations=false) {
    const span=observations ? 30 : Math.min(10,cell*11);
    const target=Math.log2(360 * chart.getContainer().parentElement!.clientWidth / (512 * span));
    if (target < chart.getZoom() && Number.isFinite(target)) {
      chart.jumpTo({zoom:target});
      return chart.getZoom();
    }
  }
  // Only widen the untouched, following view, never an anchor watch or a
  // manually chosen scale. Don't reframe on scrubs, layer changes or resizes.
  let openedWeather=false;
  let originalZoom:number|undefined;
  let appliedZoom:number|undefined;
  function cancelZoomRestore() { originalZoom=undefined; }
  $effect(()=>{
    if(!map || !coastReady || secondary) return;
    if(!weather){
      map.off('zoomstart',cancelZoomRestore);
      if(originalZoom!==undefined && appliedZoom!==undefined && Math.abs(map.getZoom()-appliedZoom)<1e-6 && session.following) map.jumpTo({zoom:originalZoom});
      originalZoom=appliedZoom=undefined; openedWeather=false; return;
    }
    if(openedWeather || !overlay) return;
    openedWeather=true;
    const cell=overlay.forecastCellDegrees?.[0];
    if(cell && cell>=.25 && !watch && session.following && !session.measuring && !overlay.retrieved && !weatherPoint && map.getZoom()===9 && !map.isMoving()) {
      map.off('zoomstart',cancelZoomRestore);
      originalZoom=map.getZoom();
      appliedZoom=region(map,cell);
      // jumpTo emits zoomstart synchronously. Only a later zoom cancels the restore.
      if(appliedZoom!==undefined) map.once('zoomstart',cancelZoomRestore);
    }
  });
  let chooser = $state(false);
  $effect(() => { if (comparison || session.measuring) chooser = false; });
  let catalogueStatus = $state('Loading local charts');
  let satelliteError = $state(false);
  let satelliteLoaded = $state(false);
  export function satelliteUnavailable() { return satelliteError; }
  const motionField = $derived(overlay?.field);
  const flowLayer = $derived(overlay?.windFlow?.layer);
  const flowMask = $derived(overlay?.windFlow?.isLand);
  const arrowLayer = $derived(overlay?.vectors?.layer);
  const arrowMask = $derived(overlay?.vectors?.isLand);
  let arrows: ReturnType<typeof drawWeatherArrows>;
  let flow: ReturnType<typeof drawWeatherFlow>;

  // Bind renderers to a map and model geometry, not to individual UTC ticks.
  $effect(() => {
    const field = motionField, layer = flowLayer, mask = flowMask;
    if (!map || !coastReady || peeking || !field || !layer) return;
    const grid = untrack(() => overlay!.windFlow!.grid);
    flow = drawWeatherFlow(map, field, layer, grid, mask);
    return () => { flow?.(); flow = undefined; };
  });
  $effect(() => {
    const layer = arrowLayer, isLand = arrowMask;
    if (!map || !coastReady || peeking || !layer) return;
    const grid = untrack(() => overlay!.vectors!.grid);
    arrows = drawWeatherArrows(map, { layer, grid, isLand }, !!flowLayer);
    return () => { arrows?.(); arrows = undefined; };
  });
  $effect(() => {
    if (overlay?.windFlow) flow?.update(overlay.windFlow.grid);
    if (overlay?.vectors) arrows?.update(overlay.vectors.grid);
  });
  $effect(() => {
    const chart = map,
      frame = satellite;
    satelliteError = false;
    satelliteLoaded = false;
    if (!chart || !coastReady || !frame) return;
    const { bounds, minzoom, maxzoom } = frame.layer;
    chart.addSource('satellite', {
      type: 'raster',
      tiles: [frame.url],
      bounds,
      minzoom,
      maxzoom,
      tileSize: 256,
    });
    chart.addLayer(
      {
        id: 'satellite',
        type: 'raster',
        source: 'satellite',
        paint: { 'raster-opacity': 0.8, 'raster-fade-duration': 0 },
      },
      ['isobars', 'watch-fill'].find((id) => chart.getLayer(id)),
    );
    return () => {
      if (chart.getLayer('satellite')) chart.removeLayer('satellite');
      if (chart.getSource('satellite')) chart.removeSource('satellite');
    };
  });
  $effect(() => {
    if (coastReady && satellite && map?.getLayer('satellite'))
      map.setPaintProperty('satellite', 'raster-opacity', satelliteOpacity);
  });
  import { addProtocol, removeProtocol } from 'maplibre-gl';
  import { installChartCache } from './chart-cache';
  let rasterCache: ReturnType<typeof installChartCache>;
  let catalogueReady = $state(false);
  const pair = $derived(chartPair(charts));
  const preferenceKey = 'paloma-chart:' + location.pathname;
  const hintKey = 'paloma-source:' + location.pathname;
  const overlayKey = 'paloma-chart-overlays:' + location.pathname;
  let vectors = $state.raw<RasterChart[]>([]);
  let enabled = $state<string[]>([]);
  let marks = $state(false);
  let hintUntil = 0;
  const details = $derived(secondary || comparison ? [] : vectors.filter(v => enabled.includes(v.id)));
  const showMarks = $derived(!secondary && !comparison && marks);
  const waterBase = $derived(selected?.url === openWaters.url);
  const bases = $derived([openWaters, ...charts.filter(c => c.id !== openWaters.id),
    ...(charts.some(c => c.id === pair.satellite.id) ? [] : [pair.satellite])]);

  function toggleOverlay(id: string, on: boolean) {
    if (id === 'seamarks') {
      marks = on;
      if (on && styleFailure) retry++;
    }
    else enabled = on ? [...enabled, id] : enabled.filter(key => key !== id);
    try { localStorage.setItem(overlayKey, JSON.stringify({ enabled, marks })); } catch {}
  }
  function readOverlays() {
    try {
      const saved = JSON.parse(localStorage.getItem(overlayKey) || '{}');
      marks = saved?.marks === true;
      if (Array.isArray(saved?.enabled))
        enabled = saved.enabled.filter((id: unknown) => typeof id === 'string' && id.startsWith('chartforge:'));
      const legacy = localStorage.getItem(preferenceKey);
      if (legacy?.startsWith('chartforge:')) {
        enabled = [legacy];
        localStorage.setItem(overlayKey, JSON.stringify({ enabled, marks }));
        localStorage.setItem(preferenceKey, '');
      }
    } catch { /* Storage is optional. */ }
  }

  let style = $state.raw<Awaited<ReturnType<typeof loadOpenWaters>>>();
  let retry = $state(0);
  let styleFailure = $state('');
  let detailFailure = $state('');
  let marksFailure = $state('');
  let baseFailure = $state('');
  const online = $derived(waterBase || showMarks);
  $effect(() => {
    if (!online || style) return;
    void retry;
    const controller = new AbortController();
    styleFailure = '';
    void loadOpenWaters(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      .then(value => { if (!controller.signal.aborted) style = value; })
      .catch(() => { if (!controller.signal.aborted) styleFailure = 'Open Waters unavailable · check internet connection'; });
    return () => controller.abort();
  });
  $effect(() => {
    baseFailure = '';
    if (!map || !coastReady || !waterBase || !style) return;
    try { return mountWaters(map, style, 'base'); }
    catch { baseFailure = 'Open Waters base unavailable'; }
  });
  $effect(() => {
    marksFailure = '';
    if (!map || !coastReady || !showMarks || !style) return;
    try { return mountWaters(map, style, 'marks'); }
    catch { marksFailure = 'OpenSeaMap seamarks unavailable'; }
  });
  $effect(() => {
    detailFailure = '';
    if (!map || !coastReady) return;
    const remove: (() => void)[] = [];
    for (const archive of details) {
      try { remove.push(showVector(map, archive)); }
      catch { detailFailure = archive.name + ' unavailable'; }
    }
    return () => { for (const off of remove) off(); };
  });
  $effect(() => {
    if (map && coastReady)
      for (const archive of details) dimVector(map, archive.id, weather && !peeking);
  });
  let vectorReady = $state(false);
  const missingDetail = $derived(!secondary && !comparison && vectorReady && enabled.length > details.length
    ? 'Saved PMTiles unavailable · check chart layers' : '');

  const layerError = $derived((online && styleFailure) || baseFailure || detailFailure || marksFailure || missingDetail);
  const loadingWaters = $derived(online && !style && !styleFailure);
  function selectChart(chart?: RasterChart, remember = true) {
    // Discovery and hint reconciliation are not a user choice. Leave an open picker alone.
    if (remember) {
      if (chart?.url === openWaters.url && styleFailure) retry++;
      if(comparison) onsplit(false);
      saveHint(hintKey, chart, hintUntil);
      try { localStorage.setItem(preferenceKey, chart?.id ?? ''); } catch {}
    }
    if (!map) return;
    if (selected && chart && selected.id === chart.id && selected.url === chart.url &&
        selected.minzoom === chart.minzoom && selected.maxzoom === chart.maxzoom &&
        String(selected.bounds) === String(chart.bounds) && map.getLayer('local-chart')) {
      selected = chart;
      return;
    }
    if (map.getLayer('local-chart')) map.removeLayer('local-chart');
    if (map.getSource('local-chart')) map.removeSource('local-chart');
    rasterCache?.stop();
    rasterCache = chart && chart.url !== openWaters.url
      ? installChartCache(map, chart, addProtocol, removeProtocol, !secondary, () => session.following && fresh ? courseRadians : undefined)
      : undefined;
    selected = chart;
    error = '';
    if (chart && chart.url !== openWaters.url) {
      map.addSource('local-chart', {
        type: 'raster',
        tiles: [rasterCache?.url ?? chart.url],
        tileSize: 256,
        minzoom: chart.minzoom,
        maxzoom: chart.maxzoom,
        bounds: chart.bounds,
      });
      map.addLayer(
        {
          id: 'local-chart',
          type: 'raster',
          source: 'local-chart',
          paint: { 'raster-fade-duration': 0 },
          },
        'base-end',
      );
    }
  }
  // Comparison is temporary. Keep the single-chart choice, including a bare plot.
  $effect(() => {
    const source = secondary ? pair.satellite : pair.base;
    const chart = map;
    if (!comparison || !catalogueReady || !chart) return;
    const previous = untrack(() => selected);
    untrack(() => selectChart(source, false));
    return () => {
      if (!secondary && map === chart && chart.getLayer('route-line'))
        selectChart(previous, false);
    };
  });
  $effect(()=>{
    if(!comparison || !map || !session.cursor) return;
    const el=document.createElement('div');
    el.className='comparison-cursor';
    const marker=new Marker({element:el}).setLngLat(session.cursor).addTo(map);
    return ()=>marker.remove();
  });
  function distanceToLeg(
    tap: { x: number; y: number },
    start: { x: number; y: number },
    end: { x: number; y: number },
  ) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const along = lengthSquared
      ? Math.max(0, Math.min(1, ((tap.x - start.x) * dx + (tap.y - start.y) * dy) / lengthSquared))
      : 0;
    return Math.hypot(tap.x - start.x - along * dx, tap.y - start.y - along * dy);
  }
  const markerPosition = $derived(position ?? lastFix?.position);
  const centerLabel = $derived(!fresh && markerPosition ? 'Center on last known position' : 'Center on vessel');
  let centerRequests = 0;
  export function saveView() {
    if (!map) return;
    const chart = map;
    const camera = { center: chart.getCenter(), zoom: chart.getZoom(), bearing: chart.getBearing(), pitch: chart.getPitch() };
    const follow = session.following, requests = centerRequests;
    const inspected = session.inspection;
    const base = selected, ready = catalogueReady;
    return () => {
      if (chart !== map) return;
      if (ready && selected?.id !== base?.id && catalogueReady) selectChart(base);
      // A deliberate Center or Back to live supersedes the saved pan only.
      const centered = requests !== centerRequests;
      session.following = centered || follow;
      const center = centered ? markerPosition : follow && fresh ? position : undefined;
      chart.jumpTo({...camera, center: center ?? camera.center});
      session.inspection = inspected;
    };
  }
  export function centerOnPoint(point: Point) {
    if (!map) return;
    session.following = false;
    map.jumpTo({ center: point });
  }
  export function recenter() {
    if (!markerPosition || !map) return;
    dismissPick(false);
    centerRequests++;
    session.following = true;
    map.jumpTo({ center: markerPosition });
  }
  onMount(() => {
    if (!secondary) readOverlays();
    try { chartTrafficEnabled = localStorage.getItem(aisChartStorageKey) !== 'off'; } catch {}
    const abort = new AbortController();
    try {
      setWorkerUrl(workerUrl);
      const chart = new Map({
        container: host,
        center: [-79.9, 9.36],
        zoom: 9,
        maxZoom: 19,
        attributionControl: false,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: 'sea',
              type: 'background',
              paint: { 'background-color': '#c7dfe6' },
            },
          ],
        },
      });
      const detach = session.attach(chart);
      map = chart;
      chart.on('mousemove',e=>{if(comparison) session.cursor=[e.lngLat.lng,e.lngLat.lat]});
      chart.on('mouseout',()=>session.cursor=undefined);
      // A camera update can synchronously fire moveend from another effect.
      const updateTrafficView = () => untrack(() => {
        trafficViewVersion++;
        host.parentElement!.dataset.view = [chart.getCenter().lng,chart.getCenter().lat,chart.getZoom(),chart.getBearing()].map(v=>v.toFixed(6)).join(',');
      });
      chart.on('moveend', updateTrafficView);
      chart.on('resize', updateTrafficView);
      const label = document.createElement('span');
      label.className = 'selected-contact-label';
      contactLabel = new Marker({ element: label, anchor: 'bottom', offset: [0, -18] });
      anchorPin = new Marker({ element: anchorSymbol });
      marker = new Marker({ element: symbol, rotationAlignment: 'map' });
      chart.addControl(
        new NavigationControl({ showCompass: false }),
        'bottom-right',
      );
      chart.addControl(new NavigationControl({ showZoom: false }), 'top-right');
      chart.addControl(new ScaleControl({ unit: 'nautical' }), 'bottom-left');
      function rendered(layers: string[]) {
        return chart.getLayer(layers[0]) ? chart.queryRenderedFeatures({ layers }) : [];
      }
      const chartProbes = new globalThis.Map<string, () => void>([
        ['traffic-vectors', () => {
          const vectors = rendered(['traffic-vectors', 'traffic-heading-vectors', 'traffic-vector-endpoints']);
          const countType = (kind: string) => new Set(vectors.filter(feature => feature.properties.kind === kind)
            .map(feature => feature.properties.target)).size;
          visibleVectors = countType('course');
          visibleHeadingVectors = countType('heading');
          visibleVectorEndpoints = countType('endpoint');
          visibleOffScaleEndpoints = new Set(vectors.filter(feature => feature.properties.offScale)
            .map(feature => feature.properties.target)).size;
        }],
        ['arrival-zone', () => { arrivalBoundaryVisible = rendered(['arrival-boundary']).length > 0; }],
        ['lightning', () => { visibleStrikes = new Set(rendered(['lightning']).map(feature => feature.properties.index)).size; }],
        ['laylines', () => {
          visibleLaylines = new Set(rendered(['layline-port', 'layline-starboard']).map(feature => feature.properties.tack)).size;
        }],
        ['saved-routes', () => { savedLegVisible = rendered(['saved-routes']).length > 0; }],
        ['route', () => { visibleRoutePoints = new Set(rendered(['route-points']).map(feature => feature.properties.index)).size; }],
      ]);
      // Sample changed GeoJSON after it draws, even while other sources keep loading.
      const pendingProbes = new Set<() => void>();
      chart.on('sourcedata', (event) => {
        if (event.sourceId === 'satellite' && event.tile?.state === 'loaded')
          satelliteLoaded = true;
        const probe = event.sourceId && chartProbes.get(event.sourceId);
        if (probe && event.isSourceLoaded) pendingProbes.add(probe);
      });
      chart.on('render', () => {
        for (const probe of pendingProbes) probe();
        pendingProbes.clear();
      });
      chart.on('idle', () => {
        for (const probe of chartProbes.values()) probe();
      });
      chart.on('error', (event) => {
        if ('sourceId' in event && typeof event.sourceId === 'string') {
          if (event.sourceId.startsWith('ow-source-')) {
            if (waterBase) baseFailure = 'Open Waters · Some tiles unavailable';
            if (showMarks && event.sourceId === 'ow-source-seamap')
              marksFailure = 'OpenSeaMap · Some tiles unavailable';
          }
          if (event.sourceId.startsWith('chartforge:')) detailFailure = 'Local PMTiles · Some tiles unavailable';
        }
        if ('sourceId' in event && event.sourceId === 'satellite')
          satelliteError = true;
        if ('sourceId' in event && event.sourceId === 'local-chart')
          error = selected?.url === onlineImagery.url ? 'Satellite unavailable · check internet connection' : 'Local chart tile unavailable';
        if ('sourceId' in event && typeof event.sourceId === 'string' &&
          event.sourceId.startsWith('observed-tiles-')) {
          const id = event.sourceId.slice('observed-tiles-'.length);
          untrack(() => {
            if (!failedObservations.includes(id)) failedObservations = [...failedObservations, id];
          });
        }
      });
      chart.getCanvas().addEventListener(
        'keydown',
        (event) => {
          if (!session.measuring || onmarkpick) return;
          if (event.key === 'Enter' || event.key === ' ') {
            const center = chart.getCenter().wrap();
            session.placeEndpoint([center.lng, center.lat]);
          } else return;
          event.preventDefault();
        },
        { signal: abort.signal },
      );
      const canvas = chart.getCanvas();
      const options = { signal: abort.signal };
      let timer: ReturnType<typeof setTimeout>;
      let touch: PointerEvent | undefined;
      let held = false;
      let pressedAt = 0;
      function cancelHold() { clearTimeout(timer); touch = undefined; }
      function inspect(x: number, y: number) {
        cancelHold();
        if (!actions) return;
        held = true;
        dismissPick(false);
        const box = canvas.getBoundingClientRect();
        const p = chart.unproject([x-box.left,y-box.top]).wrap();
        actions.show([p.lng,p.lat],x,y,canvas);
      }
      canvas.addEventListener('contextmenu', event => {
        if (!actions) return;
        event.preventDefault();
        inspect(event.clientX,event.clientY);
      }, options);
      canvas.addEventListener('pointerdown', event => {
        cancelHold();
        held = !event.isPrimary;
        pressedAt = performance.now();
        if (!actions || event.pointerType !== 'touch' || !event.isPrimary) return;
        touch = event;
        timer = setTimeout(() => inspect(event.clientX,event.clientY), 550);
      }, options);
      canvas.addEventListener('pointermove', event => {
        if (touch && Math.hypot(event.clientX-touch.clientX,event.clientY-touch.clientY) > 8) cancelHold();
      }, options);
      canvas.addEventListener('pointerup',cancelHold,options);
      canvas.addEventListener('pointercancel',cancelHold,options);
      abort.signal.addEventListener('abort',cancelHold);
      chart.on('click', (event) => {
        if (held || document.querySelector('.chart-popup[data-state=open], .helm-menu[data-state=open]')) return;
        if (inspected) { closeContact(); return; }
        if (document.querySelector('dialog[open]')) return;
        if (onmarkpick) {
          onmarkpick([event.lngLat.wrap().lng, event.lngLat.lat]);
          return;
        }
        if (session.measuring) {
          const p: Point = [event.lngLat.wrap().lng, event.lngLat.lat];
          session.placeEndpoint(p);
          return;
        }
        if (browseTracks) {
          if (!replay.length || !chart.getLayer('saved-track-line')) return;
          const { x, y } = event.point;
          const radius = 18;
          if (
            !chart.queryRenderedFeatures(
              [
                [x - radius, y - radius],
                [x + radius, y + radius],
              ],
              { layers: ['saved-track-line', 'saved-track-fix'] },
            ).length
          )
            return;
          let nearest = -1;
          let best = Infinity;
          replay.forEach(({ position: [lon, lat] }, index) => {
            const p = chart.project([
              nearLongitude(lon, event.lngLat.lng),
              lat,
            ]);
            const distance =
              (p.x - event.point.x) ** 2 + (p.y - event.point.y) ** 2;
            if (
              distance < best ||
              (distance === best &&
                Math.abs(index - cursor) < Math.abs(nearest - cursor))
            ) {
              best = distance;
              nearest = index;
            }
          });
          if (nearest >= 0) onrecordpick(nearest);
          return;
        }
        if (weather) {
          onpick([event.lngLat.wrap().lng, event.lngLat.lat]);
          return;
        }
        if (saved.length && chart.getLayer('saved-routes')) {
          const { x, y } = event.point;
          const radius = matchMedia('(pointer: coarse)').matches ? 12 : 6;
          const hits = chart.queryRenderedFeatures(
            [[x-radius,y-radius],[x+radius,y+radius]], { layers: ['saved-routes'] },
          );
          let nearest: string | undefined;
          let best = radius;
          for (const { properties: { id, index } } of hits) {
            const points = saved.find(route => route.id === id)?.points;
            const start = points?.[index - 1], end = points?.[index];
            if (!start || !end) continue;
            const lon = nearLongitude(start[0], event.lngLat.lng);
            const distance = distanceToLeg(event.point,
              chart.project([lon, start[1]]),
              chart.project([nearLongitude(end[0], lon), end[1]]),
            );
            if (distance < best) {
              best = distance;
              nearest = id;
            }
          }
          if (nearest) openPreview();
          else dismissPick();
          return;
        }
        if (routeLayer && !comparison && !chooser && coastReady) {
          if (event.originalEvent.detail > 1 || (pressedAt && performance.now()-pressedAt > 500)) return;
          const radius = matchMedia('(pointer: coarse)').matches ? 24 : 16;
          pick = chartDetails(chart,event.point,radius,details,annotations);
          return;
        }
        if (!planning || editor.busy) return;
        if (editor.operation === 'append' && chart.getLayer('route-points')) {
          const { x, y } = event.point;
          const radius = matchMedia('(pointer: coarse)').matches ? 22 : 0;
          const candidates = chart.queryRenderedFeatures(
            radius ? [[x - radius, y - radius], [x + radius, y + radius]] : event.point,
            { layers: ['route-points'] },
          );
          let nearest = -1;
          let bestDistance = radius || Infinity;
          for (const candidate of candidates) {
            const index = Number(candidate.properties.index);
            const point = editor.points[index];
            if (!point) continue;
            const centre = chart.project([nearLongitude(point[0], event.lngLat.lng), point[1]]);
            const distance = Math.hypot(centre.x - x, centre.y - y);
            if (distance < bestDistance) {
              nearest = index;
              bestDistance = distance;
            }
          }
          if (nearest >= 0) {
            editor.selected = nearest;
            return;
          }
          const legRadius = radius ? 14 : 7;
          const segments = chart.queryRenderedFeatures(
            [[x - legRadius, y - legRadius], [x + legRadius, y + legRadius]],
            { layers: ['route-line'] },
          );
          let leg = -1;
          let legDistance = legRadius;
          for (const segment of segments) {
            const index = Number(segment.properties.index);
            const start = editor.points[index], end = editor.points[index + 1];
            if (!start || !end) continue;
            const startLon = nearLongitude(start[0], event.lngLat.lng);
            const distance = distanceToLeg(event.point,
              chart.project([startLon, start[1]]),
              chart.project([nearLongitude(end[0], startLon), end[1]]),
            );
            if (distance < legDistance || (distance === legDistance && (leg < 0 || index < leg))) {
              leg = index;
              legDistance = distance;
            }
          }
          if (leg >= 0) {
            editor.selected = leg;
            editor.operation = 'insert';
          }
        }
        editor.place([event.lngLat.wrap().lng, event.lngLat.lat]);
      });
      chart.on('dragstart', () => (session.following = false));
      // Discover the two catalogues independently of each other and of land geometry.
      const catalogueSignal = AbortSignal.any([abort.signal, AbortSignal.timeout(12000)]);
      const catalogue = discoverCharts(catalogueSignal).catch(() => null);
      if (!secondary) void chartforgeSources(catalogueSignal).then(entries => {
        if (!abort.signal.aborted) vectors = entries;
      }).catch(() => {}).finally(() => { if (!abort.signal.aborted) vectorReady = true; });
      const land = fetch(coastline, { signal: abort.signal })
        .then(r => r.ok ? r.json() : null).catch(() => null);
      chart.once('load', () => {
        chart.addSource('coast', {
          type: 'geojson', data: { type: 'FeatureCollection', features: [] },
        });
        chart.addLayer({
          id: 'land', type: 'fill', source: 'coast',
          paint: { 'fill-color': '#f1ede0', 'fill-outline-color': '#968f7d' },
        });
        installChartSlots(chart);
        installChartLayers(chart);
        coastReady = true;
        try {
          const hint = !secondary && readHint(hintKey, localStorage.getItem(preferenceKey));
          if (hint) selectChart(hint, false);
        } catch { /* Fall through to the live catalogue. */ }
        void catalogue.then(available => {
          if (abort.signal.aborted) return;
          try {
            charts = available?.charts ?? [];
            hintUntil = available?.until ?? 0;
            observations = available?.observations ?? [];
            catalogueStatus = !available ? 'Chart catalogue unavailable' :
              charts.length ? '' : 'No local raster charts';
            let saved: string | null = null;
            try { saved = localStorage.getItem(preferenceKey); } catch {}
            if (saved !== '') {
              const last = bases.find(c => c.id === saved);
              if (!available && !last) throw Error('No catalogue');
              const source = last ?? pair.sonar ?? (charts.length === 1 && charts[0].url !== onlineImagery.url ? charts[0] : undefined);
              if (!secondary) saveHint(hintKey, source, hintUntil);
              selectChart(source, false);
              if (saved && !last) error = 'Saved chart unavailable · choose a chart';
            }
          } catch {
            catalogueStatus = 'Chart catalogue unavailable';
            if (selected) error = 'Using saved chart source · catalogue unavailable';
          } finally { catalogueReady = true; }
        });
        void land.then(topology => {
          if (abort.signal.aborted) return;
          const coast = feature(topology, topology.objects.land) as CoastGeometry;
          chart.getSource<GeoJSONSource>('coast')?.setData(coast);
          oncoast(new WeatherCoast(coast));
        }).catch(() => { if (!abort.signal.aborted) coastMissing = true; });
      });
      return () => {
        abort.abort();
        detach();
        chart.off('zoomstart',cancelZoomRestore);
        chart.remove();
      };
    } catch {
      error = 'Map renderer unavailable';
    }
  });
  export function locateTideStation() {
    if (!map || !tideSite) return;
    const target: Point = [tideSite.longitude, tideSite.latitude];
    frameTrack(
      map,
      position && fresh ? [position, target] : [target],
      labelPadding(map),
    );
  }
  $effect(() => {
    if (!map || !coastReady || !tideSite) return;
    const label = document.createElement('span');
    label.className = 'tide-station-pin';
    label.setAttribute('role', 'img');
    label.setAttribute('aria-label', 'Tide station: ' + tideSite.name);
    label.textContent = tideSite.name;
    const pin = new Marker({ element: label, anchor: 'bottom' })
      .setLngLat([tideSite.longitude, tideSite.latitude])
      .addTo(map);
    return () => pin.remove();
  });
  export function fitWaypointRadius() {
    if (!map || !mark || !markRadius) return;
    const ring = circle(mark, markRadius, { units: 'meters', steps: 72 });
    frameTrack(map, ring.geometry.coordinates[0].map(([lon, lat]): Point => [lon, lat]), labelPadding(map));
  }
  export function fitRoute() {
    const points = reviewPoints ?? editor.points;
    if (map && points.length) {
      session.following = false;
      frameTrack(map, points, labelPadding(map));
    }
  }
  // Keep the caption legible at either edge without moving its waypoint or
  // making a point outside the chart appear to be in view.
  function waypointCaption(chart: Map, point: Point, label: HTMLElement, rise: number) {
    const area = chart.getContainer().parentElement!;
    const pin = new Marker({ element: label, anchor: 'bottom', offset: [0, -rise] })
      .setLngLat(point).addTo(chart);
    let width = area.clientWidth;
    let half = label.offsetWidth / 2 + 6;
    const place = () => {
      const x = chart.project(pin.getLngLat()).x;
      const visible = x >= 0 && x <= width;
      label.style.visibility = visible ? '' : 'hidden';
      label.style.translate = visible ? `${Math.min(width - half, Math.max(half, x)) - x}px 0` : '';
    };
    const resize = new ResizeObserver(() => {
      width = area.clientWidth;
      half = label.offsetWidth / 2 + 6;
      place();
    });
    resize.observe(area);
    resize.observe(label);
    chart.on('move', place);
    place();
    return () => {
      resize.disconnect();
      chart.off('move', place);
      pin.remove();
    };
  }
  function labelPadding(chart: Map): Required<PaddingOptions> {
    const canvas = chart.getContainer().parentElement!;
    const horizontal = Math.min(112, canvas.clientWidth * 0.28);
    const vertical = Math.min(116, canvas.clientHeight * 0.28);
    return {
      left: horizontal,
      right: horizontal,
      top: vertical,
      bottom: vertical,
    };
  }
  function frameTrack(
    chart: Map,
    points: Point[],
    padding: number | PaddingOptions = 48,
  ) {
    const bounds = new LngLatBounds();
    let previous = points[0][0];
    for (const [lon, lat] of points) {
      const wrapped = nearLongitude(lon, previous);
      bounds.extend([wrapped, lat]);
      previous = wrapped;
    }
    session.following = false;
    chart.fitBounds(bounds, {
      padding,
      duration: 0,
      maxZoom: points.length === 1 ? chart.getZoom() : 17,
    });
  }
  $effect(() => {
    const fix = replay[cursor];
    if (!map || !coastReady || !fix) return;
    const label = document.createElement('span');
    label.className = 'track-fix-label';
    label.setAttribute('aria-label', 'Selected recorded fix');
    const time = browseTracks ? new Date(fix.time).toISOString().slice(11, 19) + ' UTC' : trackTime(fix.time);
    const speed = fix.readings['navigation.speedOverGround'];
    const phase =
      browseTracks && cursor === 0
        ? 'Start'
        : browseTracks && cursor === replay.length - 1
          ? 'Last fix'
          : 'Recorded';
    label.textContent =
      phase +
      ' · ' +
      time +
      (Number.isFinite(speed) && speed >= 0
        ? ' · ' + formatReading(speed, 'kn') + ' kn'
        : '');
    const marker = new Marker({
      element: label,
      anchor: 'bottom',
      offset: [0, -10],
    })
      .setLngLat(fix.position)
      .addTo(map);
    return () => marker.remove();
  });
  $effect(() => {
    if (!map || !coastReady) return;
    const next = sailChart && showWaypoints ? course?.next : undefined;
    const target = mark ?? next;
    const radius = mark ? markRadius : course?.arrivalRadius;
    const boundary = target && radius
      ? circle(target, radius, { units: 'meters', steps: 72 })
      : undefined;
    if (boundary && target) {
      for (const point of boundary.geometry.coordinates[0])
        point[0] = nearLongitude(point[0], target[0]);
    }
    map.getSource<GeoJSONSource>('arrival-zone')?.setData(
      boundary ?? { type: 'FeatureCollection', features: [] },
    );
    if (!next || mark) return;
    const label = document.createElement('div');
    label.className = 'active-waypoint-flag';
    label.textContent = course?.nextName ? 'Next · ' + course.nextName : 'Next waypoint';
    if (radius) label.textContent += ' · ' + radius + ' m radius';
    return waypointCaption(map, next, label, 9);
  });
  $effect(() => {
    if (!map || !coastReady) return;
    const trip = browseTracks ? replay : [];
    map
      .getSource<GeoJSONSource>('saved-track')
      ?.setData(savedTrackFeatures(trip));
  });
  const tripStart = $derived(browseTracks ? replay[0]?.time : undefined);
  $effect(() => {
    if (!map || !coastReady || tripStart === undefined) return;
    const chart = map;
    const fit = () => {
      const trip = untrack(() => replay);
      if (!trip.length) return;
      // The track legend wraps on a narrow deck. Keep the recorded fix
      // itself clear, not just the caption ten pixels above it.
      const padding = labelPadding(chart);
      const canvas = chart.getContainer().parentElement!.getBoundingClientRect();
      const key = chart.getContainer().closest('.chart')?.querySelector('.track-legend');
      if (key && trip.length > 1) {
        const reserve = canvas.bottom - key.getBoundingClientRect().top + 14;
        padding.bottom = Math.max(padding.bottom, Math.min(reserve, canvas.height * 0.42));
      }
      frameTrack(chart, trip.map((point) => point.position), padding);
    };
    // An AIS banner can shorten the chart after the trip has been framed.
    // Refit only while still at that automatic view, never after a user pan.
    const view = () => [chart.getCenter().lng, chart.getCenter().lat, chart.getZoom(), chart.getBearing()];
    fit();
    let framed = view();
    const resize = () => {
      if (chart.isMoving() || view().some((value, i) => Math.abs(value - framed[i]) > 1e-6)) return;
      fit();
      framed = view();
    };
    chart.on('resize', resize);
    return () => { chart.off('resize', resize); };
  });
  // Route editing and session.measuring both use consecutive taps to place points.
  $effect(() => {
    if (!map) return;
    if (planning || session.measuring) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
  });
  $effect(() => {
    if (!map || !coastReady) return;
    map.setLayoutProperty(
      'route-line',
      'visibility',
      planning || showRoute ? 'visible' : 'none',
    );
    map.setLayoutProperty(
      'route-points',
      'visibility',
      planning || showWaypoints ? 'visible' : 'none',
    );
    const points = reviewPoints ?? (planning
      ? session.routePreview ?? editor.points
      : course?.points.length
        ? course.points
        : course?.next && position
          ? [position, course.next]
          : []);
    const features: GeoJSON.Feature[] = points.map((p, index) => ({
      type: 'Feature',
      properties: { index, selected: planning && editor.selected === index },
      geometry: { type: 'Point', coordinates: [...p] },
    }));
    for (let index = 0; index < points.length - 1; index++) {
      const start = points[index],
        end = points[index + 1];
      const longitude = nearLongitude(end[0], start[0]);
      features.push({
        type: 'Feature',
        properties: { index },
        geometry: {
          type: 'LineString',
          coordinates: [[...start], [longitude, end[1]]],
        },
      });
    }
    map
      .getSource<GeoJSONSource>('route')
      ?.setData({ type: 'FeatureCollection', features });
  });
  // An interpolated playhead can tick dozens of times per pressure frame.
  // Don't ask MapLibre to decode the same contour image on every tick.
  let lastContours: string | undefined;
  $effect(() => {
    if (!map || !coastReady) return;
    for (const id of ['weather', 'isobars'] as const) {
      const image = id === 'weather' ? (areaForecast && overlay?.field !== 'precip' ? undefined : overlay) : overlay?.pressure;
      if (!image || !overlay || peeking) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
        continue;
      }
      let source = map.getSource<import('maplibre-gl').ImageSource | import('maplibre-gl').CanvasSource>(id);
      if (source && ('getCanvas' in source ? source.getCanvas() !== image.image : typeof image.image !== 'string')) {
        map.removeLayer(id);
        map.removeSource(id);
        source = undefined;
      }
      if (source) {
        if ('getCanvas' in source) {
          // Upload this paint once. An idle chart should never keep rendering.
          source.play();
          source.pause();
        } else if (typeof image.image === 'string' && (id !== 'isobars' || image.image !== lastContours)) {
          source.updateImage({ url: image.image, coordinates: image.corners });
        }
      } else {
        map.addSource(id, typeof image.image === 'string'
          ? { type: 'image', url: image.image, coordinates: image.corners }
          : { type: 'canvas', canvas: image.image, animate: false, coordinates: image.corners });
        map.addLayer(
          {
            id,
            source: id,
            type: 'raster',
            paint: { 'raster-fade-duration': 0 },
          },
          id === 'weather'
            ? ['satellite', 'isobars', 'watch-fill'].find((layer) =>
                map?.getLayer(layer),
              )
            : 'watch-fill',
        );
      }
      if (id === 'isobars' && typeof image.image === 'string') lastContours = image.image;
      if (map.getPaintProperty(id,'raster-opacity') !== image.opacity)
        map.setPaintProperty(id,'raster-opacity',image.opacity);
    }
  });
  $effect(() => {
    if (!map || !coastReady) return;
    map.getSource<GeoJSONSource>('lightning')?.setData({
      type: 'FeatureCollection',
      features: strikes.map((coordinates, index) => ({
        type: 'Feature',
        properties: { index },
        geometry: { type: 'Point', coordinates },
      })),
    });
  });
  $effect(() => {
    if (!map || !coastReady) return;
    const features: GeoJSON.Feature[] = [];
    if (replay[cursor])
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: replay[cursor].position },
      });
    if (!browseTracks) {
      for (const line of replayLines(replay, cursor)) features.push(line);
    }
    map
      .getSource<GeoJSONSource>('recording')
      ?.setData({ type: 'FeatureCollection', features });
  });
  $effect(() => {
    if (!coastReady || !map) return;
    const pts = session.measuring ? measuringPoints : [];
    const features: GeoJSON.Feature[] = pts.map((p) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [...p] },
    }));
    if (pts.length === 2)
      features.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            pts[0],
            [nearLongitude(pts[1][0], pts[0][0]), pts[1][1]],
          ],
        },
      });
    map
      .getSource<GeoJSONSource>('measure')
      ?.setData({ type: 'FeatureCollection', features });
  });
  $effect(() => {
    if (!map || !coastReady) return;
    const end =
      position && fresh && prediction && !planning
        ? projectCourse(position, speed, courseRadians, 360)
        : undefined;
    const features: GeoJSON.Feature[] =
      end && position
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: [[...position], end],
              },
            },
          ]
        : [];
    map
      .getSource<GeoJSONSource>('prediction')
      ?.setData({ type: 'FeatureCollection', features });
  });
  $effect(() => {
    if (!map || !coastReady || !planning || !showWaypoints || session.routePreview || session.measuring) return;
    const index = editor.selected;
    const point = editor.points[index];
    if (!point) return;

    const label = document.createElement('span');
    label.className = 'active-waypoint-flag';
    label.setAttribute('aria-label', 'Selected route point');
    const name = snapMarks.find(mark =>
      mark.position[0] === point[0] && mark.position[1] === point[1]
    )?.name;
    const parts = ['WP ' + (index + 1)];
    if (name) parts.push(name);
    if (index === 0) parts.push('Start');
    else {
      const incoming = leg(editor.points[index - 1], point);
      parts.push(formatLeg(incoming));
    }
    label.textContent = parts.join(' · ');
    return waypointCaption(map, point, label, 22);
  });
  $effect(() => {
    const chart = map;
    if (!chart || !coastReady || !planning || editor.operation === 'append' || editor.busy)
      return;
    const pins = snapMarks.map(({ name, position }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'route-snap-pin';
      button.textContent = 'Snap to ' + name;
      button.title = button.textContent;
      button.onclick = (event) => {
        event.stopPropagation();
        editor.place(position);
      };
      return new Marker({ element: button, anchor: 'bottom-left' })
        .setLngLat(position)
        .addTo(chart);
    });
    return () => pins.forEach(pin => pin.remove());
  });
  $effect(() => {
    if (!map || !coastReady || !mark) return;
    const element = document.createElement('div');
    element.className = 'saved-mark';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', 'Selected waypoint');
    element.title = formatPosition(mark);
    const pin = new Marker({ element }).setLngLat(mark).addTo(map);
    centerOnPoint(mark);
    return () => pin.remove();
  });
  $effect(() => {
    const chart = map;
    if (!chart || !coastReady) return;
    const pins = annotations.map((n) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chart-note-pin';
      button.inert = session.measuring && !onmarkpick;
      button.textContent = n.title;
      button.setAttribute('aria-label', 'Chart note: ' + n.title);
      button.onclick = (event) => {
        event.stopPropagation();
        if (onmarkpick) onmarkpick(n.position);
        else onnoteselect(n.id);
      };
      return new Marker({ element: button, anchor: 'bottom-left' })
        .setLngLat(n.position)
        .addTo(chart);
    });
    return () => {
      for (const pin of pins) pin.remove();
    };
  });
  $effect(() => {
    if (!map || !coastReady || !noteFocus) return;
    centerOnPoint(noteFocus);
    const element = document.createElement('span');
    element.className = 'note-position';
    element.setAttribute('aria-label', 'Selected note position');
    const pin = new Marker({ element }).setLngLat(noteFocus).addTo(map);
    return () => pin.remove();
  });
  $effect(() => {
    if (!map || !coastReady) return;
    void trafficViewVersion;
    const chart = map;
    const canvas = chart.getContainer().parentElement!;
    const vectors = courseVectors(individualTargets, now, vectorMinutes);
    chart.getSource<GeoJSONSource>('traffic-vectors')?.setData(fitTrafficVectors(vectors, {
      centerLongitude: chart.getCenter().lng,
      shorterEdge: Math.min(canvas.clientWidth, canvas.clientHeight),
      project: point => chart.project(point),
      unproject: point => chart.unproject(point).toArray(),
    }));
  });
  const contacts = new globalThis.Map<string, Marker>();
  $effect(() => {
    if (!map) return;
    const ids = new Set(individualTargets.map((t) => t.id));
    for (const [id, contact] of contacts)
      if (!ids.has(id)) {
        contact.remove();
        contacts.delete(id);
      }
    for (const target of individualTargets) {
      let marker = contacts.get(target.id);
      if (!marker) {
        const button = document.createElement('button');
        button.className = 'traffic-marker';
        const age = document.createElement('span');
        age.className = 'fix-age';
        button.append(age);
        button.title = 'Inspect AIS target';
        enableInspection(button, target.id);
        marker = new Marker({ element: button, rotationAlignment: 'map' });
        contacts.set(target.id, marker);
      }
      const element = marker.getElement();
      // Keep the target visible while the current tool owns the chart tap.
      element.inert = !canInspect;
      element.setAttribute('aria-label', 'Inspect ' + target.name);
      const motion = targetState(target, now);
      const assessment = trafficById.get(target.id)?.assessment ?? 'unknown';
      element.setAttribute('aria-pressed', String(target.id === selectedContactId));
      element.dataset.motion = motion;
      element.dataset.aisClass = target.aisClass ?? '';
      element.dataset.assessment = assessment;
      element.title = [target.name, motion, trafficAssessmentLabels[assessment]].join(' · ');
      if (assessment === 'danger' || assessment === 'caution')
        element.setAttribute('aria-description', trafficAssessmentLabels[assessment]);
      else element.removeAttribute('aria-description');
      element.classList.toggle('stale', motion === 'Stale fix');
      if (motion === 'Stale fix')
        element.dataset.fixAge = Math.max(0, Math.floor((now - target.time) / 60_000)) + 'm';
      else delete element.dataset.fixAge;
      element.firstElementChild!.textContent = element.dataset.fixAge ?? '';
      marker
        .setLngLat(target.position)
        .setRotation(
          motion === 'Moving'
            ? ((target.heading ?? target.course ?? 0) * 180) / Math.PI
            : 0,
        )
        .addTo(map);
    }
  });
  const clusterMarkers = new globalThis.Map<string, Marker>();
  $effect(() => {
    if (!map) return;
    const chart = map;
    const canvas = chart.getContainer().parentElement!;
    const centerLongitude = chart.getCenter().lng;
    const project = (point: Point) => chart.project([nearLongitude(point[0], centerLongitude), point[1]]);
    const protectedPoints: { x: number; y: number }[] = individualTargets.filter(target => {
      const assessment = trafficById.get(target.id)?.assessment;
      return target.id === selectedContactId || assessment === 'caution' || assessment === 'danger';
    }).map(target => project(target.position));
    if (markerPosition) protectedPoints.push(project(markerPosition));
    if (watch) protectedPoints.push(project(watch.position));
    const keeping = new Set(trafficClusters.map(group => group.members[0]));
    for (const [id, pin] of clusterMarkers) {
      if (keeping.has(id)) continue;
      pin.remove();
      clusterMarkers.delete(id);
    }
    for (const { members, center } of trafficClusters) {
      const id = members[0];
      let pin = clusterMarkers.get(id);
      if (!pin) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'traffic-cluster';
        button.append(document.createElement('span'));
        pin = new Marker({ element: button });
        clusterMarkers.set(id, pin);
      }
      const button = pin.getElement();
      const label = 'Zoom to ' + members.length + ' AIS contacts';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.firstElementChild!.textContent = String(members.length);
      button.inert = planning || weather || session.measuring || browseTracks || Boolean(onmarkpick);
      const position = chart.unproject([center.x, center.y]);
      button.onclick = (event) => {
        event.stopPropagation();
        session.following = false;
        const restoreFocus = event.detail === 0;
        chart.jumpTo({ center: position, zoom: Math.max(chart.getZoom() + 2, 13) });
        if (restoreFocus) void tick().then(() => contacts.get(id)?.getElement().focus({ preventScroll: true }));
      };
      const placement = placeTrafficCluster(center, protectedPoints, canvas.clientWidth, canvas.clientHeight);
      protectedPoints.push(placement);
      pin.setLngLat(chart.unproject([placement.x, placement.y]));
      if (!button.isConnected) pin.addTo(chart);
    }
  });
  $effect(() => {
    if (!map) return;
    const target = chartTargets.find(contact => contact.id === selectedContactId);
    // The inspector already names the highlighted vessel. Avoid a second
    // caption over nearby traffic or the chart switcher on small screens.
    if (!target || inspected) {
      contactLabel.remove();
      return;
    }
    const label = contactLabel.getElement();
    if (targetState(target, now) === 'Stale fix') {
      label.textContent = target.name + ' · Stale fix';
    } else {
      const approach = trafficById.get(target.id)?.metrics;
      const details = [];
      if (approach?.cpa !== undefined) details.push('CPA ' + formatTrafficDistance(approach.cpa));
      if (target.speed !== undefined) details.push(formatReading(target.speed, 'kn') + ' kn');
      label.textContent = [target.name, details.join(' · ')].filter(Boolean).join('\n');
    }
    contactLabel.setLngLat(target.position);
    if (!label.isConnected) contactLabel.addTo(map);
  });
  const trafficLabels = new globalThis.Map<string, Marker>();
  const labelContext = document.createElement('canvas').getContext('2d');
  if (labelContext) labelContext.font = '600 12px system-ui';
  $effect(() => {
    if (!map || !coastReady) return;
    void trafficViewVersion;
    const chart = map;
    const canvas = chart.getContainer().parentElement!.getBoundingClientRect();
    const centerLongitude = chart.getCenter().lng;
    const scale = trafficChartScale(chart);
    const bounds = { left: 4, top: 4, right: canvas.width - 4, bottom: canvas.height - 4 };
    const obstacles = [];
    // Re-evaluate the exclusion zones as a route point moves.
    if (planning) {
      void editor.selected;
      void session.routePreview;
    }
    const controls = chart.getContainer().closest('.chart')?.querySelectorAll(
      '.chart-dock, .maplibregl-ctrl, .map-caption, .measure, .measure-result, .contact, .active-waypoint-flag, .handles .chosen, .handles .affected'
    );
    const clusterElements = Array.from(clusterMarkers.values(), pin => pin.getElement());
    for (const element of [marker?.getElement(), anchorPin?.getElement(), contactLabel?.getElement(), ...clusterElements, ...(controls ?? [])]) {
      if (!element?.isConnected) continue;
      const box = element.getBoundingClientRect();
      if (box.width && box.height) obstacles.push({
        left: box.left - canvas.left - 4, top: box.top - canvas.top - 4,
        right: box.right - canvas.left + 4, bottom: box.bottom - canvas.top + 4,
      });
    }
    const candidates = individualTargets.flatMap(target => {
      const contact = trafficById.get(target.id);
      if (!contact || contact.target.id === selectedContactId) return [];
      const point = chart.project([nearLongitude(target.position[0], centerLongitude), target.position[1]]);
      return [{ contact, point }];
    });
    const measureText = (text:string) => Math.min(204, labelContext?.measureText(text).width ?? text.length * 7);
    let placements = placeTrafficChartLabels(candidates, scale, bounds, obstacles, measureText, trafficUsesRange);
    // A phone's folded forecast can put the colour key over a contact. Prefer
    // alternate placements, but never sacrifice a contact for a weather key.
    if(weather && placements.length){
      void overlay; void weatherPoint; void peeking;
      const panels=chart.getContainer().closest('.chart')?.querySelectorAll('.weather-legend,.probe-card');
      for(const panel of panels??[]){
        const box=panel.getBoundingClientRect();
        obstacles.push({left:box.left-canvas.left-4,top:box.top-canvas.top-4,
          right:box.right-canvas.left+4,bottom:box.bottom-canvas.top+4});
      }
      const alternate=placeTrafficChartLabels(candidates,scale,bounds,obstacles,measureText,trafficUsesRange);
      const ids=new Set(alternate.map(p=>p.contact.target.id));
      if(placements.every(p=>ids.has(p.contact.target.id)))placements=alternate;
    }
    const keeping = new Set(placements.map(placement => placement.contact.target.id));
    for (const [id, caption] of trafficLabels) {
      if (keeping.has(id)) continue;
      caption.remove();
      trafficLabels.delete(id);
    }
    for (const { contact, text, offset } of placements) {
      const target = contact.target;
      let caption = trafficLabels.get(target.id);
      if (!caption) {
        const label = document.createElement('button');
        label.className = 'traffic-chart-label';
        enableInspection(label, target.id);
        caption = new Marker({ element: label });
        trafficLabels.set(target.id, caption);
      }
      const label = caption.getElement();
      label.inert = !canInspect;
      label.setAttribute('aria-label', 'Vessel details for ' + text);
      if (label.textContent !== text) label.textContent = text;
      label.dataset.assessment = contact.assessment;
      caption.setOffset(offset).setLngLat(target.position);
      if (!label.isConnected) caption.addTo(chart);
    }
  });
  const showSwing = $derived(!!watch && !!swingHistory?.size);
  $effect(() => {
    if (!map || !coastReady) return;
    map.getSource<GeoJSONSource>('watch-swing')?.setData(
      showSwing && watch && swingHistory
        ? swingFeatures(swingHistory, watch.position, watch.radius)
        : { type: 'FeatureCollection', features: [] },
    );
  });
  $effect(() => {
    if (!map || !coastReady) return;
    if (watch) anchorPin.setLngLat(watch.position).addTo(map);
    else anchorPin.remove();
    const source = map.getSource<GeoJSONSource>('watch-zone');
    const ring = watch?.customBoundary?.ring ?? (watch?.radius
      ? circle(watch.position, watch.radius, { units: 'meters', steps: 72 }).geometry.coordinates[0]
      : undefined);
    source?.setData(ring
      ? { type: 'Feature', properties: { outside: outsideBy !== undefined },
          geometry: { type: 'Polygon', coordinates: [ring] } }
      : { type: 'FeatureCollection', features: [] });
  });
  $effect(() => {
    if (!map || !marker) return;
    if (!markerPosition) {
      marker.remove();
      return;
    }
    marker
      .setLngLat(markerPosition)
      .setRotation(fresh ? heading ?? 0 : 0)
      .addTo(map);
    // Keep the view steady between session.measurement taps and during camera animations.
    if (session.following && fresh && position && !planning && !session.measuring && !map.isMoving()) {
      // A subpixel GPS update shouldn't clear and reproject the entire particle field.
      if (!weather || map.project(position).dist(map.project(map.getCenter())) >= 1) map.setCenter(position);
    }
  });
</script>

<section
  class="chart"
  data-ready={coastReady}
  data-following={session.following}
  data-camera={trafficViewVersion >= 0 && map ? [map.getCenter().lng,map.getCenter().lat,map.getZoom(),map.getBearing()].join(',') : undefined}
  data-swing-sectors={showSwing ? swingHistory?.size : 0}
  data-satellite-loaded={satelliteLoaded}
  data-visible-strikes={visibleStrikes}
  data-visible-vectors={visibleVectors}
  data-visible-traffic-headings={visibleHeadingVectors}
  data-visible-traffic-endpoints={visibleVectorEndpoints}
  data-visible-traffic-off-scale={visibleOffScaleEndpoints}
  data-chart-contacts={chartTargets.length}
  data-visible-laylines={visibleLaylines}
  data-arrival-boundary={arrivalBoundaryVisible}
  data-visible-route-points={visibleRoutePoints}
  data-saved-leg-visible={savedLegVisible}
  aria-label="Vessel position map"
>
  {#if !coastReady && !error}
    <span class="absolute z-10 pointer-events-none left-1/2 -translate-x-1/2 top-1/4 bg-[#142f34] text-white px-3 py-1 text-xs rounded-md" role="status">Loading chart…</span>
  {/if}
  {#if chartTrafficVisible && chartTargets.length < targets.length}<div class="traffic-render-count tight:text-[10px]! tight:py-0.5! tight:max-w-[48%]! tight:bottom-[34px]!">
    AIS <span class="tight:hidden">chart · </span>{chartTargets.length} of {targets.length}<span class="tight:hidden">{' '}contacts</span>
  </div>{/if}
  <div hidden>
    <div
      bind:this={anchorSymbol}
      class="anchor-pin"
      aria-label="Anchor position"
    >
      <Anchor size={19} />
      {#if outsideBy !== undefined}
        <span class="watch-excess">{outsideBy.toFixed(1)} m outside</span>
      {/if}
    </div>
  </div>
  <div class="canvas">
    <div class="absolute! inset-0 [&_.maplibregl-ctrl-group]:rounded-2xl! [&_.maplibregl-ctrl-group]:overflow-hidden [&_.maplibregl-ctrl-group]:shadow-(--lift)!"
      bind:this={host}></div>
    {#if map && weather && session.flashes.active}
      <FlashLayer {map} feed={session.flashes} live={session.lightningCursor===undefined}/>
    {/if}
    {#if map && coastReady && !weather && !overlay && !comparison && !details.length && (!selected || selected.url.includes('/chart-tiles/colon/'))}
      <ChartGrid {map}/>
    {/if}
    {#if sailChart && position && fresh && !session.measuring && !comparison && !inspectorOpen && selected?.url !== onlineImagery.url}
      <output class="position" aria-label="Vessel position" aria-live="off">{formatPosition(position)}</output>
    {/if}
  </div>
  {#if map && coastReady && reviewPoints?.length && session.routeProbe && !session.measuring && !chooser && !inspected}
    <RouteProbe {map} probe={session.routeProbe} />
  {/if}
  {#if map && weatherPoint && !session.measuring}
    <WeatherPicker {map} samples={forecastSummaryVisible ? session.weatherSamples : undefined} point={weatherPoint} {overlay} {onpick}/>
  {/if}
  {#if inspectorOpen && contact}
    <ContactCard {contact} close={closeContact}
      watching={watched.some(entry => entry.id === inspected)}
      toggleWatch={() => { if (contact) ontogglewatch(contact.target); }}
      fit={fitContact}
      inspect={() => { if (inspected) onselect(inspected); closeContact(); }}/>
  {/if}
  {#if oncontextaction}
    <ChartActions bind:this={actions} own={fresh ? position : undefined} append={editor.points.length > 0 && !editor.busy}
      onaction={(action, point) => {
        session.resetMeasure(action === 'Measure from here');
        if (session.measuring) session.placeEndpoint(point);
        else oncontextaction?.(action, point);
      }}/>
  {/if}
  <div
    class="ownship"
    class:stale={!fresh}
    bind:this={symbol}
    role="img"
    aria-label={fresh ? 'Vessel position' : 'Last known position'}
  >
    {#if fresh}<Navigation2 size={32} fill="currentColor" />{:else}<Crosshair size={28} />{/if}
  </div>
  <Popover.Root bind:open={chooser}>
  {#snippet children()}
    {#snippet chartOptions()}
      <Popover.Trigger disabled={comparison}>
        {#snippet child({props})}
          <button {...props} class="chart-source" title="Chart layers">
            <Layers size={20} />
            <span class="source-description">
              <b>{selected?.name ?? 'Position plot'}</b>
              <small>{selected?.url === onlineImagery.url ? 'Online · Esri and contributors' : waterBase ? 'Online · Open Waters Seamap' : selected ? 'Signal K · Local raster chart' : 'Natural Earth · General coastline'}</small>
            </span>
            <span class="visually-hidden">Chart sources</span>
          </button>
        {/snippet}
      </Popover.Trigger>
    {/snippet}
      <ChartSources charts={bases} {selected} {catalogueStatus} choose={selectChart}
        {vectors} {enabled} {marks} {toggleOverlay} {layerError} {vectorReady} {loadingWaters}
        onCloseAutoFocus={event => {
          event.preventDefault();
          // The rail and compact dock swap triggers, but not the open menu.
          void tick().then(() => host?.closest('.chart')
            ?.querySelector<HTMLButtonElement>('.chart-source')
            ?.focus({ preventScroll: true }));
        }}>
        {#if oncontextaction && !comparison && !weather}
          <button class="layer-split" disabled={!catalogueReady} onclick={()=>{chooser=false;onsplit(true)}}><Columns2 size={17}/>Split chart</button>
        {/if}
        {#if weather}
          <button class="flex w-full items-center min-h-11 border-0 bg-transparent text-inherit gap-2" onclick={()=>{chooser=false;session.resetMeasure(true)}}><Ruler size={18}/>Measure distance and bearing</button>
        {/if}
        <label>
          <MoveUpRight size={17}/><input type="checkbox" bind:checked={prediction} /> 6-minute course predictor
        </label>
        {#if !weather}
          <label>
            <Radar size={17}/><input type="checkbox" checked={chartTrafficEnabled}
              onchange={event => setChartTraffic(event.currentTarget.checked)} /> AIS contacts on chart
          </label>
          {#if routeLayer}
            <label><Route size={17}/><input type="checkbox" bind:checked={session.showSaved} /> Saved routes</label>
          {/if}
          <label><CircleDot size={17}/><input type="checkbox" bind:checked={rangeRingsEnabled} /> AIS range rings</label>
        {/if}
        {#each observations as tiles (tiles.id)}
          <label>
            {#if tiles.kind === 'Lightning'}<CloudLightning size={17}/>{:else}<CloudRain size={17}/>{/if}
            <input type="checkbox" value={tiles.id} bind:group={enabledObservations} disabled={!showObservations} />
            {tiles.kind} · {tiles.name}
          </label>
        {/each}
        {#if observations.length && !showObservations}<small>Observation tiles are available on the live chart.</small>{/if}
        {#if sailChart}
          <label>
            <Sailboat size={17}/><input type="checkbox" bind:checked={showLaylines} /> Upwind laylines
          </label>
          {#if showLaylines}
            <label>
              Target wind angle (°)<input
                class="w-20 min-h-11 ml-auto rounded-lg border border-solid border-current/30 bg-transparent text-inherit text-center text-base font-(family-name:--font-num)"
                type="number"
                min="1"
                max="89"
                bind:value={tackAngle}
              />
            </label>
            <small role="status">{laylineStatus}</small>
          {/if}
        {/if}
      </ChartSources>
  {#if session.measuring && !secondary}
    <MeasureBar {session} {fresh} {speed} />
  {:else}

  <div class="map-caption" class:weather class:planning class:comparison class:peekable={canPeek} class:switchable={!!oncontextaction && !comparison}>
    {@render chartOptions()}
    {@render panelControl?.()}
    {#if !chartTrafficEnabled && !weather}<small>AIS hidden</small>{/if}
    {#if canPeek}
      <button class="peek-toggle" aria-label={peeking?'Restore forecast':'Peek at chart'} aria-pressed={peeking} onclick={()=>hiddenField=peeking?undefined:overlay?.field}>
        {#if peeking}<Eye size={19}/>{:else}<EyeOff size={19}/>{/if}
      </button>
    {/if}
    {#if forecastNote && !chooser && !radarActive && !session.measuring && !session.flashes.active}
      <span class="forecast-tip">{forecastNote}</span>
    {/if}
    {#if weather && (radarActive || session.flashes.active)}
      <button aria-label="Show observation region" title="Show observation region" class="inline-flex align-middle min-h-11 gap-1 items-center px-2 border-0 bg-transparent text-[#085a96]! [.night_&]:text-(--mint)! text-sm!" onclick={()=>{if(map)region(map,1,true)}}><ScanSearch size={18}/>Region</button>
    {/if}
    {#if comparison}
      <button class="exit-compare" onclick={()=>onsplit(false)}>Single chart</button>
    {/if}
    {#if showSwing}<small class="swing-legend">Observed swing</small>{/if}
    {#if ringCenter}<small class="observation-caption">AIS range rings · {rangeRadii.join(' / ')} nm</small>{/if}
    {#each visibleObservations as tiles (tiles.id)}
      <small class="observation-caption" class:duplicate={tiles.id.startsWith('scan-') && !failedObservations.includes(tiles.id)} role={failedObservations.includes(tiles.id) ? 'status' : undefined}>
        {observationLabel(tiles)}
      </small>
    {/each}
    {#if !fresh && lastFix}
      <small class="fix-age">Last fix {Math.max(0, Math.floor((now - lastFix.time) / 1000))} s ago</small>
    {/if}
  </div>
  {/if}
  {/snippet}
  </Popover.Root>
  {#if browseTracks && replay.length > 1}
    <div class="field-legend track-legend" aria-label="Track speed legend">
      <strong>Recorded SOG · kn</strong>
      <div>
        {#each speedBands as band}<span>
            <i style:background={band.colour}></i>{band.label}
          </span>{/each}
      </div>
    </div>
  {/if}
  {#if overlay || fieldMenu}
    <div class="field-legend weather-legend" class:compact={forecastSummaryVisible} aria-label={overlay ? 'Weather field legend' : 'Weather layer selection'}>
      {#if fieldMenu && fieldMenu.options.length > 0}
        <LayerMenu label="Map layer" field={fieldMenu.field} options={fieldMenu.options} choose={onfield} observe={fieldMenu.observe}/>
      {:else if overlay}
        <strong>{overlay.field === 'radar' ? 'Observed radar' : fieldNames[overlay.field].toLowerCase()} · {fields[overlay.field]}</strong>
      {/if}
      {#if peeking}
        <span class="text-xs font-semibold text-[#ffd892]">Forecast hidden</span>
      {:else if overlay}
        {#if overlay.archivedSource}<small>{overlay.field === 'radar' ? 'Archived radar' : 'Archived forecast'} · {overlay.archivedSource}</small>{/if}
        {#if areaForecast && overlay.forecastCellDegrees}
          <button type="button" class="bg-transparent! text-inherit! border-0! min-h-11! p-0! text-left!" onclick={()=>map && region(map,overlay?.forecastCellDegrees?.[0]??0.5)}>
            <small class="area-note">Area forecast · {overlay.forecastCellDegrees.map(size => Number(size.toPrecision(2))).join(' × ')}° grid</small>
            <span class="text-xs font-semibold text-[#91e6d8]">Show region ↗</span>
          </button>
        {:else}
          <div class="legend-ramp" style:background-image={fieldGradient(overlay.field)} class:wind-scale={overlay.field === 'wind' || overlay.field === 'gust'}></div>
          <div class="legend-limits">
            {#each scaleLabels(overlay.field) as label}<span>{label}</span>{/each}
          </div>
        {/if}
        <small>
          {overlay.field === 'radar' ? 'Observed' : 'Valid'} · {weatherTime(overlay.valid)}{overlay.cached ? ' · Cached frame' : ''}
        </small>
        {#if overlay.field !== 'radar'}
          {@const issueTime = weatherTime(overlay.run)}
          <small class:downloadTime={overlay.retrieved && !overlay.stale}>
            {overlay.retrieved ? 'Fetched · ' + weatherTime(overlay.retrieved) : issueTime ? 'Issued · ' + issueTime : 'Issue time unknown'}{overlay.stale ? ' · Stale run' : ''}
          </small>
        {/if}
      {:else if fieldMenu}
        <small role="status">{fieldMenu.status}</small>
      {/if}
    </div>
  {/if}
  {#if online || details.length || selected?.url === onlineImagery.url}
    <small class="imagery-credit">
      {#if online}© Open Waters Seamap · © OpenStreetMap contributors{waterBase ? ' · VersaTiles' : ''} ·{/if}
      {#if selected?.url === onlineImagery.url} Esri World Imagery · Esri and contributors{/if}
      {#if details.length} Chartforge · Experimental ·{/if}
      {#if online || details.length} Not for navigation{/if}
    </small>
  {/if}
  {#if satelliteError}<p class="map-error" role="alert">
      Satellite tile unavailable
    </p>{/if}
  {#if loadingWaters && !chooser}<p class="map-error" role="status">Loading Open Waters…</p>{/if}
  {#if error || layerError || coastMissing}<p class="map-error" role="alert">{error || layerError || 'Coastline unavailable'}</p>{/if}
  {#if !weather || session.measuring}
  <button
    class="measure min-h-11!"
    aria-pressed={session.measuring}
    aria-label="Measure distance and bearing"
    onclick={() => {
      chooser = false;
      session.resetMeasure(!session.measuring);
    }}
  >
    <Ruler size={20}/><span class="visually-hidden">Measure</span>
  </button>
  {/if}
  {#if map && flagRoutes.length && !inspected && !chooser}
    <RoutePins {map} choices={previewRoute ? saved : flagRoutes} choose={previewSaved} compact
      selecting={() => { pick = undefined; }} />
  {/if}
  {#if map && (pick || previewRoute) && !inspected && !chooser}
    <ChartReadout {map} {pick} route={previewRoute} close={() => dismissPick()} open={openPreview}
      raster={!!selected && !waterBase}/>
  {/if}
  {#if map && planning && !session.measuring && !editor.busy}
    <ChartHandles {map} route selected={editor.selected} points={session.routePreview ?? editor.points} marks={snapMarks.map(m=>m.position)}
      onpreview={pts=>session.routePreview=pts}
      oncommit={(pts,i)=>{editor.replace(pts);editor.selected=i;editor.operation='append'}}
      onaction={(action,i)=>{
        if(action==='delete') editor.removePoint(i);
        else {editor.selected=i;editor.operation=action}
      }}
      onselect={i=>{editor.selected=i;editor.operation='append'}}/>
    {#if session.routeSearch.length}
      <RoutePins {map} choices={session.routeSearch} choose={onroutepick}/>
    {/if}
  {/if}
  {#if map && session.measuring && measuringPoints.length === 2}
    <ChartHandles {map} points={measuringPoints} marks={[...snapMarks.map(m=>m.position),...(course?.points??[])]}
      onpreview={pts=>session.preview=pts}
      oncommit={(pts,i)=>{session.measurement=pts;if(!i)session.fromBoat=false;session.movingEndpoint=undefined}}
      onselect={i=>session.movingEndpoint=i?'end':'start'}/>
  {/if}
  <button
    class="center"
    onclick={recenter}
    disabled={!map || !markerPosition}
    aria-label={centerLabel}
    title={centerLabel}
  >
    <Crosshair size={20} />
  </button>
</section>

<style>
  .position {position:absolute;bottom:9px;left:50%;transform:translateX(-50%);white-space:nowrap;pointer-events:none;
    color:var(--text);background:color-mix(in srgb,var(--paper) 88%,transparent);padding:4px 8px;border-radius:5px;font:600 11px var(--font-ui)}
  @container helm-chart (width < 366px) or (height < 250px) { .position{display:none} }
  @container helm-chart (width < 750px) {
    .weather-legend.compact small:not(.area-note){display:none}
    .weather-legend.compact {font:500 11px var(--font-ui)}
    .weather-legend.compact strong{font-size:11px;text-transform:none}
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }


  @container helm-chart (max-height: 275px) and (max-width: 540px) {
    .weather-legend {padding:5px 8px;bottom:32px}
    .weather-legend .downloadTime {display:none}
  }
  @media(max-width:540px), (max-height:500px) {
    :is(.planning,.weather) .chart-source .source-description {
      position:absolute;
      width:1px;
      height:1px;
      overflow:hidden;
      clip-path:inset(50%);
    }
    :is(.planning,.weather) .chart-source {min-width:44px;justify-content:center}
  }

  .weather .duplicate {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .weather .peek-toggle {display:grid;place-items:center;width:44px;padding:0}
  .weather:has([aria-label="Show observation region"]) {display:flex;align-items:center;flex-wrap:wrap;max-width:205px}
  .weather:has([aria-label="Show observation region"]) small {flex-basis:100%}
  .peekable {display:flex;align-items:center;flex-wrap:wrap}
  .peekable > small {flex-basis:100%}
  .peek-toggle {background:#0e353d;color:#e5f8f6;border:0;min-height:44px;padding:0 12px;border-radius:6px;margin:3px;font-weight:600;font-size:13px}
  .peek-toggle[aria-pressed=true] {background:#fac677;color:#092430}
  @container helm-chart (max-width:480px) {
    .peekable .source-description {display:none}
    .peekable .chart-source {min-width:44px}
  }
  .comparison {display:flex;align-items:center}
  .comparison .chart-source {min-width:0;pointer-events:none}
  .comparison .source-description {max-width:18vw;overflow:hidden;white-space:nowrap}
  .comparison .source-description small {display:none}
  .exit-compare {min-height:44px;color:inherit;background:transparent;border:0}
  .forecast-tip {
    font: 600 11px var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    padding: 2px 9px;
    border-left: 1px solid #80969766;
    pointer-events: none;
  }
  .switchable {display:flex;align-items:center;flex-wrap:wrap}
  .switchable > small, .comparison > small {flex-basis:100%}
  .map-caption.comparison {flex-wrap:wrap}
  .imagery-credit {
    position:absolute;bottom:2px;left:84px;right:60px;margin:auto;
    font-size:10px;color:var(--text);background:color-mix(in srgb,var(--paper) 92%,transparent);
    padding:2px 4px;pointer-events:none;width:fit-content;max-width:calc(100% - 144px);
    text-align:center;line-height:1.15;border-radius:3px;
  }
  .chart:has(.imagery-credit) .position {bottom:42px}
  .chart:has(:global(.pick-bar)) .position {display:none}
  .chart:has(:global(.pick-bar)) .imagery-credit {bottom:min(76px,calc(18dvh + 12px))}
  .chart:has(:global(.pick-bar)) :global(.maplibregl-ctrl-bottom-left) {bottom:min(70px,calc(18dvh + 8px))}
  .chart:has(:global(.pick-bar)) .traffic-render-count {bottom:min(108px,calc(18dvh + 46px))!important}
  :global(.helm:has(.helm-menu[data-state=open])) .chart :global(.pick-bar){display:none}
  .switchable .chart-source {min-width:44px; padding: 8px 10px}
  .switchable .source-description {max-width:165px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  @media(max-width:1050px) {
    .switchable .source-description {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  }
</style>
