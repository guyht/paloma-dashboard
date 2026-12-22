<script lang="ts">
  import { animatedField, forecastAt, windBracket, type WeatherFrame as DisplayFrame } from './wind-interpolation';
  import LightningOverlay from './LightningOverlay.svelte';
  import { cursorUTC } from './timelineScrub';
  import { Toggle } from 'bits-ui';
  import { recentFrame } from './observations';
  import { ListFilter, RotateCw, ClockArrowUp, X } from '@lucide/svelte';
  import LayerMenu, { selectableFields } from './LayerMenu.svelte';
  import { liveEnd } from './glm';
  import { leg } from './routes.svelte';
  import { waveVectors } from './weather-arrows';
  import { publicForecast, forecastArea } from './public-weather';
  import DepartureLens from './DepartureLens.svelte';
  import MarineOutlook from './MarineOutlook.svelte';
  import WeatherReports from './WeatherReports.svelte';
  import WindRose from './WindRose.svelte';
  import { formatPosition } from './navigation';
  import PointReading from './PointReading.svelte';
  import PointForecast from './PointForecast.svelte';
  import { drawIsobars } from './isobars';
  import { onMount, untrack } from 'svelte';
  import { focusForecast, initialForecast } from './forecast-warm';
  import {
    coversForecastTime,
    cellAt,
    weatherTime,
    weatherNumber,
    fields,

    loadManifest,
    refreshPublication,
    loadFrame,
    readyFrame,
    enableFrameReuse,
    fieldImage,
    sample,
    pointDirection,
    nearestFrame,
    frameAt,
    forecastRunsDiffer,
    radarFrameIndex,
    type Field,
    type WeatherDisplay,
    forecastAge,
    forecastCellDegrees,
    forecastHorizon,
    nearestForecastHour,
    staleForecast,
    type Manifest,
    type Grid,
    type Layer,
    type Overlay,
    type ChartImage,
  } from './weather';
  import type { Point } from './traffic';
  import type { WeatherCoast } from './weather-coast';
  let {
    now,
    display,
    onchange,
    point,
    boat,
    coast,
    onresetpoint,
    instant,
    timelineReference,
    onhorizon,
    forecastOpen = $bindable(false),
    report = $bindable(),
    onreport,
    onhour,
    session,
    measuredWind,
    satelliteUnavailable,
    climate,
    onpoints,
    onoverlay,
  }: {
    now: number;
    display: WeatherDisplay;
    onchange: (patch: Partial<WeatherDisplay>) => void;
    instant?: number;
    timelineReference: number;
    forecastOpen?: boolean;
    report: string;
    onreport: () => void;
    onhour: (h:number)=>void;
    session: import('./chart-session.svelte').ChartSession;
    measuredWind?: number;
    satelliteUnavailable?: boolean;
    climate: string;
    onhorizon: (hours: number) => void;
    point?: Point;
    boat?: Point;
    coast?: WeatherCoast;
    onresetpoint?: () => void;
    onpoints: (points: Point[]) => void;
    onoverlay: (overlay: Overlay | null) => void;
  } = $props();
  type Pair = [DisplayFrame, DisplayFrame];
  let frames = $state.raw<Pair>();
  let framePaint = $state.raw<{ pair: Pair; layer: Layer; grid: Grid; valid: string }>();
  let manifest = $state.raw<Manifest>(),
    displayFrame = $state.raw<DisplayFrame>(),
    pressure = $state.raw<ChartImage & { cached?: boolean }>(),
    pressureError = $state(''),
    error = $state('');
  let frameAttempt = $state(0);
  const companions = {
    wind: [
      ['gust', 'Gust'],
      ['wave', 'Wave height'],
      ['precip', 'Precipitation'],
      ['pressure', 'Pressure'],
    ],
    wave: [
      ['wavePeriod', 'Wave period'],
      ['waveDirection', 'Wave direction'],
    ],
    swell: [
      ['swellPeriod', 'Swell period'],
      ['swellDirection', 'Swell direction'],
    ],
  } as const;
  function availableField(source: Manifest | undefined, preferred: Field) {
    return source && !source.layers[preferred] ? (Object.keys(source.layers)[0] as Field | undefined) ?? preferred : preferred;
  }
  const field = $derived(availableField(manifest, display.field));
  const scan = $derived(manifest?.satellite && recentFrame(manifest.satellite, now, manifest.satellite.maxAgeMs));
  const satelliteImage = $derived(scan && manifest?.satellite && display.satellite && !report && instant === undefined
    ? {layer:manifest.satellite, url:scan.url} : undefined);
  export function satelliteFrame() { return satelliteImage; }
  export function lightningLayer() {
    return manifest?.lightning;
  }
  export function buffering() {
    return animate && !!layer && !beyond && !error && !frames;
  }
  export function activeField() {
    return field;
  }
  const layer = $derived(manifest?.layers[field]),
    index = $derived(
      !layer
        ? -1
        : field === 'radar'
          ? instant === undefined
            ? radarFrameIndex(layer, now)
            : -1
          : nearestFrame(layer, instant ?? now),
    ),
    cursorTime = $derived(Math.round(instant ?? now)),
    animate = $derived(animatedField(field)),
    bracket = $derived(animate && layer ? windBracket(layer, cursorTime) : undefined),
    left = $derived(bracket?.[0]),
    right = $derived(bracket?.[1]),
    beyond = $derived(
      !!layer &&
        (field === 'radar'
          ? index < 0
          : animate ? !bracket : !coversForecastTime(layer, instant ?? now)),
    ),
    painted = $derived(!beyond && animate && framePaint?.layer === layer ? framePaint : undefined),
    valid = $derived(animate ? painted?.valid : layer?.frames[index]?.valid),
    waitingForFrame = $derived(!!painted && Date.parse(painted.valid) !== cursorTime),
    // Detail readings and contours retain their own discrete valid time.
    sourceValid = $derived(painted && layer
      ? layer.frames[nearestFrame(layer, Date.parse(painted.valid))].valid : valid);
  // Never sample an old grid with the new feed's dimensions or bounds.
  const grid = $derived(animate ? painted?.grid : !beyond && displayFrame && displayFrame.layer === layer && displayFrame.index === index
    ? displayFrame.grid : undefined);
  const availableHour = $derived(layer && beyond && field !== 'radar' && !coversForecastTime(layer, instant ?? now)
    ? nearestForecastHour(layer, timelineReference, instant ?? now) : undefined);
  const coverageMessage = $derived(
    field !== 'radar' ? 'No forecast for this time' :
      instant === undefined ? 'No recent radar scan' : 'Radar observations are available at Now',
  );
  const available = $derived(selectableFields.filter(key => manifest?.layers[key]));
  export function fieldMenu() {
    if (!manifest || report) return;
    return { field, options: available, status: beyond ? coverageMessage : error || 'Loading layer…', observe };
  }
  const gridDistance = $derived.by(() => {
    if (!point || !layer || field === 'radar') return;
    const cell = cellAt(layer, point);
    if (cell === null || layer.width < 2 || layer.height < 2) return;
    const [west, south, east, north] = layer.bounds;
    const samplePoint: Point = [
      west + (cell % layer.width) * (east - west) / (layer.width - 1),
      north - Math.floor(cell / layer.width) * (north - south) / (layer.height - 1),
    ];
    return leg(point, samplePoint).nm.toFixed(1);
  });
  let dock = $state<HTMLDivElement>();
  let dragStart: number | undefined;
  let dragged = false;
  function showDetails(open: boolean) {
    forecastOpen = open;

    dock?.closest('.time-inspector')?.scrollTo(0, 0);
  }
  function slide(y: number) {
    const start = dragStart;
    dragStart = undefined;
    if (start === undefined || Math.abs(y - start) < 32) return;
    dragged = true;
    showDetails(y < start);
  }
  const issueTime = $derived(weatherTime(layer?.run));
  const age = $derived(forecastAge(layer?.run, now));
  const stale = $derived(
    field !== 'radar' && staleForecast(layer, manifest?.maxAgeMinutes, now),
  );
  const stalePressure = $derived(
    staleForecast(manifest?.layers.pressure, manifest?.maxAgeMinutes, now),
  );
  const windLand = $derived(field === 'wind' && layer ? coast?.mask(layer.bounds).contains : undefined);
  const picked = $derived(
    point && grid && layer && !windLand?.(point) ? sample(layer, grid, point) : null,
  );
  const pickedReading = $derived(picked === null ? '' :
    weatherNumber(picked, fields[field]) + (fields[field] === '°' ? '' : ' ') + fields[field],
  );
  const bearing = $derived(
    point && grid && layer && !windLand?.(point) ? pointDirection(layer, grid, point, field) : null,
  );
  let feedController = new AbortController();
  let refreshingFeed = $state<'boat' | 'public'>();
  let feedUnavailable = $state(false);
  $effect(() => {
    if (manifest) onhorizon(forecastHorizon(manifest.layers, timelineReference));
  });


  function selectField(field:Field) {
    report='';
    showDetails(false);
    onchange({field});
  }
  const online = $derived(session.publicWeather);
  let visible = $state(!document.hidden);
  onMount(()=>{
    function visibility(){ visible=!document.hidden; }
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      document.removeEventListener('visibilitychange',visibility);
      session.flashes.stop();
    };
  });
  const flashEnd=$derived(report==='Lightning' && visible ? session.lightningCursor ?? liveEnd(now) : undefined);
  const flashes=$derived(session.flashes);
  const outside=$derived.by(()=>{
    const bounds=session.viewport;
    if (!bounds) return false;
    const [west,south,east,north]=bounds;
    const longitude=(west+east)/2;
    const latitude=(south+north)/2;
    return Math.abs(latitude)>56 || Math.abs(((longitude+75.2+540)%360)-180)>80;
  });
  $effect(()=>{
    const end=flashEnd, live=session.lightningCursor===undefined, feed=flashes;
    untrack(()=>{
      if (end===undefined) feed.stop();
      else feed.load(end,live);
    });
  });
  function observe(name:string){
    onreport();
    session.lightningCursor=undefined;
    report=name;
    showDetails(name==='Stations');
  }
  const observedTime=$derived(report==='Radar'&&session.radar&&now<session.radar.expires?session.radar.time:undefined);
  const source=$derived(layer?.retrieved?(session.weatherFallback?'Open-Meteo fallback':'Open-Meteo'):'Boat feed');
  let notice = $state('');
  const area = $derived(session.viewport && forecastArea(session.viewport));
  const areaId = $derived(area && [area.step,...area.centre].join('/'));
  const localSource = $derived(session.localWeatherSource);
  let requested = '';
  type RecoveryFrame = DisplayFrame & { field: Field; pair?: [DisplayFrame, DisplayFrame] };
  // Don't replace a working public grid with an offline index, an uncovered
  // hour or a publication whose selected frame isn't available yet.
  async function boatForecast(signal: AbortSignal): Promise<{ feed: Manifest; frame?: RecoveryFrame } | undefined> {
    const next = await loadManifest(signal);
    signal.throwIfAborted();
    if (online) {
      const selected = field;
      const candidate = next.layers[selected];
      const time = instant ?? now;
      if (next.cached || !candidate || !coversForecastTime(candidate, time)) return;
      if (animatedField(selected)) {
        const pair = windBracket(candidate, Math.round(time));
        if (!pair) return;
        const frame = async (index: number) => ({
          layer: candidate, index, grid: await loadRecent(candidate, index, signal),
        });
        const a = await frame(pair[0]);
        const b = pair[1] === pair[0] ? a : await frame(pair[1]);
        signal.throwIfAborted();
        if (a.grid.cached || b.grid.cached) return;
        return { feed: next, frame: { ...a, field: selected, pair: [a, b] } };
      }
      const i = nearestFrame(candidate, time);
      const data = await loadRecent(candidate, i, signal);
      signal.throwIfAborted();
      if (data.cached) return;
      return { feed: next, frame: { field: selected, layer: candidate, index: i, grid: data } };
    }
    return { feed: next };
  }

  async function refreshFeed(reason: 'refresh' | 'area' | 'retry' = 'refresh') {
    if (refreshingFeed) return;
    const {signal} = feedController;
    try {
      notice = '';
      let next: Manifest | undefined;
      if (!online || (session.weatherFallback && reason !== 'area')) {
        refreshingFeed = 'boat';
        let boat: Awaited<ReturnType<typeof boatForecast>>;
        try {
          boat = await boatForecast(AbortSignal.any([signal, AbortSignal.timeout(5000)]));
        } catch (err) {
          if (!online) throw err;
        }
        if (signal.aborted) return;
        const frame = boat?.frame;
        // Recheck at commit: the user can change fields, location or hour
        // while the probe is downloading or the publication is confirmed.
        const time = instant ?? now;
        const candidate = frame?.pair
          ? forecastAt(frame.field, frame.pair[0], frame.pair[1], Math.round(time))
          : frame && nearestFrame(frame.layer, time) === frame.index ? frame.grid : undefined;
        if (boat && (!frame || (field === frame.field && candidate &&
            coversForecastTime(frame.layer, time) &&
            (!point || sample(frame.layer, candidate, point) !== null)))) {
          next = boat.feed;
          enableFrameReuse(next);
          if (frame) {
            // Paint the validated grid directly, regardless of cache eligibility.
            if (frame.pair) frames = frame.pair;
            else displayFrame = frame;
            // A partial public feed may display Waves with Wind still preferred.
            if (display.field !== frame.field) onchange({ field: frame.field });
          }
          session.localWeatherSource = next.source;
          session.weatherFallback = false;
          session.publicWeather = false;
          requested = '';
        } else if (reason === 'retry' && manifest) {
          notice = 'Boat forecast unavailable. Still using Open-Meteo.';
          return;
        }
      }
      if (!next) {
        if (!area) return;
        refreshingFeed = 'public';
        requested = areaId!;
        next = await publicForecast(area, signal, reason === 'retry');
      }
      if (signal.aborted) return;
      feedUnavailable = false;
      // A partial fallback can pick a different field. Keep that visible
      // selection in the workspace so re-entry probes the same field.
      if (session.weatherFallback && next.retrieved && !next.layers[display.field]) {
        onchange({ field: availableField(next, display.field) });
      }
      manifest = refreshPublication(manifest, next);
    } catch (err) {
      if (signal.aborted) return;
      if (!online && !manifest && !localSource) {
        session.weatherFallback = true;
        session.publicWeather=true;
        return;
      }
      feedUnavailable = !manifest;
      if (!online && manifest) notice = 'Boat feed update failed · showing last run';
      if (online) notice = err instanceof Error && err.message.includes('quota')
        ? 'Request limit reached. Retrying automatically within a minute.'
        : 'Forecast update failed. Check the connection and retry.';
    } finally {
      if (!signal.aborted) refreshingFeed = undefined;
    }
  }

  $effect(() => {
    const id=areaId;
    if (!online || !id || report || refreshingFeed === 'boat') return;
    // The chart emits many move events. Keep the previous image until the new area arrives.
    const timer=setTimeout(()=>{
      if (id===requested) return;
      if(refreshingFeed === 'public'){
        feedController.abort();
        feedController=new AbortController();
        refreshingFeed=undefined;
      }
      void refreshFeed('area');
    },450);
    return ()=>clearTimeout(timer);
  });
  // Swap a complete run in one update. The visible pair is already decoded.
  export function adoptRun(feed: Manifest) {
    if (online || !manifest || !feed.layers[field] || !manifest.layers.wind?.origin?.cycle) return;
    if ((feed.layers.wind?.origin?.cycle ?? -1) < manifest.layers.wind.origin.cycle) return;
    enableFrameReuse(feed);
    manifest = refreshPublication(manifest, feed);
    notice = '';
  }
  onMount(() => {
    if (!online) {
      manifest = initialForecast();
      if (manifest) enableFrameReuse(manifest);
    }
    void refreshFeed();
    const timer = setInterval(() => {
      // The app-wide poller already checks Paloma every minute, including
      // during playback. Keep the direct retry for offline or other feeds.
      if (!report && !(manifest?.layers.wind?.origin?.cycle && initialForecast()?.layers.wind?.origin?.cycle))
        void refreshFeed();
    }, 60000);
    return () => {
      clearInterval(timer);
      feedController.abort();
      onoverlay(null);
    };
  });
  // Reversing a drag should hit the same validated frame, never a different run.
  const recent = new Map<Layer['frames'][number],Grid>();
  function availableGrid(layer: Layer, index: number) {
    const frame = layer.frames[index];
    return frame.grid ?? recent.get(frame) ?? readyFrame(layer, index);
  }
  async function loadRecent(l:Layer,i:number,signal:AbortSignal) {
    signal.throwIfAborted();
    const key=l.frames[i];
    const cached=availableGrid(l,i);
    if(cached) return cached;
    const data=await loadFrame(l,i,signal);
    signal.throwIfAborted();
    if(!data.cached && data.values.length<=20000 && l.origin?.field!=='radar') {
      if(recent.size>=36) recent.delete(recent.keys().next().value!);
      recent.set(key,data);
    }
    return data;
  }
  // Only the endpoints invalidate a pending read. Fractional playhead updates
  // consume the same pair without aborting it on every animation frame.
  $effect(() => {
    if (!animate) {
      frames = undefined;
      framePaint = undefined;
      return;
    }
    frameAttempt;
    const l = layer, first = left, last = right;
    error = '';
    if (!l || first === undefined || last === undefined) {
      frames = undefined;
      framePaint = undefined;
      return;
    }
    const prior = untrack(() => [displayFrame, ...(frames ?? [])]);
    const ready = (i: number) => {
      const grid = prior.find(f => f?.layer === l && f.index === i)?.grid ??
        availableGrid(l, i);
      return grid && { layer: l, index: i, grid };
    };
    const a = ready(first), b = first === last ? a : ready(last);
    if (a && b) {
      frames = [a,b];
      return;
    }
    frames = undefined;
    const cancel = new AbortController();
    const paint = requestAnimationFrame(async () => {
      const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(8000)]);
      try {
        const [start, end] = await Promise.all([
          a?.grid ?? loadRecent(l, first, signal),
          b?.grid ?? (first !== last ? loadRecent(l, last, signal) : undefined),
        ]);
        if (!cancel.signal.aborted) frames = [
          { layer: l, index: first, grid: start },
          { layer: l, index: last, grid: end ?? start },
        ];
      } catch {
        if (!cancel.signal.aborted) {
          framePaint = undefined;
          error = 'Weather frame unavailable';
        }
      }
    });
    return () => { cancelAnimationFrame(paint); cancel.abort(); };
  });
  $effect(() => {
    if (!frames || !animate || !layer) return;
    const [a,b] = frames;
    if (a.layer !== layer || a.index !== left || b.index !== right) return;
    const grid = forecastAt(field, a, b, cursorTime);
    if (!grid) {
      framePaint = undefined;
      error = field === 'wind' ? 'Wind components unavailable' : 'Weather frame unavailable';
      return;
    }
    framePaint = { pair: frames, layer, grid, valid: a.index === b.index
      ? layer.frames[a.index].valid : new Date(cursorTime).toISOString() };
  });
  $effect(() => {
    if (animate) return;
    frameAttempt;
    const l = layer,
      i = index;
    error = '';
    if (!l || !l.frames[i] || beyond) {
      displayFrame = undefined;
      return;
    }
    const current = untrack(() => displayFrame);
    if (current?.layer === l && current.index === i) return;
    const initial = availableGrid(l, i);
    displayFrame = initial ? { layer: l, index: i, grid: initial } : undefined;
    if (initial) return;
    const cancel = new AbortController();
    // Coalesce cold misses to one per paint. A primed frame paints in this flush.
    const paint = requestAnimationFrame(() => loadRecent(l, i, AbortSignal.any([cancel.signal, AbortSignal.timeout(8000)]))
      .then((data) => {
        if (!cancel.signal.aborted) {
          displayFrame = { layer: l, index: i, grid: data };
        }
      })
      .catch(() => {
        if (!cancel.signal.aborted) error = 'Weather frame unavailable';
      }));
    return () => { cancelAnimationFrame(paint); cancel.abort(); };
  });
  let pressureContours = $state(true);
  const contours = $derived(field === 'pressure' ? pressureContours : display.isobars);
  $effect(() => {
    if (online || report || field === 'radar') focusForecast(undefined, field, -1);
    else if (manifest) {
      const feed = manifest, selected = field, closest = index, pressure = contours;
      untrack(() => focusForecast(feed, selected, closest, pressure));
    }
  });
  $effect(() => {
    const source = manifest?.layers.pressure;
    pressure = undefined;
    pressureError = '';
    if (!contours || !source || beyond || !sourceValid) return;
    if (field !== 'radar' && forecastRunsDiffer(layer?.run, source.run)) {
      pressureError = 'Pressure contours unavailable for this model run';
      return;
    }
    const frame = frameAt(source, sourceValid);
    if (frame < 0) {
      pressureError = 'No pressure frame for this time';
      return;
    }
    const controller = new AbortController();
    const data =
      field === 'pressure'
        ? Promise.resolve(grid)
        : loadFrame(source, frame, controller.signal);
    data
      .then((g) => {
        if (!g || controller.signal.aborted) return;
        const [w, s, e, n] = source.bounds;
        pressure = {
          image: drawIsobars(source, g),
          cached: g.cached,
          corners: [
            [w, n],
            [e, n],
            [e, s],
            [w, s],
          ],
        };
      })
      .catch(() => {
        if (!controller.signal.aborted)
          pressureError = 'Pressure overlay unavailable';
      });
    return () => controller.abort();
  });
  const sea = $derived(field === 'wave' || field === 'swell');
  // Bind companion reads to model endpoints, not to fractional cursor time.
  // Use ready pairs synchronously so changing brackets never drops a trail.
  const paintedPair = $derived(painted?.pair);
  type Companion = { parent: Pair; key: Field; pair: Pair };
  let direction = $state.raw<Companion>();
  let period = $state.raw<Companion>();
  function companionGrid(data?: Companion) {
    if (data && data.parent === paintedPair && painted)
      return forecastAt(data.key, data.pair[0], data.pair[1], Date.parse(painted.valid));
  }
  const directionGrid = $derived(companionGrid(direction));
  const periodGrid = $derived(companionGrid(period));
  $effect(() => {
    const parent = paintedPair, source = manifest;
    direction = period = undefined;
    if (!parent || !source || (!sea && field !== 'gust')) return;
    const primary = parent[0].layer;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    function companion(key: Field, publish: (data: Companion) => void) {
      const l = source!.layers[key];
      if (!l || l.width !== primary.width || l.height !== primary.height ||
          l.bounds.some((n,i) => n !== primary.bounds[i]) ||
          forecastRunsDiffer(primary.run,l.run) || staleForecast(l,source!.maxAgeMinutes,Date.now())) return;
      const [first,last] = parent!.map(f => frameAt(l, primary.frames[f.index].valid));
      if (first < 0 || last < 0 || last > first + 1) return;
      if (key === 'wind') {
        const sameRun = primary.run && Number.isFinite(Date.parse(primary.run)) && primary.run === l.run;
        const sameDownload = !primary.run && !l.run && Number.isFinite(source!.retrieved) &&
          primary.retrieved === source!.retrieved && l.retrieved === source!.retrieved &&
          parent!.every(f => primary.frames[f.index].grid) && l.frames[first].grid && l.frames[last].grid;
        if (!sameRun && !sameDownload) return;
      }
      function commit(a: Grid, b: Grid) {
        if (!signal.aborted) publish({ parent: parent!, key, pair: [
          {layer: l!, index: first, grid: a}, {layer: l!, index: last, grid: b},
        ] });
      }
      const a = availableGrid(l,first), b = first === last ? a : availableGrid(l,last);
      if (a && b) return commit(a,b);
      const start = a ?? loadRecent(l,first,signal);
      void Promise.all([start, first === last ? start : b ?? loadRecent(l,last,signal)])
        .then(([a,b]) => commit(a,b)).catch(() => {});
    }
    companion(field === 'gust' ? 'wind' : field === 'wave' ? 'waveDirection' : 'swellDirection',
      data => direction = data);
    if (sea) companion(field === 'wave' ? 'wavePeriod' : 'swellPeriod', data => period = data);
    return () => controller.abort();
  });
  const seconds=$derived(point&&periodGrid&&layer ? sample(layer,periodGrid,point):null);
  const from=$derived(point&&directionGrid&&layer&&sea ? sample(layer,directionGrid,point):null);
  const arrowGrid = $derived(field==='gust' ? (directionGrid?.north ? directionGrid : undefined) : grid?.north ? grid : grid&&sea ? waveVectors(grid,directionGrid) : undefined);
  const motion=$derived(display.windFlow && !stale && !!arrowGrid?.north);
  const liveCanvas = $derived(field !== 'radar' && field !== 'precip' && layer
    ? { cells: document.createElement('canvas'), surface: document.createElement('canvas') } : undefined);
  const image = $derived(
    layer && grid ? fieldImage(layer, grid, field, false, field === 'radar' ? undefined : coast, liveCanvas) : null,
  );
  $effect(() => {
    onoverlay(
      image && layer
        ? {
            ...image,
            picker: grid ? { layer, grid, isLand:windLand, period:sea ? periodGrid : undefined, origin:sea ? directionGrid : undefined } : undefined,
            forecastCellDegrees: field === 'radar' ? undefined : forecastCellDegrees(layer),
            vectors: display.arrows && arrowGrid && display.fieldOpacity > 0
              ? {layer,grid:arrowGrid,isLand:coast?.mask(layer.bounds).contains} : undefined,
            windFlow: motion && arrowGrid && display.fieldOpacity > 0
              ? { layer, grid:arrowGrid, isLand: coast?.mask(layer.bounds).contains } : undefined,
            field,
            valid: valid!,
            // The panel labels a cached manifest separately. A successful
            // frame retry can be live even while its index is still offline.
            cached: grid?.cached,
            retrieved: layer.retrieved,
            run: layer?.run,
            stale,
            pressure: pressure && { ...pressure, opacity: 0.85 * (stalePressure ? 0.55 : 1) },
            opacity: display.fieldOpacity * (stale ? 0.55 : 1),
          }
        : null,
    );
  });
</script>

{#snippet frameTime(ms:number)}
  {@const frame = cursorUTC(ms)}
  <time class="block! font-(family-name:--font-ui)! text-xs leading-[15px] text-[#d5e6eb]" datetime={frame.iso}><span class="@max-[155px]:hidden">{report || field === 'radar' ? 'Scan' : 'Valid'}{' · '}</span>{frame.day} {frame.clock}</time>
{/snippet}

<div bind:this={dock} class="stamp sticky top-0 z-[5] flex! flex-nowrap! bg-(--ink)! text-white! p-1 gap-1! mb-0! [&_button]:rounded-xl!">
  <LayerMenu label="Weather field" {field} options={available} choose={selectField} {report} {observe}/>
  <div role="status" class="@container mx-0.5 flex-1 min-w-0 text-xs font-semibold tabular-nums">
    {#if report==='Lightning'}
      <div class="font-bold text-(--mint) leading-4">
        {#if outside}Outside NOAA coverage
        {:else if !flashes.latest}{flashes.pending?'Loading flashes…':'Data unavailable'}
        {:else}{flashes.visible} {flashes.visible===1?'flash':'flashes'} · 3 min{/if}
      </div>
      <div class="leading-4">
        {#if flashes.latest}
          <time datetime={new Date(flashes.latest).toISOString()}>{new Date(flashes.latest).toISOString().slice(11,16)} UTC</time>
          · {flashes.pending?'Loading…':flashes.partial?'Gaps':session.lightningCursor===undefined?Math.max(0,Math.floor((now-flashes.latest)/1000))+'s ago':'History'}
        {:else}NOAA GOES-East{/if}
      </div>
    {:else if report}
      <div class="text-sm leading-5 font-bold text-(--mint)">{report==='Radar'?'RainViewer':'Stations'}</div>
      {#if observedTime}
        {@render frameTime(observedTime)}
      {:else}
        {report==='Stations'?'Reports':session.radarPending?'Loading…':'No recent scans'}
      {/if}
    {:else if manifest && layer && (availableHour !== undefined || (error && !beyond))}
      {@const hour = availableHour}
      {@const action = hour === undefined ? 'Retry frame' : 'Show nearest forecast'}
      <button type="button" aria-label={action} aria-describedby="frame-gap"
        class="flex! flex-col items-center justify-center w-full h-11 bg-amber-300/10! text-white! border-none! p-0! text-xs! leading-[14px]!"
        onclick={() => { if (hour === undefined) frameAttempt++; else onhour(hour); }}>
        <span id="frame-gap">{hour === undefined ? error : coverageMessage}</span>
        <span class="inline-flex items-center gap-1 text-[#ffd892] font-bold">
          {#if hour === undefined}<RotateCw size={14}/>Retry frame
          {:else}<ClockArrowUp size={14}/>Show {hour === 0 ? 'now' : `+${hour}h`}{/if}
        </span>
      </button>
    {:else if manifest && layer}
      {@const storage = manifest.cached || grid?.cached ? 'Cached' : ''}
      {@const flags = [waitingForFrame && 'Loading…', stale && 'Stale', storage, onresetpoint && 'Picked'].filter(Boolean).join(' · ')}
      {@const hasReading = !beyond && !!point && !!pickedReading}
      <div class={['text-[13px] leading-4 @max-[176px]:text-xs @max-[176px]:leading-[14px] @max-[176px]:[&_b]:font-(family-name:--font-ui)! @max-[176px]:[&_b]:text-[13px]!', sea && flags && '@max-[176px]:text-[11px]! @max-[176px]:[&_b]:text-[11px]!']}>
        {#if hasReading}
          <b class="text-(--mint)">{pickedReading}</b>{#if bearing !== null}{field === 'wind' ? ' from ' : ' toward '}{bearing}°{/if}
          {#if sea}
            {' · '}{seconds===null?'—':seconds.toFixed(1)} s<span class={[!flags && '@max-[176px]:hidden']}>{' · '}</span><span class={[!flags && '@max-[176px]:block']}>{from===null || !picked ? 'Direction —' : 'from '+weatherNumber(from,'°')+'°'}</span>
          {/if}
        {:else}
          {beyond ? coverageMessage : !point ? 'No GPS fix' : grid ? 'No coverage' : 'Loading…'}
        {/if}
      </div>
      {#if !beyond && valid}{@render frameTime(Date.parse(valid))}{/if}
      <div class={['text-[11px] leading-[13px] text-[#b3c9cf]', !flags && (sea || !hasReading) && '@max-[176px]:hidden']}>
        {#if flags}
          <span class="text-[#ffd892]">{flags}</span>
        {:else}
          {source}{#if gridDistance}<span class="@max-[180px]:hidden">{' · '}sample {gridDistance} nm</span>{/if}
        {/if}
      </div>
    {:else}<span>{feedUnavailable?'Feed unavailable':manifest?'No forecast':'Loading weather…'}</span>{/if}
  </div>
      <Toggle.Root pressed={forecastOpen} onPressedChange={showDetails} aria-label="Forecast details" aria-expanded={forecastOpen}
        class="flex! flex-col! justify-center! items-center! bg-white/10! text-white! w-11! shrink-0! min-h-11! p-0! border-0! rounded-lg! text-[11px]! font-semibold! touch-none!"
        onclickcapture={e => { if (dragged && e.detail) e.stopImmediatePropagation(); }}
        onpointerdown={e => {
          dragged = false;
          dragStart = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }} onpointercancel={() => dragStart = undefined} onpointerup={e => slide(e.clientY)}>
        {#if forecastOpen}<X size={20}/>Close{:else}<ListFilter size={19}/>Details{/if}
      </Toggle.Root>
</div>
<div hidden={!forecastOpen} class="forecast-body mx-auto w-full max-w-3xl p-3 pb-[max(16px,env(safe-area-inset-bottom))] [&_:is(button,summary,select,input[type=range])]:min-h-11! [&_button]:min-w-11! [&_summary]:content-center">
<div hidden={!!report}>
  <LightningOverlay layer={manifest?.lightning} enabled={display.lightning}
    onchange={lightning => onchange({ lightning })} {now} {instant} {onpoints}/>
</div>
{#if !manifest && !report && feedUnavailable}
  <button disabled={!!refreshingFeed} onclick={() => refreshFeed('retry')}>Retry weather feed</button>
{:else if manifest && !report && online && session.weatherFallback}
  <p class="text-sm">Open-Meteo fallback uses a rounded map area, not the vessel’s live GPS fix.</p>
  <button class="reset-point" disabled={!!refreshingFeed} onclick={() => refreshFeed('retry')}>Retry boat feed</button>
{/if}
{#if !report}
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if !point && manifest}<p>Tap the chart to inspect a point.</p>{/if}
{/if}
<div class="deck:flex deck:flex-col deck:[&>*]:shrink-0 deck:[&>.reports]:-order-2 deck:[&_.outlook]:order-1">
{#if forecastOpen && manifest && layer && !report}
  {#if field !== 'radar' && !beyond && point && manifest && cellAt(layer,point)!==null}
    <MarineOutlook load={loadRecent} pinned={!!onresetpoint} {field} source={manifest} {point} {timelineReference} {onhour} {instant}/>
  {/if}
{/if}
{#if manifest && layer}
    {#if (forecastOpen || onresetpoint) && !report && boat && manifest?.layers.wind && point && field!=='radar' && !session.measuring && (instant===undefined || instant>=timelineReference)}
      {#key !!onresetpoint}
        <DepartureLens feed={manifest} {boat} pin={onresetpoint ? point : undefined} reference={timelineReference} {instant} {now} load={loadRecent} {onhour} onsamples={points=>session.weatherSamples=points}/>
      {/key}
    {/if}
{/if}
{#if forecastOpen && manifest?.satellite && !report}
    <label>
      <input type="checkbox" checked={display.satellite} onchange={e=>onchange({satellite:e.currentTarget.checked})}/> Satellite imagery
    </label>
    {#if display.satellite}
      {#if instant!==undefined}<p>Satellite observations are available at Now</p>
      {:else if !scan}<p>No recent satellite imagery</p>
      {:else if satelliteImage}
        <p>Satellite observed · {weatherTime(new Date(scan.valid).toISOString())}</p>
        <small>{satelliteImage.layer.attribution}</small>
        {#if satelliteUnavailable}<p role="alert">Satellite tile unavailable</p>{/if}
        <label>Imagery opacity · {Math.round(display.satelliteOpacity*100)}%
          <input type="range" min="0" max="1" step=".05" value={display.satelliteOpacity}
            oninput={e=>onchange({satelliteOpacity:e.currentTarget.valueAsNumber})}/>
        </label>
      {/if}
    {/if}
  {/if}
<WeatherReports tab={report} {session} {now} {point} {measuredWind} {climate}/>
</div>
{#if forecastOpen && manifest && layer && !report}
  {#if layer.retrieved}
    {#if manifest?.partial}<small>Partial forecast · missing fields disabled</small>{/if}
  {/if}
  {#if !layer.retrieved}<p>{manifest.source}{stale ? ' · Stale run' : ''}</p>
  {#if field !== 'radar' && !layer.retrieved}
    <p>
      {issueTime
        ? 'Model issued · ' + issueTime
        : 'Model issue time unknown'}{#if age}{' · ' + age}{/if}
    </p>
  {/if}
  {#if manifest.cached || grid?.cached}<p role="status">
      {field === 'radar' ? 'Cached radar feed' : 'Cached forecast'}
    </p>{/if}
{/if}

{/if}

{#if forecastOpen && manifest && layer && !report}

  {#if beyond}{#if field !== 'radar'}<p>
        Forecast window · {weatherTime(layer.frames[0].valid)} – {weatherTime(
          layer.frames.at(-1)!.valid,
        )}
      </p>{/if}{:else}<p>
      {field === 'radar' ? 'Radar observed' : 'Forecast valid'} · {weatherTime(
        valid,
      )}
    </p>{/if}
  <section class="conditions">
  {#if field === 'wind' && bearing !== null && picked !== null}
    <div class="rose"><WindRose direction={String(bearing)} speed={weatherNumber(picked,'kn')} /></div>
  {/if}
  {#if gridDistance}<p>Forecast sample point · {gridDistance} nm from {onresetpoint ? 'selection' : 'boat'}. Regional forecast, not an instrument reading.</p>{/if}
  <h2>{onresetpoint ? 'Picked point' : 'Vessel position'}</h2>
  <p>
    {point ? formatPosition(point) : 'No current GPS fix. Tap the chart to inspect a point.'}
  </p>
  <strong>
    {pickedReading || (beyond
        ? '—'
        : !point
          ? '—'
          : grid
            ? 'No coverage'
            : error
              ? 'Unavailable'
              : 'Loading…')}
  </strong>
  {#if picked !== null && stale}
    <p class="forecast-age-note">Stale run · {layer.retrieved ? 'downloaded '+weatherTime(layer.retrieved) : 'issued '+issueTime}</p>
  {/if}
  {#if bearing !== null}
    <p>{field === 'wind' ? 'Wind from' : 'Current toward'} {bearing}° true</p>
  {/if}
  {#if field !== 'radar' && !beyond && point}
    {#if sourceValid && (field === 'wind' || field === 'wave' || field === 'swell')}
      {#if sourceValid !== valid}<p>Other fields · {weatherTime(sourceValid)}</p>{/if}
      {#each companions[field] as [key, label] (key)}
        {@const source = manifest.layers[key]}
        {#if source}
          <PointReading
            layer={source}
            valid={sourceValid}
            run={layer.run}
            stale={staleForecast(source, manifest.maxAgeMinutes, now)}
            {label}
            unit={fields[key]}
            {point}
          />
        {/if}
      {/each}
    {/if}
  {/if}
  {#if onresetpoint}<button class="reset-point" onclick={onresetpoint}>Use vessel position</button>{/if}
  </section>
  {#if field !== 'radar' && !beyond && point}
    <PointForecast {layer} {index} {point} {stale} unit={fields[field]} load={loadFrame} />
  {/if}
  <label>
    Overlay opacity · {Math.round(display.fieldOpacity * 100)}%<input
      type="range"
      min="0"
      max="1"
      step=".05"
      value={display.fieldOpacity}
      aria-valuetext={Math.round(display.fieldOpacity * 100) + '%'}
      oninput={(event) => onchange({ fieldOpacity: event.currentTarget.valueAsNumber })}
    />
  </label>
  {#if field==='gust'}<small>{arrowGrid?'Motion shows the mean wind, colour shows gust speed.':'No matching wind direction.'}</small>{/if}
  {#if sea}<small>Height · period · direction from. Arrows and trails show travel direction, not speed.</small>{/if}
  {#if arrowGrid?.north}<label>
      <input type="checkbox" checked={display.windFlow} disabled={stale} onchange={e => onchange({windFlow:e.currentTarget.checked})} /> Animated {field} trails
    </label>{/if}
  {#if arrowGrid}<label>
      <input
        type="checkbox"
        checked={display.arrows}
        onchange={(e) => onchange({ arrows: e.currentTarget.checked })}
      /> Direction arrows
    </label>{/if}
  <label>
    <input
      type="checkbox"
      checked={contours}
      onchange={(e) => field==='pressure' ? pressureContours=e.currentTarget.checked : onchange({ isobars: e.currentTarget.checked })}
      disabled={!manifest.layers.pressure}
    /> Pressure isobars · hPa
  </label>
  {#if pressure}<small>Pressure contours · 1 hPa interval{sourceValid !== valid ? ' · '+weatherTime(sourceValid) : ''}{stalePressure ? ' · Stale run' : ''}{pressure.cached ? ' · cached' : ''}</small>{/if}
  {#if pressureError}<p role="status">{pressureError}</p>{/if}
{/if}
</div>
<style>
  .stamp{display:flex;gap:5px;margin-bottom:8px;align-items:center}
  .stamp{font-size:13px;flex-wrap:wrap}
  .stamp b{font:600 14px 'Chivo Mono',monospace}

  button:disabled{opacity:.45}

  .conditions {display:flow-root; padding:12px; border:1px solid #82969845; background:#49aa9e0b; border-radius:12px; margin-block:10px}
  .reset-point {
    clear:both;
    display:block;
    width:100%;
    min-height:44px;
    border:1px solid #80969770;
    border-radius:8px;
    background:#33848113;
    color:inherit;
    cursor:pointer;
    font:inherit; font-size:13px; font-weight:600;
  }
  .conditions strong {font:700 1.45rem 'Chivo Mono', monospace}
  .conditions p {font-size:.82rem; margin:.4em 0}
  .rose {float:right;width:42%;max-width:150px}
</style>