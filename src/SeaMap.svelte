<script lang="ts">
  import ContactCard from './ContactCard.svelte';
  import RoutePins from './RoutePins.svelte';
  import ChartHandles from './ChartHandles.svelte';
  import ChartActions, { type ChartAction } from './ChartActions.svelte';
  import { installChartLayers } from './chart-layers';
  import { nearLongitude, formatPosition, formatLeg, projectCourse, upwindLaylines } from './navigation';
  import { drawWeatherArrows } from './weather-arrows';
  import { drawWeatherFlow } from './weather-flow';
  import { WeatherCoast, type CoastGeometry } from './weather-coast';
  import { onMount, tick, untrack } from 'svelte';
  import {
    Map,
    Marker,
    Popup,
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
  import { onlineImagery, chartPair, discoverCharts, type ObservationTiles, type RasterChart } from './charts';
  import { Anchor, Crosshair, Layers, Navigation2 } from '@lucide/svelte';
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
    anchorMode,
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
    availableFields,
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
    selectedContactId,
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
    vectorMinutes: number;
    showRoute: boolean;
    showWaypoints: boolean;
    now: number;
    onselect: (id: string) => void;
    watch: Watch | null;
    outsideBy?: number;
    swingHistory?: SwingHistory;
    anchorMode: boolean;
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
    availableFields?: Field[];
    onfield: (field: Field) => void;
    showObservations: boolean;
    oncoast: (coast: WeatherCoast) => void;
    weatherPoint?: Point;
    onpick: (p: Point) => void;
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
  function resetMeasure() {
    session.fromBoat=false;
    session.preview=undefined;
    session.measurement = [];
    session.movingEndpoint = undefined;
  }
  function placeEndpoint(point: Point) {
    if(session.movingEndpoint==='start'||(!session.movingEndpoint&&session.measurement.length===2)) session.fromBoat=false;
    if (session.movingEndpoint === 'start') session.measurement = [point, session.measurement[1]];
    else if (session.movingEndpoint === 'end' || session.measurement.length === 1)
      session.measurement = [session.measurement[0], point];
    else session.measurement = [point];
    session.movingEndpoint = undefined;
  }
  const measured = $derived(
    measuringPoints.length === 2 ? leg(measuringPoints[0], measuringPoints[1]) : null,
  );
  let coastReady = $state(false);
  let arrivalBoundaryVisible = $state(false);
  let visibleStrikes = $state(0);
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
  const saved = $derived(routeLayer && session.showSaved && !session.measuring
    ? session.savedRoutes : []);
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
  let inspected = $state<string>();
  const canInspect = $derived(!planning && !weather && !session.measuring && !browseTracks && !onmarkpick && chartTrafficEnabled);
  const contact = $derived(inspected ? trafficById.get(inspected) : undefined);
  $effect(() => { if (!canInspect || !contact) inspected = undefined; });
  function enableInspection(button: HTMLButtonElement, id: string) {
    // Keep MapLibre's double-tap zoom and drag gestures off the contact.
    for (const type of ['mousedown','touchstart','dblclick']) {
      button.addEventListener(type, event => event.stopPropagation());
    }
    button.onclick = event => {
      event.stopPropagation();
      if (canInspect) inspected = id;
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
    const canvas = chart.getCanvas();
    const x = canvas.clientWidth / 2, y = canvas.clientHeight / 2;
    return leg(chart.unproject([x - 50, y]).toArray(), chart.unproject([x + 50, y]).toArray()).nm;
  }
  const trafficClusters = $derived.by(() => {
    void trafficViewVersion;
    if (!map || !coastReady || trafficChartScale(map) <= 3) return [];
    const chart = map;
    const canvas = chart.getCanvas();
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
    if(!map || !weather || secondary)return;
    const b=map.getBounds();
    session.viewport=[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()];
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
    if (!showObservations) return [];
    const active = observations.filter(entry => enabledObservations.includes(entry.id));
    if (radarActive) active.push(
      {id:'public-coverage',kind:'Radar',name:'Dark shading = no coverage',url:'https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png',maxzoom:7},
      ...session.scans.map((frame,i)=>({id:'scan-'+i,kind:'Radar' as const,name:'RainViewer',url:frame.url,maxzoom:7}))
    );
    return active;
  });
  const visibleObservations = $derived(tileLayers.filter(t=>!t.id.startsWith('scan-') || t.id==='scan-'+session.scanIndex));
  const observationSource = (id: string) => 'observed-tiles-' + id;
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
  let chooser = $state(false);
  let catalogueStatus = $state('Loading local charts');
  let satelliteError = $state(false);
  let satelliteLoaded = $state(false);
  $effect(()=>{
    if(map && coastReady && overlay?.vectors) return drawWeatherArrows(map,overlay.vectors);
  });
  $effect(() => {
    if (map && coastReady && overlay?.windFlow && !areaForecast) {
      return drawWeatherFlow(map, overlay.field === 'current', overlay.windFlow.layer, overlay.windFlow.grid, overlay.windFlow.isLand);
    }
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
  let catalogueReady = $state(false);
  const pair = $derived(chartPair(charts));
  const preferenceKey = 'paloma-chart:' + location.pathname;
  function selectChart(chart?: RasterChart, remember = true) {
    if (remember) {
      if(comparison) onsplit(false);
      try { localStorage.setItem(preferenceKey, chart?.id ?? ''); } catch {}
    }
    if (!map) return;
    if (map.getLayer('local-chart')) map.removeLayer('local-chart');
    if (map.getSource('local-chart')) map.removeSource('local-chart');
    selected = chart;
    chooser = false;
    error = '';
    if (chart) {
      map.addSource('local-chart', {
        type: 'raster',
        tiles: [chart.url],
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
        },
        ['satellite', 'weather', 'isobars', 'watch-fill'].find((id) =>
          map?.getLayer(id),
        ),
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
  export function centerOnPoint(point: Point) {
    if (!map) return;
    session.following = false;
    map.jumpTo({ center: point });
  }
  export function recenter() {
    if (!markerPosition || !map) return;
    session.following = true;
    map.jumpTo({ center: markerPosition });
  }
  onMount(() => {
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
        host.dataset.view = [chart.getCenter().lng,chart.getCenter().lat,chart.getZoom(),chart.getBearing()].map(v=>v.toFixed(6)).join(',');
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
          if (event.key === 'Escape') {
            session.measuring = false;
            resetMeasure();
          } else if (event.key === 'Enter' || event.key === ' ') {
            const center = chart.getCenter().wrap();
            placeEndpoint([center.lng, center.lat]);
          } else return;
          event.preventDefault();
        },
        { signal: abort.signal },
      );
      const canvas = chart.getCanvas();
      const options = { signal: abort.signal };
      let timer: ReturnType<typeof setTimeout>;
      let touch: PointerEvent | undefined;
      function cancelHold() { clearTimeout(timer); touch = undefined; }
      function inspect(x: number, y: number) {
        cancelHold();
        if (!actions) return;
        const box = canvas.getBoundingClientRect();
        const p = chart.unproject([x-box.left,y-box.top]).wrap();
        void actions.show([p.lng,p.lat],x,y);
      }
      canvas.addEventListener('contextmenu', event => {
        if (!actions) return;
        event.preventDefault();
        inspect(event.clientX,event.clientY);
      }, options);
      canvas.addEventListener('pointerdown', event => {
        cancelHold();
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
        if (inspected) { inspected = undefined; return; }
        if (document.querySelector('dialog[open]')) return;
        if (onmarkpick) {
          onmarkpick([event.lngLat.wrap().lng, event.lngLat.lat]);
          return;
        }
        if (session.measuring) {
          const p: Point = [event.lngLat.wrap().lng, event.lngLat.lat];
          placeEndpoint(p);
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
          if (nearest) onroutepick(nearest);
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
      chart.on('load', async () => {
        try {
          const topology = await (
            await fetch(coastline, { signal: abort.signal })
          ).json();
          if (abort.signal.aborted) return;
          const coast = feature(topology, topology.objects.land) as CoastGeometry;
          chart.addSource('coast', {
            type: 'geojson',
            data: coast,
          });
          oncoast(new WeatherCoast(coast));
          chart.addLayer({
            id: 'land',
            type: 'fill',
            source: 'coast',
            paint: { 'fill-color': '#f1ede0', 'fill-outline-color': '#968f7d' },
          });
          installChartLayers(chart);
          chart.once('idle', () => (coastReady = true));
          try {
            const available = await discoverCharts(abort.signal);
            if (abort.signal.aborted) return;
            charts = available.charts;
            observations = available.observations;
            catalogueStatus = charts.length
              ? 'Local raster charts'
              : 'No local raster charts';
            let saved: string | null = null;
            try { saved = localStorage.getItem(preferenceKey); } catch {}
            if (saved !== '') {
              const last = [...charts, pair.satellite].find(c => c.id === saved);
              selectChart(last ?? pair.sonar ?? (charts.length === 1 && charts[0].url !== onlineImagery.url ? charts[0] : undefined), false);
              if (saved && !last) error = 'Saved chart unavailable · choose a chart';
            }
          } catch {
            if (!abort.signal.aborted)
              catalogueStatus = 'Chart catalogue unavailable';
          } finally { catalogueReady = true; }
        } catch {
          if (!abort.signal.aborted) error = 'Coastline unavailable';
        }
      });
      return () => {
        abort.abort();
        detach();
        chart.remove();
      };
    } catch {
      error = 'Map renderer unavailable';
    }
  });
  const routing = $derived(planning || reviewPoints !== undefined);
  $effect(() => {
    if (!map || !coastReady || !routing || secondary) return;
    const chart = map;
    const previous = {
      center: chart.getCenter(),
      zoom: chart.getZoom(),
      bearing: chart.getBearing(),
      pitch: chart.getPitch(),
    };
    const followedBoat = session.following;
    return () => {
      session.following = followedBoat;
      chart.jumpTo(previous);
    };
  });
  $effect(() => {
    if (map && coastReady && reviewPoints?.length) frameTrack(map, reviewPoints);
  });
  $effect(() => {
    if (!map || !coastReady) return;
    if (!planning || !editor.loadedPoints.length) return;
    frameTrack(map, editor.loadedPoints, labelPadding(map));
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
    if (map && editor.points.length) frameTrack(map, editor.points, labelPadding(map));
  }
  function labelPadding(chart: Map): PaddingOptions {
    const canvas = chart.getCanvas();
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
    const pin = new Marker({ element: label, anchor: 'bottom', offset: [0, -9] })
      .setLngLat(next).addTo(map);
    return () => pin.remove();
  });
  let framedTrip: number | undefined;
  $effect(() => {
    if (!map || !coastReady) return;
    const trip = browseTracks ? replay : [];
    map
      .getSource<GeoJSONSource>('saved-track')
      ?.setData(savedTrackFeatures(trip));
    const start = trip[0]?.time;
    if (start !== undefined && start !== framedTrip) {
      frameTrack(
        map,
        trip.map((point) => point.position),
        labelPadding(map),
      );
    }
    framedTrip = start;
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
  $effect(() => {
    if (!map || !coastReady) return;
    for (const id of ['weather', 'isobars'] as const) {
      const image = id === 'weather' ? (areaForecast ? undefined : overlay) : overlay?.pressure;
      if (!image || !overlay) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
        continue;
      }
      const source = map.getSource<import('maplibre-gl').ImageSource>(id);
      if (source)
        source.updateImage({ url: image.image, coordinates: image.corners });
      else {
        map.addSource(id, {
          type: 'image',
          url: image.image,
          coordinates: image.corners,
        });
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
      map.setPaintProperty(
        id,
        'raster-opacity',
        image.opacity,
      );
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
      position && fresh && prediction && !anchorMode && !planning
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
    if (!map || !coastReady || !planning || !showWaypoints) return;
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
    const pin = new Marker({ element: label, anchor: 'bottom', offset: [0, -10] })
      .setLngLat(point).addTo(map);
    return () => pin.remove();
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
    if (!map || !weatherPoint) return;
    const element = document.createElement('div');
    element.className = 'weather-point';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', 'Picked weather point');
    const pin = new Marker({ element }).setLngLat(weatherPoint).addTo(map);
    return () => pin.remove();
  });
  $effect(() => {
    const reading = overlay?.pointReading;
    if (!map || !weatherPoint || !reading) return;
    const popup = new Popup({
      className: 'weather-point-reading',
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      offset: 15,
    }).setLngLat(weatherPoint).setText(reading).addTo(map);
    popup.getElement().setAttribute('aria-hidden', 'true');
    return () => popup.remove();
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
    const canvas = chart.getCanvas();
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
    const canvas = chart.getCanvas();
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
    if (!target) {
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
    const canvas = chart.getCanvas().getBoundingClientRect();
    const centerLongitude = chart.getCenter().lng;
    const scale = trafficChartScale(chart);
    const bounds = { left: 4, top: 4, right: canvas.width - 4, bottom: canvas.height - 4 };
    const obstacles = [];
    const controls = chart.getContainer().parentElement?.querySelectorAll('.maplibregl-ctrl, .map-caption, .source-list, .measure, .measure-result');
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
    const placements = placeTrafficChartLabels(candidates, scale, bounds, obstacles,
      text => Math.min(204, labelContext?.measureText(text).width ?? text.length * 7), trafficUsesRange);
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
      label.setAttribute('aria-label', 'Vessel details for ' + target.name);
      if (label.textContent !== text) label.textContent = text;
      label.dataset.assessment = contact.assessment;
      caption.setOffset(offset).setLngLat(target.position);
      if (!label.isConnected) caption.addTo(chart);
    }
  });
  const showSwing = $derived(anchorMode && !!watch && !!swingHistory?.size);
  $effect(() => {
    if (!map || !coastReady) return;
    map.getSource<GeoJSONSource>('watch-swing')?.setData(
      showSwing && watch && swingHistory
        ? swingFeatures(swingHistory, watch.position, watch.radius)
        : { type: 'FeatureCollection', features: [] },
    );
  });
  let focusedId = '';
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
    if (watch && anchorMode && ring && focusedId !== watch.id) {
      session.following = false;
      const bounds = new LngLatBounds(watch.position, watch.position);
      for (const [lon, lat] of ring) {
        const offset = ((lon - watch.position[0] + 540) % 360) - 180;
        bounds.extend([watch.position[0] + offset, lat]);
      }
      map.fitBounds(bounds, { padding: 65, maxZoom: 18, duration: 0 });
      focusedId = watch.id;
    }
    if (!anchorMode || !watch) focusedId = '';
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
    if (session.following && fresh && position && !planning && !session.measuring && !map.isMoving())
      map.setCenter(position);
  });
</script>

<section
  class="chart"
  data-ready={coastReady}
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
  aria-label="Vessel position map"
>
  {#if chartTrafficVisible && chartTargets.length < targets.length}<div class="traffic-render-count">
    AIS chart · {chartTargets.length} of {targets.length} contacts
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
  <div class="canvas" bind:this={host}></div>
  {#if canInspect && contact}
    <ContactCard {contact} close={() => inspected=undefined}
      inspect={() => { if (inspected) onselect(inspected); inspected=undefined; }}/>
  {/if}
  {#if oncontextaction}
    <ChartActions bind:this={actions} own={fresh ? position : undefined} append={editor.points.length > 0 && !editor.busy}
      onaction={(action, point) => {
        resetMeasure();
        session.measuring = action === 'Measure from here';
        if (session.measuring) placeEndpoint(point);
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
  <div class="map-caption" class:weather class:planning class:comparison class:switchable={!!oncontextaction && !comparison && !chooser}>
    <button disabled={comparison}
      class="chart-source"
      aria-expanded={chooser}
      onclick={() => (chooser = !chooser)}
    >
      <Layers size={20} />
      <span class="source-description">
        <b>{selected?.name ?? 'Position plot'}</b>
        <small>{selected?.url === onlineImagery.url ? 'Online · Esri and contributors' : selected ? 'Signal K · Local raster chart' : 'Natural Earth · General coastline'}</small>
      </span>
      <span class="visually-hidden">Chart sources</span>
    </button>
    {#if comparison}
      <button class="exit-compare" onclick={()=>onsplit(false)}>Single chart</button>
    {:else if oncontextaction && !chooser}
      <div class="chart-switch">
        <button disabled={!catalogueReady} aria-pressed={selected?.id === pair.base?.id} onclick={() => selectChart(pair.base)}>{pair.sonar ? 'Sonar' : 'Chart'}</button>
        <button disabled={!catalogueReady} title="Online satellite imagery" aria-pressed={selected?.id === pair.satellite.id} onclick={() => selectChart(pair.satellite)}>Satellite</button>
        <button disabled={!catalogueReady} onclick={()=>onsplit(true)}>Split</button>
      </div>
    {/if}
    {#if showSwing}<small class="swing-legend">Observed swing</small>{/if}
    {#if ringCenter}<small class="observation-caption">AIS range rings · {rangeRadii.join(' / ')} nm</small>{/if}
    {#each visibleObservations as tiles (tiles.id)}
      <small class="observation-caption" class:duplicate={tiles.id.startsWith('scan-') && !failedObservations.includes(tiles.id)} role={failedObservations.includes(tiles.id) ? 'status' : undefined}>
        {tiles.name}{failedObservations.includes(tiles.id) ? ' · Some tiles unavailable' : tiles.id==='public-coverage' ? '' : ' · ' + (tiles.id.startsWith('scan-') && recentRadar ? (recentRadar.historical?'Past scan · ':'')+weatherTime(recentRadar.time) : 'Observation time unavailable')}
      </small>
    {/each}
    {#if !fresh && lastFix}
      <small class="fix-age">Last fix {Math.max(0, Math.floor((now - lastFix.time) / 1000))} s ago</small>
    {/if}
    {#if chooser}
      <div class="source-list">
        <small>{catalogueStatus}</small>
        <label>
          <input type="checkbox" bind:checked={prediction} /> 6-minute course predictor
        </label>
        {#if !weather}
          <label>
            <input type="checkbox" checked={chartTrafficEnabled}
              onchange={event => setChartTraffic(event.currentTarget.checked)} /> AIS contacts on chart
          </label>
          {#if routeLayer}
            <label><input type="checkbox" bind:checked={session.showSaved} /> Saved routes</label>
          {/if}
          <label><input type="checkbox" bind:checked={rangeRingsEnabled} /> AIS range rings</label>
        {/if}
        {#each observations as tiles (tiles.id)}
          <label>
            <input type="checkbox" value={tiles.id} bind:group={enabledObservations} disabled={!showObservations} />
            {tiles.kind} · {tiles.name}
          </label>
        {/each}
        {#if observations.length && !showObservations}<small>Observation tiles are available on the live chart.</small>{/if}
        {#if sailChart}
          <label>
            <input type="checkbox" bind:checked={showLaylines} /> Upwind laylines
          </label>
          {#if showLaylines}
            <label>
              Target wind angle (°)<input
                class="tack-angle"
                type="number"
                min="1"
                max="89"
                bind:value={tackAngle}
              />
            </label>
            <small role="status">{laylineStatus}</small>
          {/if}
        {/if}
        {#each charts as chart}
          <button
            aria-pressed={selected?.url === chart.url}
            onclick={() => selectChart(chart)}
          >
            {chart.name}
          </button>
        {/each}
        <button aria-pressed={!selected} onclick={() => selectChart()}>
          General coastline
        </button>
        {#if selected?.description}<small>{selected.description}</small>{/if}
      </div>
    {/if}
  </div>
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
  {#if overlay}
    <div class="field-legend weather-legend" aria-label="Weather field legend">
      {#if availableFields && availableFields.length > 1}
        <select aria-label="Map layer" value={overlay.field}
          onchange={event => onfield(event.currentTarget.value as Field)}>
          {#each availableFields as key}
            <option value={key}>{key === 'radar' ? 'Observed radar' : fieldNames[key]} · {fields[key]}</option>
          {/each}
        </select>
      {:else}
        <strong>{overlay.field === 'radar' ? 'Observed radar' : fieldNames[overlay.field].toLowerCase()} · {fields[overlay.field]}</strong>
      {/if}
      {#if overlay.archivedSource}<small>{overlay.field === 'radar' ? 'Archived radar' : 'Archived forecast'} · {overlay.archivedSource}</small>{/if}
      {#if areaForecast && overlay.forecastCellDegrees}
        <small>Area forecast · {overlay.forecastCellDegrees.map(size => Number(size.toPrecision(2))).join(' × ')}° grid</small>
      {:else}
        <div class="legend-ramp" style:background={fieldGradient(overlay.field)}></div>
        <div class="legend-limits">
          {#each scaleLabels(overlay.field) as label}<span>{label}</span>{/each}
        </div>
      {/if}
      <small>
        {overlay.field === 'radar' ? 'Observed' : 'Valid'} · {weatherTime(overlay.valid)}{overlay.cached ? ' · Cached frame' : ''}
      </small>
      {#if overlay.field !== 'radar'}
        {@const issueTime = weatherTime(overlay.run)}
        <small>
          {overlay.retrieved ? 'Fetched · ' + weatherTime(overlay.retrieved) : issueTime ? 'Issued · ' + issueTime : 'Issue time unknown'}{overlay.stale ? ' · Stale run' : ''}
        </small>
      {/if}
    </div>
  {/if}
  {#if selected?.url === onlineImagery.url}
    <small class="imagery-credit">Esri World Imagery · Esri and contributors</small>
  {/if}
  {#if satelliteError}<p class="map-error" role="alert">
      Satellite tile unavailable
    </p>{/if}
  {#if error}<p class="map-error" role="alert">{error}</p>{/if}
  <button
    class="measure"
    aria-pressed={session.measuring}
    aria-label="Measure distance and bearing"
    onclick={() => {
      session.measuring = !session.measuring;
      resetMeasure();
    }}
  >
    Measure
  </button>
  {#if map && saved.length && !inspected && !chooser}
    <RoutePins {map} choices={saved} choose={onroutepick} compact />
  {/if}
  {#if map && planning && !session.measuring && !editor.busy}
    {#if session.routeSearch.length}
      <RoutePins {map} choices={session.routeSearch} choose={onroutepick}/>
    {/if}
    <ChartHandles {map} route points={session.routePreview ?? editor.points} marks={snapMarks.map(m=>m.position)}
      onpreview={pts=>session.routePreview=pts}
      oncommit={(pts,i)=>{editor.replace(pts);editor.selected=i;editor.operation='append'}}
      onaction={(action,i)=>{
        if(action==='delete') editor.removePoint(i);
        else {editor.selected=i;editor.operation=action}
      }}
      onselect={i=>{editor.selected=i;editor.operation='append'}}/>
  {/if}
  {#if map && session.measuring && measuringPoints.length === 2}
    <ChartHandles {map} points={measuringPoints} marks={[...snapMarks.map(m=>m.position),...(course?.points??[])]}
      onpreview={pts=>session.preview=pts}
      oncommit={(pts,i)=>{session.measurement=pts;if(!i)session.fromBoat=false;session.movingEndpoint=undefined}}
      onselect={i=>session.movingEndpoint=i?'end':'start'}/>
  {/if}
  {#if session.measuring}<div class="measure-result">
      <div role="status">
        {session.movingEndpoint
          ? 'Tap new ' + session.movingEndpoint + ' point'
          : measured
            ? formatLeg(measured)
            : session.measurement.length
              ? 'Tap end point'
              : 'Tap start point'}
      </div>
      {#if measured}<small>{Math.round(measured.nm*1852)} m{speed && speed>0.2?' · '+Math.round(measured.nm*1852/speed/60)+' min':''}</small>{/if}
      <div class="measure-actions">
        {#if fresh && position}<button aria-pressed={session.fromBoat} onclick={()=>{
          session.fromBoat=!session.fromBoat;session.movingEndpoint=undefined;
        }}>From boat</button>{:else if session.fromBoat}Fix stale{/if}
        <button onclick={()=>{resetMeasure();session.measuring=false}}>Done</button>
        {#if session.measurement.length}
          {#if measured}
            <button
              aria-pressed={session.movingEndpoint === 'start'}
              onclick={() => (session.movingEndpoint = 'start')}
            >
              Move start
            </button>
            <button
              aria-pressed={session.movingEndpoint === 'end'}
              onclick={() => (session.movingEndpoint = 'end')}
            >
              Move end
            </button>
          {/if}
          <button onclick={resetMeasure}>Reset</button>
        {/if}
      </div>
    </div>{/if}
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


  @media(max-width:540px) {
    .weather .duplicate {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
    :is(.planning,.weather) .chart-source .source-description {
      position:absolute;
      width:1px;
      height:1px;
      overflow:hidden;
      clip-path:inset(50%);
    }
    :is(.planning,.weather) .chart-source {min-width:44px;justify-content:center}
  }

  .comparison {display:flex;align-items:center}
  .comparison .chart-source {min-width:0;pointer-events:none}
  .comparison .source-description {max-width:18vw;overflow:hidden;white-space:nowrap}
  .comparison .source-description small {display:none}
  .exit-compare {min-height:44px;color:inherit;background:transparent;border:0}
  .measure-result {top:8px;right:70px;bottom:auto;z-index:2;padding:6px 10px;font-size:13px;max-width:min(385px,calc(100% - 82px))}
  .measure-result small {display:block}
  .measure-result button[aria-pressed=true]{background:#26685d}
  .switchable {display:flex;align-items:center;flex-wrap:wrap}
  .switchable > small, .comparison > small {flex-basis:100%}
  .map-caption.comparison {flex-wrap:wrap}
  .imagery-credit {position:absolute;bottom:2px;left:50%;transform:translateX(-50%);font-size:10px;color:#15252c;background:#fffd;padding:1px 5px;pointer-events:none;white-space:nowrap}
  .switchable .chart-source {min-width:44px; padding: 8px 10px}
  .switchable .source-description {max-width:165px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .switchable .chart-switch {flex-shrink:0}
  @media(max-width:1050px) {
    .switchable .source-description {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
    .switchable .chart-switch button {font-size:12px;padding:0 6px}
  }
  .chart-switch {display:flex;gap:3px;padding:4px}
  .chart-switch button {background:transparent;color:inherit;min-height:44px;border:none;border-radius:5px;flex:1;padding:0 10px}
  .chart-switch button[aria-pressed=true] {color:white;background:#13665f}
</style>
