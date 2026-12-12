<script lang="ts">
  import WindRose from './WindRose.svelte';
  import { formatPosition } from './navigation';
  import { recentFrame } from './observations';
  import type { SatelliteImage } from './satellite';
  import PointReading from './PointReading.svelte';
  import PointForecast from './PointForecast.svelte';
  import ForecastSpots from './ForecastSpots.svelte';
  import ForecastPackPanel from './ForecastPackPanel.svelte';
  import { readForecastPackFrame, type ForecastPack } from './forecast-pack';
  import LightningOverlay from './LightningOverlay.svelte';
  import { drawIsobars } from './isobars';
  import { onMount } from 'svelte';
  import {
    coversForecastTime,
    weatherTime,
    weatherNumber,
    fields,
    fieldNames,
    loadManifest,
    loadFrame,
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
    windForecastHours,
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
    coast,
    onselectspot,
    onresetpoint,
    instant,
    timelineReference,
    onhorizon,
    onsatellite,
    onpoints,
    onoverlay,
  }: {
    now: number;
    display: WeatherDisplay;
    onchange: (patch: Partial<WeatherDisplay>) => void;
    instant?: number;
    timelineReference: number;
    onhorizon: (hours: number) => void;
    point?: Point;
    coast?: WeatherCoast;
    onselectspot: (point: Point) => void;
    onresetpoint?: () => void;
    onsatellite: (image?: SatelliteImage) => void;
    onpoints: (p: Point[]) => void;
    onoverlay: (overlay: Overlay | null) => void;
  } = $props();
  let liveManifest = $state.raw<Manifest>(),
    grid = $state.raw<Grid>(),
    pressure = $state.raw<ChartImage & { cached?: boolean }>(),
    pressureError = $state(''),
    error = $state('');
  let savedPack = $state.raw<ForecastPack>();
  const manifest = $derived(savedPack ? {
    source: savedPack.source,
    maxAgeMinutes: savedPack.maxAgeMinutes,
    layers: { [savedPack.field]: savedPack.layer },
    cached: true,
  } : liveManifest);
  async function readGrid(layer: Layer, index: number, signal: AbortSignal): Promise<Grid> {
    const pack = savedPack;
    if (!pack || pack.layer !== layer) return loadFrame(layer, index, signal);
    signal.throwIfAborted();
    const data = await readForecastPackFrame(pack, index);
    signal.throwIfAborted();
    return data;
  }
  let frameAttempt = $state(0);
  const fieldGroups = [
    {
      name: 'Wind and air',
      options: [
        'wind',
        'gust',
        'pressure',
        'temp',
      ],
    },
    {
      name: 'Sea',
      options: [
        'wave',
        'wavePeriod',
        'waveDirection',
        'swell',
        'swellPeriod',
        'swellDirection',
        'current',
        'sst',
      ],
    },
    {
      name: 'Sky',
      options: [
        'precip',
        'radar',
        'cloud',
      ],
    },
  ] as const;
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
    return source && !source.layers[preferred] ? (Object.keys(source.layers)[0] as Field) : preferred;
  }
  const liveField = $derived(availableField(liveManifest, display.field));
  const field = $derived(savedPack?.field ?? liveField);
  export function lightningLayer() {
    return manifest?.lightning;
  }
  export function availableFields(): Field[] {
    return savedPack ? [] : fieldGroups.flatMap(group => [...group.options]).filter(key => manifest?.layers[key]);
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
    beyond = $derived(
      !!layer &&
        (field === 'radar'
          ? index < 0
          : !coversForecastTime(layer, instant ?? now)),
    ),
    valid = $derived(layer?.frames[index]?.valid);
  const issueTime = $derived(weatherTime(layer?.run));
  const age = $derived(forecastAge(layer?.run, now));
  const stale = $derived(
    field !== 'radar' && staleForecast(layer, manifest?.maxAgeMinutes, now),
  );
  const stalePressure = $derived(
    staleForecast(manifest?.layers.pressure, manifest?.maxAgeMinutes, now),
  );
  const spotWind = $derived(manifest?.layers.wind);
  const spotIndex = $derived(spotWind && coversForecastTime(spotWind, instant ?? now)
    ? nearestFrame(spotWind, instant ?? now)
    : undefined);
  const picked = $derived(
    point && grid && layer ? sample(layer, grid, point) : null,
  );
  const pickedReading = $derived(picked === null ? '' :
    weatherNumber(picked, fields[field]) + (fields[field] === '°' ? '' : ' ') + fields[field],
  );
  const bearing = $derived(
    point && grid && layer ? pointDirection(layer, grid, point, field) : null,
  );
  const satellite = $derived(manifest?.satellite);
  const satelliteFrame = $derived(
    satellite && instant === undefined
      ? recentFrame(satellite, now, satellite.maxAgeMs)
      : undefined,
  );
  $effect(() => {
    onsatellite(
      display.satellite && satellite && satelliteFrame
        ? { layer: satellite, url: satelliteFrame.url }
        : undefined,
    );
    return () => onsatellite(undefined);
  });
  const feedController = new AbortController();
  let refreshingFeed = $state(false);
  let feedUnavailable = $state(false);
  $effect(() => {
    if (manifest || feedUnavailable) onhorizon(windForecastHours(layer, field, timelineReference));
  });

  async function refreshFeed() {
    if (savedPack) return;
    if (refreshingFeed) return;
    refreshingFeed = true;
    try {
      const next = await loadManifest(
        AbortSignal.any([feedController.signal, AbortSignal.timeout(8000)]),
      );
      if (feedController.signal.aborted) return;
      feedUnavailable = false;
      if (JSON.stringify(liveManifest) !== JSON.stringify(next)) liveManifest = next;
    } catch {
      if (!feedController.signal.aborted && !liveManifest) feedUnavailable = true;
    } finally {
      refreshingFeed = false;
    }
  }

  onMount(() => {
    void refreshFeed();
    const timer = setInterval(refreshFeed, 60000);
    return () => {
      clearInterval(timer);
      feedController.abort();
      onoverlay(null);
    };
  });
  $effect(() => {
    frameAttempt;
    const l = layer,
      i = index;
    grid = undefined;
    error = '';
    if (!l || !l.frames[i] || beyond) return;
    const cancel = new AbortController();
    readGrid(l, i, AbortSignal.any([cancel.signal, AbortSignal.timeout(8000)]))
      .then((data) => {
        if (!cancel.signal.aborted) {
          grid = data;
        }
      })
      .catch(() => {
        if (!cancel.signal.aborted) error = 'Weather frame unavailable';
      });
    return () => cancel.abort();
  });
  $effect(() => {
    const source = manifest?.layers.pressure;
    pressure = undefined;
    pressureError = '';
    if (!display.isobars || !source || beyond || !valid) return;
    if (field !== 'radar' && forecastRunsDiffer(layer?.run, source.run)) {
      pressureError = 'Pressure contours unavailable for this model run';
      return;
    }
    const frame = frameAt(source, valid);
    if (frame < 0) {
      pressureError = 'No pressure frame for this time';
      return;
    }
    const controller = new AbortController();
    const data =
      field === 'pressure'
        ? Promise.resolve(grid)
        : readGrid(source, frame, controller.signal);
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
  const image = $derived(
    layer && grid ? fieldImage(layer, grid, field, display.arrows, field === 'radar' ? undefined : coast) : null,
  );
  $effect(() => {
    onoverlay(
      image && layer
        ? {
            ...image,
            pointReading: onresetpoint && pickedReading
              ? pickedReading + (stale ? ' · Stale' : '') : undefined,
            forecastCellDegrees: field === 'radar' ? undefined : forecastCellDegrees(layer),
            windFlow: display.windFlow && field === 'wind' && grid?.north && !stale && display.fieldOpacity > 0
              ? { layer, grid, isLand: coast?.mask(layer.bounds).contains } : undefined,
            field,
            valid: valid!,
            cached: grid?.cached,
            run: layer?.run,
            stale,
            pressure: pressure && { ...pressure, opacity: 0.85 * (stalePressure ? 0.55 : 1) },
            opacity: display.fieldOpacity * (stale ? 0.55 : 1),
          }
        : null,
    );
  });
</script>

{#if manifest && layer}<p>{savedPack ? 'Saved forecast · ' : ''}{manifest.source}{stale ? ' · Stale run' : ''}</p>
  {#if field !== 'radar'}
    <p>
      {issueTime
        ? 'Model issued · ' + issueTime
        : 'Model issue time unknown'}{#if age}{' · ' + age}{/if}
    </p>
  {/if}
  {#if manifest.cached || grid?.cached}<p role="status">
      {field === 'radar' ? 'Cached radar feed' : 'Cached forecast'}
    </p>{/if}
  <label>
    Weather field<select disabled={!!savedPack}
      value={field}
      onchange={(e) => {
        const next = e.currentTarget.value as Field;

        onchange({ field: next });
      }}
    >
      {#each fieldGroups as group}
        <optgroup label={group.name}>
          {#each group.options as key}
            <option value={key} disabled={!manifest.layers[key]}>
              {fieldNames[key]} · {fields[key]}{manifest.layers[key] ? '' : ' · No feed'}
            </option>
          {/each}
        </optgroup>
      {/each}
    </select>
  </label>
  {#if beyond}<p role="status">
      {field === 'radar'
        ? instant === undefined
          ? 'No recent radar scan'
          : 'Radar observations are available at Now'
        : 'No forecast for this time'}
    </p>
    {#if field !== 'radar'}<p>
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
  <h2>{onresetpoint ? 'Picked point' : 'Vessel position'}</h2>
  <p>
    {point ? formatPosition(point) : 'No current GPS fix. Tap the chart to inspect a point.'}
  </p>
  {#if onresetpoint}<button onclick={onresetpoint}>Use vessel position</button>{/if}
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
    <p class="forecast-age-note">Stale run · issued {issueTime}</p>
  {/if}
  {#if bearing !== null}
    <p>{field === 'wind' ? 'Wind from' : 'Current toward'} {bearing}° true</p>
  {/if}
  {#if field !== 'radar' && !beyond && point}
    {#if valid && (field === 'wind' || field === 'wave' || field === 'swell')}
      {#each companions[field] as [key, label] (key)}
        {@const source = manifest.layers[key]}
        {#if source}
          <PointReading
            layer={source}
            {valid}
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
  </section>
  {#if field !== 'radar' && !beyond && point}
    <PointForecast {layer} {index} {point} {stale} unit={fields[field]} load={readGrid} />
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
  {#if field === 'wind' && grid?.north}<label>
      <input type="checkbox" checked={display.windFlow} disabled={stale} onchange={e => onchange({windFlow:e.currentTarget.checked})} /> Animated wind trails
    </label>{/if}
  {#if grid?.north}<label>
      <input
        type="checkbox"
        checked={display.arrows}
        onchange={(e) => onchange({ arrows: e.currentTarget.checked })}
      /> Direction arrows
    </label>{/if}
  <label>
    <input
      type="checkbox"
      checked={display.isobars}
      onchange={(e) => onchange({ isobars: e.currentTarget.checked })}
      disabled={!manifest.layers.pressure}
    /> Pressure isobars · hPa
  </label>
  {#if pressure}<small>Pressure contours · 4 hPa interval{stalePressure ? ' · Stale run' : ''}{pressure.cached ? ' · cached' : ''}</small>{/if}
  {#if pressureError}<p role="status">{pressureError}</p>{/if}
  <details>
    <summary>Chart overlays</summary>
    {#each [['route', 'Active route'], ['waypoints', 'Route waypoints'], ['traffic', 'AIS traffic']] as [key, label]}
      <label>
        <input
          type="checkbox"
          checked={display[key as 'route' | 'waypoints' | 'traffic']}
          onchange={(e) => onchange({ [key]: e.currentTarget.checked })}
        />{label}
      </label>
    {/each}
  </details>
{/if}
<ForecastSpots
  point={onresetpoint ? point : undefined}
  wind={spotWind}
  index={spotIndex}
  stale={staleForecast(spotWind, manifest?.maxAgeMinutes, now)}
  onselect={onselectspot}
  load={readGrid}
/>
<ForecastPackPanel manifest={liveManifest} field={liveField} {now} active={savedPack}
  onselect={pack => {
    savedPack = pack;
    if (!pack) void refreshFeed();
  }}
/>
{#if manifest}
  {#if !layer}<p>{manifest.source}</p>{/if}
  <LightningOverlay
    layer={manifest.lightning}
    enabled={display.lightning}
    onchange={(lightning) => onchange({ lightning })}
    {now}
    {instant}
    {onpoints}
  />
  <label>
    <input
      type="checkbox"
      checked={display.satellite}
      disabled={!satellite}
      onchange={(e) => onchange({ satellite: e.currentTarget.checked })}
    /> Satellite imagery
  </label>
  {#if !satellite}<small>No satellite feed configured</small>
  {:else if display.satellite}<p role="status">
      {instant !== undefined
        ? 'Satellite observations are available at Now'
        : satelliteFrame
          ? 'Satellite observed · ' +
            weatherTime(satelliteFrame.valid)
          : 'No recent satellite imagery'}
    </p>
    {#if satelliteFrame}
      <label>
        Imagery opacity<input
          type="range"
          min="0"
          max="1"
          step=".05"
          value={display.satelliteOpacity}
          oninput={(e) =>
            onchange({ satelliteOpacity: e.currentTarget.valueAsNumber })}
        />
      </label>
    {/if}
    {#if satelliteFrame && satellite.attribution}<small>
        {satellite.attribution}
      </small>{/if}
  {/if}
{/if}
{#if !manifest}
  <p role="status">{refreshingFeed ? 'Loading weather feed…' : 'Weather feed unavailable'}</p>
  {#if feedUnavailable}
    <button disabled={refreshingFeed} onclick={refreshFeed}>Retry weather feed</button>
  {/if}
{/if}
{#if error}
  <p role="status">{error}</p>
  {#if layer && !beyond}
    <button onclick={() => frameAttempt++}>Retry frame</button>
  {/if}
{/if}

<style>
  .conditions {display:flow-root; padding:12px; border:1px solid #82969845; background:#49aa9e0b; border-radius:12px; margin-block:10px}
  .conditions strong {font:700 1.45rem 'Chivo Mono', monospace}
  .conditions p {font-size:.82rem; margin:.4em 0}
  .rose {float:right;width:42%;max-width:150px}
</style>
