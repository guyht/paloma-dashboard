<script lang="ts">
  import { signalK } from './signal-k';
  import PanelHeading, { sheet } from './PanelHeading.svelte';
  import { Route as SheetIcon } from '@lucide/svelte';
  import { publicForecast, forecastArea } from './public-weather';
  import { arrivalClock, formatLeg, formatTrueBearing, nearLongitude } from './navigation';
  import { arrivalDaylight } from './arrival-daylight';
  import type { Point } from './traffic';
  import PassageWind from './PassageWind.svelte';
  import RouteWindows from './RouteWindows.svelte';
  import { activateRoute, clearActiveCourse } from './course';
  import { onMount, untrack } from 'svelte';
  import {
    leg,
    listResources,
    routeCoordinates,
    waypointLocations,
    type Resource,
  } from './routes.svelte';
  import { forecastAge, staleForecast, loadManifest, weatherTime, type Manifest } from './weather';
  import { passageWeather, type PassageLeg, type PassageReading } from './passage-weather';

  let {
    now,
    speed = $bindable(),
    preferredRoute,
    activeRouteHref,
    draftChanged,
    editorBusy,
    onedit,
    onexit,
    session,
    onroute,
    onlocate,
    onchart,
  }: {
    now: number;
    speed: number;
    preferredRoute: string;
    activeRouteHref?: string;
    draftChanged: boolean;
    editorBusy: boolean;
    onroute: (points: Point[]) => void;
    onlocate: (point: Point) => void;
    onchart: () => void;
    session: import('./chart-session.svelte').ChartSession;
    onexit: () => void;
    onedit: (id: string, route: Resource) => void;
  } = $props();
  const minute = $derived(Math.floor(now / 60000));
  const start = $derived.by(() => {
    void minute;
    return untrack(() => now);
  });
  let activating = $state(false),
    activation = $state('');
  let stopRequested = $state(false);
  async function changeCourse(stop = false) {
    if (!id || activating || (!stop && !points.length)) return;
    const requestedId = id;
    activating = true;
    activation = '';
    try {
      if (stop) await clearActiveCourse('routes', requestedId);
      else await activateRoute(requestedId);
      if (id === requestedId) activation = stop ? 'Route stopped' : 'Activation confirmed';
    } catch (e) {
      if (id === requestedId)
        activation = e instanceof Error ? e.message : 'Course change unconfirmed';
    } finally {
      stopRequested = false;
      activating = false;
    }
  }
  let routes = $state.raw<Record<string, Resource>>({}),
    id = $state(''),
    offset = $state(0),
    manifest = $state.raw<Manifest>(),
    error = $state(''),
    forecastError = $state('');
  let marks = $state.raw<ReturnType<typeof waypointLocations>>(new Map());
  const selectedRouteActive = $derived(activeRouteHref === '/resources/routes/' + id);
  $effect(() => {
    if (stopRequested && !activating && !selectedRouteActive) {
      stopRequested = false;
      activation = 'Stop cancelled. The selected route is no longer confirmed as active.';
    }
  });
  const editablePoints = $derived(routeCoordinates(routes[id]));
  const points = $derived(
    editablePoints && editablePoints.length >= 2 ? editablePoints : [],
  );
  const geometryIssue = $derived(
    !editablePoints
      ? 'This saved route has invalid geometry. Select another route.'
      : editablePoints.length < 2
        ? 'A passage needs two route points. Add points in Routes and save the route.'
        : '',
  );
  $effect(() => {
    onroute(points);
    return () => onroute([]);
  });
  const endpointNames = $derived(
    points.map(
      (point, index) =>
        marks.get([point[0], point[1]].toString())?.name || 'WP' + (index + 1),
    ),
  );
  const passageFields = ['wind', 'gust', 'wave', 'current'] as const;
  const runs = $derived.by(() => {
    const groups = new Map<string | undefined, string[]>();
    for (const field of passageFields) {
      const layer = manifest?.layers[field];
      if (!layer) continue;
      const timestamp = Date.parse(layer.run ?? '');
      const run = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
      const labels = groups.get(run) ?? [];
      labels.push(field === 'wave' ? 'waves' : field);
      groups.set(run, labels);
    }
    return groups;
  });
  const staleFields = $derived(
    passageFields.filter(field =>
      staleForecast(manifest?.layers[field], manifest?.maxAgeMinutes, now),
    ),
  );
  const departureOptions = [
    { hours: 0, label: 'Now' },
    { hours: 2, label: 'In 2 hours' },
    { hours: 12, label: 'In 12 hours' },
  ];
  const routeLegs = $derived(
    points.slice(1).map((point, i) => ({ ...leg(points[i], point), point })),
  );
  const departure = $derived(start + offset * 3600000);
  const baseLegs = $derived.by((): PassageLeg[] => {
    if (!(speed > 0) || !Number.isFinite(speed)) return [];
    let eta = start;
    const result = routeLegs.map((geometry) => {
      eta += (geometry.nm / speed) * 3600000;
      return { ...geometry, eta };
    });
    const latestArrival = eta + departureOptions.at(-1)!.hours * 3600000;
    return Number.isFinite(new Date(latestArrival).getTime()) ? result : [];
  });
  const distance = $derived(
    routeLegs.reduce((total, item) => total + item.nm, 0),
  );
  const schedules = $derived(
    departureOptions.map(({ hours }) =>
      baseLegs.map((leg) => ({ ...leg, eta: leg.eta + hours * 3600000 })),
    ),
  );
  const selection = $derived(
    departureOptions.findIndex((option) => option.hours === offset),
  );
  const legs = $derived(schedules[selection]);
  const arrival = $derived(legs.at(-1)?.eta);
  const minutes = $derived(arrival === undefined ? undefined : Math.round((arrival - departure) / 60000));
  const daylight = $derived(
    schedules.map((schedule) => {
      const arrival = schedule.at(-1);
      return arrival && arrivalDaylight(arrival.eta, arrival.point);
    }),
  );
  const selectedLight = $derived(daylight[selection]);
  type Forecast = Awaited<ReturnType<typeof passageWeather>>;
  const previousSamples = new Map<string, PassageReading>();
  let forecasts = $state.raw<{ departure: Forecast[number]; legs: Forecast }[]>([]);
  const forecast = $derived(forecasts[selection]?.legs ?? []);
  const strongestFoul = $derived.by(() => {
    let worst: { leg: number; value: number } | undefined;
    for (const [index, leg] of legs.entries()) {
      if (!leg.nm) continue;
      const value = forecast[index]?.current?.value;
      if (value === undefined) return;
      if (value <= -0.05 && (!worst || value < worst.value))
        worst = { leg: index + 1, value };
    }
    return worst;
  });
  function currentLabel(value?: number) {
    if (value === undefined) return '—';
    if (Math.abs(value) < 0.05) return '0.0 kn';
    return Math.abs(value).toFixed(1) + (value > 0 ? ' kn fair' : ' kn foul');
  }
  function peakAtArrival(
    readings: Forecast | undefined,
    field: 'wind' | 'gust' | 'wave',
  ) {
    let peak: { value: number; leg: number } | undefined;
    for (const [index, reading] of (readings ?? []).entries()) {
      const sample = reading[field];
      if (!sample) return undefined;
      if (!peak || sample.value > peak.value)
        peak = { value: sample.value, leg: index + 1 };
    }
    return peak;
  }
  function routeArea(route: Point[]) {
    const xs = route.map(([lon]) => nearLongitude(lon, route[0][0]));
    const ys = route.map(([,lat]) => lat);
    return forecastArea([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]);
  }
  const peakFields = [
    { field: 'wind', label: 'Sustained wind', unit: 'kn' },
    { field: 'gust', label: 'Gust', unit: 'kn' },
    { field: 'wave', label: 'Waves', unit: 'm' },
  ] as const;
  onMount(() => {
    listResources('waypoints')
      .then((values) => (marks = waypointLocations(values)))
      .catch(() => {
        /* Routes without a catalogue use numbered endpoints. */
      });
    listResources('routes')
      .then((values) => {
        routes = values;
        if (preferredRoute && !Object.hasOwn(values, preferredRoute)) {
          error = 'The selected route is no longer in the catalogue.';
        } else {
          id = preferredRoute || Object.keys(values)[0] || '';
        }
      })
      .catch(() => (error = 'Routes unavailable'));
  });
  $effect(() => {
    const route = session.publicWeather ? points : undefined;
    manifest = undefined;
    forecastError = '';
    if (route && !route.length) return;
    let current: AbortController | undefined;
    async function refreshManifest() {
      current?.abort();
      const request = new AbortController();
      current = request;
      try {
        const next = route
          ? await publicForecast(routeArea(route), request.signal)
          : await loadManifest(AbortSignal.any([request.signal,AbortSignal.timeout(8000)]));
        if (request.signal.aborted) return;
        previousSamples.clear();
        manifest = next;
        forecastError = '';
      } catch {
        if (!request.signal.aborted && !route && !manifest) {
          session.weatherFallback = true;
          session.publicWeather = true;
          return;
        }
        if (!request.signal.aborted)
          forecastError = manifest
            ? 'Forecast refresh failed · showing last run'
            : 'Forecast unavailable';
      }
    }
    void refreshManifest();
    const timer = setInterval(refreshManifest, 15 * 60000);
    return () => {
      clearInterval(timer);
      current?.abort();
    };
  });
  $effect(() => {
    forecasts = [];
    const count = baseLegs.length;
    if (!manifest || !count) return;
    const c = new AbortController();
    const samples = schedules.flatMap((schedule, index) => [
      { point: points[0], nm: 0, bearing: schedule[0].bearing, eta: start + departureOptions[index].hours * 3600000 },
      ...schedule,
    ]);
    passageWeather(samples, manifest, c.signal, previousSamples).then(
      (next) => {
        if (!c.signal.aborted)
          forecasts = departureOptions.map((_, i) => {
            const first = i * (count + 1);
            return { departure: next[first], legs: next.slice(first + 1, first + count + 1) };
          });
      },
    );
    return () => c.abort();
  });
</script>

<aside class={[sheet, 'plan-panel']} aria-label="Passage planning">
  <PanelHeading title="Passage planning" icon={SheetIcon}>
    <button disabled={activating} onclick={onexit}>Done</button>
  </PanelHeading>
  <h2 data-review-id={id}>{routes[id]?.name ?? id}</h2>
  {#if !Object.keys(routes).length && !error}<p>
      Save a route on the chart to compare departures.
    </p>{/if}
  {#if id && geometryIssue}<p role="status">{geometryIssue}</p>{/if}
  {#if id && id === preferredRoute && draftChanged}<p>
      Comparing the saved route. You have unsaved edits.
    </p>{/if}
  <div class="plan-actions">
  <button disabled={!points.length} onclick={onchart}>View on chart</button>
  {#if id}<button
      disabled={activating || editorBusy || !editablePoints}
      onclick={() => onedit(id, routes[id])}
    >
      Edit route
    </button>
    {#if signalK.readOnly}
      <small>OpenPlotter · Read-only{selectedRouteActive ? ' · Route active' : ''}</small>
    {:else if selectedRouteActive}
      <p>Route active</p>
      {#if stopRequested}
        <button disabled={activating} onclick={() => changeCourse(true)}>Confirm stop route</button>
        <button disabled={activating} onclick={() => (stopRequested = false)}>Keep following</button>
      {:else}
        <button disabled={activating} onclick={() => { activation = ''; stopRequested = true; }}>Stop following route</button>
      {/if}
    {:else}
      <button class="start-course" disabled={activating || !points.length} onclick={() => changeCourse()}>Activate route</button>
    {/if}
    <div role="status" class="course-status">{activation}</div>
  {/if}
  </div>
  <label>
    Boat speed (kn)<input type="number" min=".1" step=".1" bind:value={speed} />
  </label>
  <label>
    Departure<select bind:value={offset}>
      {#each departureOptions as option}
        <option value={option.hours}>{option.label}</option>
      {/each}
    </select>
  </label>
  {#if routeLegs.length}
    <dl class="passage-summary" aria-label="Selected passage summary">
      <div><dt>Total distance</dt><dd>{distance.toFixed(2)} nm</dd></div>
      <div><dt>Time under way</dt><dd>
        {#if minutes === undefined}—{:else if minutes >= 60}{Math.floor(minutes / 60)} h {minutes % 60} min{:else}{minutes} min{/if}
      </dd></div>
      <div><dt>Departure UTC</dt><dd>{arrivalClock.format(departure)}</dd></div>
      <div><dt>Arrival UTC</dt><dd>{arrival === undefined ? '—' : arrivalClock.format(arrival)}</dd></div>
    </dl>
  {/if}
  {#if manifest}
    <p>{manifest.retrieved && session.weatherFallback ? 'Public fallback · ' : ''}{manifest.source}{manifest.retrieved ? " · Fetched "+weatherTime(manifest.retrieved) : ""}{manifest.cached ? ' · Cached run' : ''}</p>
    {#if runs.size}<details>
      <summary>Forecast issue times</summary>
      {#each runs as [run, labels]}
        {@const age = forecastAge(run, now)}
        <p>{labels.join(', ')} · {weatherTime(run) ?? 'Issue time unknown'}{age ? ' · ' + age : ''}</p>
      {/each}
    </details>{/if}
    {#if staleFields.length}<p role="status">Stale run ({staleFields.join(', ')})</p>{/if}
  {/if}
  {#if legs.length}
    {#if manifest}
      {#key id}
        <RouteWindows {session} {onlocate} {points} {speed} {start} {manifest} options={departureOptions} bind:offset />
      {/key}
    {/if}
    <table aria-label="Departure comparison">
      <thead>
        <tr>
          <th scope="col">Leave</th><th scope="col">Arrival UTC</th><th
            scope="col"
          >
            Arrival wind peak
          </th><th scope="col">Daylight left</th>
        </tr>
      </thead>
      <tbody>
        {#each departureOptions as option, i}
          <tr class:chosen={i === selection}>
            <th scope="row">
              <button class="departure-choice" aria-pressed={i === selection}
                onclick={() => (offset = option.hours)}>{option.label}</button>
            </th>
            <td>{arrivalClock.format(schedules[i].at(-1)!.eta)}</td>
            <td>
              {peakAtArrival(forecasts[i]?.legs, 'wind')?.value.toFixed(1) ?? '—'} kn
            </td>
            <td>{daylight[i]?.summary}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <table aria-label="Peak conditions at leg arrivals">
      <caption>Peak conditions at leg arrivals</caption>
      <thead>
        <tr>
          <th scope="col">Forecast</th><th scope="col">Peak</th><th scope="col">
            Leg
          </th>
        </tr>
      </thead>
      <tbody>
        {#each peakFields as item}
          {@const peak = peakAtArrival(forecast, item.field)}
          <tr>
            <th scope="row">{item.label}</th>
            <td>{peak ? peak.value.toFixed(1) + ' ' + item.unit : '—'}</td>
            <td>{peak?.leg ?? '—'}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if strongestFoul}
      <p>
        <b>Strongest foul current</b> · Leg {strongestFoul.leg} · {currentLabel(
          strongestFoul.value,
        )}
      </p>
    {/if}
    {#if selectedLight}
      <p aria-label="Destination daylight">
        {#if selectedLight.sunrise || selectedLight.sunset}
          At destination ·
          {#if selectedLight.sunrise}sunrise {arrivalClock.format(
              selectedLight.sunrise,
            )} UTC{/if}
          {#if selectedLight.sunrise && selectedLight.sunset}
            ·
          {/if}
          {#if selectedLight.sunset}sunset {arrivalClock.format(
              selectedLight.sunset,
            )} UTC{/if}
        {:else}
          At destination · {selectedLight.summary}
        {/if}
      </p>
    {/if}
  {/if}
  <PassageWind {endpointNames} {legs} {forecast} departure={forecasts[selection]?.departure} />
  {#each legs as row, i}
    {@const weather = forecast[i]}
    <article class="instrument-group">
      <h2>Leg {i + 1} · {endpointNames[i]} → {endpointNames[i + 1]}</h2>
      <b>{formatLeg(row)}</b>
      <p>ETA {arrivalClock.format(row.eta)} UTC</p>
      <p>
        Wind {weather?.wind?.value.toFixed(1) ?? '—'} kn · Gust {weather?.gust?.value.toFixed(
          1,
        ) ?? '—'} kn · Waves {weather?.wave?.value.toFixed(1) ?? '—'} m
      </p>
      {#if weather?.wind?.windFrom !== undefined}
        <p>Wind from {formatTrueBearing(weather.wind.windFrom)}</p>
      {/if}
      <p>Current along leg · {currentLabel(weather?.current?.value)}</p>
      {#if weather?.current?.cached || weather?.wind?.cached || weather?.gust?.cached || weather?.wave?.cached}<small>
          Includes cached forecast
        </small>{/if}
    </article>
  {/each}
  <span role="status">
    {[error, forecastError].filter(Boolean).join(' · ')}
  </span>
</aside>

<style>

  .plan-actions button.start-course {background:#12665f;color:white;font-weight:bold;padding:10px 16px}
  .course-status:not(:empty) { margin-top: 0.6rem; }
  .passage-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem 1rem;
    padding-block: 0.75rem;
    border-block: 1px solid #82969655;
  }
  dl.passage-summary > div { display: block; border: 0; padding: 0; }
  .passage-summary dt { font-size: 0.8rem; }
  .passage-summary dd { margin: 0.2rem 0 0; font-weight: 700; font-variant-numeric: tabular-nums; }
  h2 {
    overflow-wrap: anywhere;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 0 0 12px;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }
  caption {
    text-align: left;
    font-weight: 700;
    margin-bottom: 4px;
  }
  th,
  td {
    padding: 6px 4px;
    text-align: left;
    border-bottom: 1px solid #82969655;
  }
  th:last-child,
  td:last-child {
    text-align: right;
  }
  .departure-choice {
    min-height: 44px;
    min-width: 44px;
    padding: 0.25rem 0.4rem;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid #829696;
    border-radius: 0.4rem;
    cursor: pointer;
  }
  .departure-choice[aria-pressed='true'] {
    border-color: currentColor;
    box-shadow: inset 0 0 0 1px currentColor;
  }
  .chosen {
    background: #468e861f;
  }
</style>
