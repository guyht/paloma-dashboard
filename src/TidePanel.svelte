<script lang="ts">
  import PanelHeading, { sheet } from './PanelHeading.svelte';
  import { Waves as SheetIcon } from '@lucide/svelte';
  import TideCurve from './TideCurve.svelte';
  import { leg, validPoint } from './routes.svelte';
  import {
    tideAt,
    predictedRange,
    increasingTimeline,
    lowestTideTomorrow,
    type Level,
    type TideStation,
  } from './tides';
  import type { Point } from './traffic';
  let {
    position,
    now,
    depth,
    preferred = $bindable(),
    onstation,
    onlocate,
  }: {
    position?: Point;
    now: number;
    depth?: number;
    preferred?: string;
    onstation: (station?: TideStation) => void;
    onlocate: () => void;
  } = $props();
  const base =
    import.meta.env.VITE_TIDE_ORIGIN || 'https://api.openwaters.io/tides';
  let sites = $state.raw<TideStation[]>([]),
    station = $state(''),
    series = $state.raw<Level[]>([]),
    events = $state.raw<(Level & { high: boolean })[]>([]),
    datum = $state(''),
    error = $state(''),
    loading = $state(true);
  const dayStart = $derived(Math.floor(now / 86400000) * 86400000);
  let retry = $state(0);
  let location = $state<Point>();
  $effect(() => {
    if (position && (!location || leg(location, position).nm >= 10))
      location = [...position];
  });
  async function json(url: string, signal: AbortSignal) {
    const res = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (!res.ok) throw Error('Tide predictions unavailable');
    return res.json();
  }
  $effect(() => {
    const p = location;
    if (!p) return;
    const c = new AbortController();
    sites = [];
    station = '';
    loading = true;
    error = '';
    series = [];
    events = [];
    json(
      base +
        '/stations?' +
        new URLSearchParams({
          longitude: String(p[0]),
          latitude: String(p[1]),
          maxDistance: '100',
          maxResults: '5',
        }),
      c.signal,
    )
      .then((list: TideStation[]) => {
        if (c.signal.aborted) return;
        const nearby = list.filter(
          (s) =>
            s &&
            typeof s.name === 'string' &&
            s.name.trim() &&
            s.predictions !== false &&
            /^[\w-]+\/[\w.-]+$/.test(s.id) &&
            validPoint([s.longitude, s.latitude]) &&
            leg(p, [s.longitude, s.latitude]).nm * 1.852 <= 100,
        );
        sites = nearby.sort(
          (a, b) =>
            leg(p, [a.longitude, a.latitude]).nm -
            leg(p, [b.longitude, b.latitude]).nm,
        );
        station =
          sites.find((s) => s.id === preferred)?.id ?? sites[0]?.id ?? '';
        if (!station) {
          loading = false;
          error = 'No nearby tide station';
        }
      })
      .catch(() => {
        if (!c.signal.aborted) {
          loading = false;
          error = 'Tide stations unavailable';
        }
      });
    return () => c.abort();
  });
  $effect(() => {
    const id = station;
    void retry;
    if (!id) return;
    const c = new AbortController(),
      now = Date.now();
    const query =
      '?' +
      new URLSearchParams({
        start: new Date(now - 3600000).toISOString(),
        end: new Date(now + 48 * 3600000).toISOString(),
        units: 'meters',
      });
    const extremesQuery = new URLSearchParams(query);
    extremesQuery.set('start', new Date(dayStart).toISOString());
    const path = base + '/stations/' + id;
    loading = true;
    error = '';
    series = [];
    events = [];
    Promise.all([
      json(path + '/timeline' + query, c.signal),
      json(path + '/extremes?' + extremesQuery, c.signal),
    ])
      .then(([t, e]) => {
        if (c.signal.aborted) return;
        if (
          t.station?.id !== id ||
          e.station?.id !== id ||
          !t.datum ||
          t.datum !== e.datum ||
          t.units !== 'meters' ||
          e.units !== 'meters'
        )
          throw Error();
        const valid = (v: Level) =>
          Number.isFinite(v.level) && Number.isFinite(Date.parse(v.time));
        if (
          !Array.isArray(t.timeline) ||
          !increasingTimeline(t.timeline) ||
          !Array.isArray(e.extremes) ||
          !e.extremes.every(
            (v: Level & { high?: boolean; low?: boolean }) =>
              valid(v) &&
              (typeof v.high === 'boolean' || typeof v.low === 'boolean') &&
              v.high !== v.low,
          )
        )
          throw Error();
        series = t.timeline;
        events = e.extremes
          .map((v: Level & { high?: boolean; low?: boolean }) => ({
            ...v,
            high: v.high ?? !v.low,
          }))
          .sort(
            (a: Level, b: Level) => Date.parse(a.time) - Date.parse(b.time),
          );
        datum = t.datum;
        loading = false;
      })
      .catch(() => {
        if (!c.signal.aborted) {
          error = 'Tide predictions unavailable';
          loading = false;
        }
      });
    return () => c.abort();
  });
  const range = $derived(predictedRange(events, dayStart));
  const current = $derived(tideAt(series, now));
  const upcoming = $derived(events.filter((e) => Date.parse(e.time) >= now));
  const nextLow = $derived(upcoming.find((e) => !e.high));
  const nextHigh = $derived(upcoming.find((e) => e.high));
  const tomorrowLow = $derived(lowestTideTomorrow(upcoming, now));
  const eventTime = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const selectedSite = $derived(sites.find((s) => s.id === station));
  $effect(() => {
    onstation(selectedSite);
    return () => onstation(undefined);
  });
  const inStationArea = $derived(
    position &&
      selectedSite &&
      leg(position, [selectedSite.longitude, selectedSite.latitude]).nm *
        1.852 <=
        100,
  );
  const keelAtDatum = $derived(
    current && inStationArea && depth !== undefined
      ? depth - current.height
      : undefined,
  );
</script>

<aside class={[sheet, 'plan-panel']} aria-label="Tide predictions">
  <PanelHeading title="Tides" icon={SheetIcon}/>
  {#if sites.length}<label>
      Tide station<select
        bind:value={station}
        onchange={(event) => (preferred = event.currentTarget.value)}
      >
        {#each sites as s}<option value={s.id}>
            {s.name} · {position
              ? leg(position, [s.longitude, s.latitude]).nm.toFixed(1)
              : '—'} nm
          </option>{/each}
      </select>
    </label>
    {#if selectedSite}<div class="plan-actions">
        <button onclick={onlocate}>Locate station</button>
      </div>{/if}
  {/if}
  {#if series.length >= 2}
    {#if current}
      <p>
        <strong>Height now · {current.height.toFixed(2)} m</strong><br />
        {#if current.rate !== undefined}{Math.abs(current.rate) < 0.005
            ? 'Steady'
            : current.rate > 0
              ? 'Rising'
              : 'Falling'} · {Math.abs(current.rate).toFixed(2)} m/h{/if}
      </p>
    {/if}
    <p>Predicted range today (UTC) · <strong>{range === undefined ? 'Unavailable' : range.toFixed(2) + ' m'}</strong></p>
    {#if nextHigh}
      <p>
        <strong>
          Next high · {eventTime.format(Date.parse(nextHigh.time))} UTC
        </strong><br />{nextHigh.level.toFixed(2)} m above {datum}
      </p>
    {/if}
    {#if nextLow}
      <h2>At this position</h2>
      <p>
        Depth below keel · {depth === undefined
          ? 'Awaiting sounder'
          : depth.toFixed(1) + ' m'}
      </p>
      {#if keelAtDatum !== undefined}
        <p>
          <strong>
            Estimated at next low · {(keelAtDatum + nextLow.level).toFixed(1)} m
          </strong>
          · {eventTime.format(Date.parse(nextLow.time))} UTC<br />
          {#if tomorrowLow && tomorrowLow.time !== nextLow.time}
            <strong>
              Estimated at tomorrow’s lowest tide · {(
                keelAtDatum + tomorrowLow.level
              ).toFixed(1)} m
            </strong>
            · {eventTime.format(Date.parse(tomorrowLow.time))} UTC<br />
          {:else if tomorrowLow}
            Tomorrow’s lowest predicted tide.<br />
          {/if}
          Assumes the boat stays here and the tide follows the station prediction.
        </p>
      {/if}
    {/if}
    <TideCurve {series} {events} {now} {datum} station={selectedSite} />
    <small class="wrap-anywhere">
      {selectedSite?.attribution}
    </small>
  {:else}<p role="status">
      {!position
        ? 'Awaiting vessel fix'
        : error || (loading ? 'Loading tide predictions' : 'No predictions')}
    </p>
    {#if error && position}<button
        onclick={() => {
          if (station) retry++;
          else if (position) location = [...position];
        }}
      >
        Retry {station ? 'predictions' : 'station search'}
      </button>{/if}
  {/if}
</aside>
