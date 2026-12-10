<script lang="ts">
  import { leg, validPoint } from './routes.svelte';
  import { tideAt, increasingTimeline, type Level } from './tides';
  import type { Point } from './traffic';
  interface Station {
    id: string;
    name: string;
    longitude: number;
    latitude: number;
    predictions?: boolean;
    attribution?: string;
  }
  let {
    position,
    now,
    depth,
  }: { position?: Point; now: number; depth?: number } = $props();
  const base =
    import.meta.env.VITE_TIDE_ORIGIN || 'https://api.openwaters.io/tides';
  let sites = $state.raw<Station[]>([]),
    station = $state(''),
    series = $state.raw<Level[]>([]),
    events = $state.raw<(Level & { high: boolean })[]>([]),
    datum = $state(''),
    error = $state(''),
    loading = $state(true);
  let location = $state<Point>();
  $effect(() => {
    if (position && !location) location = [...position];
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
      .then((list: Station[]) => {
        if (c.signal.aborted) return;
        sites = list.filter(
          (s) =>
            s.predictions !== false &&
            /^[\w-]+\/[\w.-]+$/.test(s.id) &&
            validPoint([s.longitude, s.latitude]) &&
            leg(p, [s.longitude, s.latitude]).nm * 1.852 <= 100,
        );
        station = sites[0]?.id ?? '';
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
    const path = base + '/stations/' + id;
    loading = true;
    error = '';
    series = [];
    events = [];
    Promise.all([
      json(path + '/timeline' + query, c.signal),
      json(path + '/extremes' + query, c.signal),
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
  const current = $derived(tideAt(series, now));
  const upcoming = $derived(events.filter((e) => Date.parse(e.time) >= now));
  const nextLow = $derived(upcoming.find((e) => !e.high));
  const selectedSite = $derived(sites.find((s) => s.id === station));
  const inStationArea = $derived(
    position &&
      selectedSite &&
      leg(position, [selectedSite.longitude, selectedSite.latitude]).nm *
        1.852 <=
        100,
  );
  const clearance = $derived(
    current && nextLow && inStationArea && depth !== undefined
      ? depth + nextLow.level - current.height
      : undefined,
  );
  const cursorX = $derived(
    current && series.length
      ? (300 * (now - Date.parse(series[0].time))) /
          (Date.parse(series.at(-1)!.time) - Date.parse(series[0].time))
      : undefined,
  );
  const graph = $derived.by(() => {
    if (series.length < 2) return;
    const min = Math.min(...series.map((p) => p.level)),
      max = Math.max(...series.map((p) => p.level)),
      start = Date.parse(series[0].time),
      span = Date.parse(series.at(-1)!.time) - start;
    const line = series
      .map(
        (p, i) =>
          (i === 0 ||
          Date.parse(p.time) - Date.parse(series[i - 1].time) > 3600000
            ? 'M'
            : 'L') +
          ((Date.parse(p.time) - start) / span) * 300 +
          ',' +
          (80 - ((p.level - min) / Math.max(0.01, max - min)) * 72),
      )
      .join(' ');
    return { line, min, max, start, end: start + span };
  });
  const axisTime = (time: number) =>
    new Date(time).toLocaleString(undefined, {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
</script>

<aside class="plan-panel" aria-label="Tide predictions">
  <h1>Tides</h1>
  {#if sites.length}<label>
      Tide station<select bind:value={station}>
        {#each sites as s}<option value={s.id}>{s.name}</option>{/each}
      </select>
    </label>{/if}
  {#if graph}
    {#if current}
      <p>
        <strong>Height now · {current.height.toFixed(2)} m</strong><br />
        {Math.abs(current.rate) < 0.005
          ? 'Steady'
          : current.rate > 0
            ? 'Rising'
            : 'Falling'} · {Math.abs(current.rate).toFixed(2)} m/h
      </p>
    {/if}
    {#if nextLow}
      <h2>At this position</h2>
      <p>
        Depth below keel · {depth === undefined
          ? 'Awaiting sounder'
          : depth.toFixed(1) + ' m'}
      </p>
      {#if clearance !== undefined}
        <p>
          <strong>Estimated at next low · {clearance.toFixed(1)} m</strong><br
          />
          Assumes the boat stays here and the tide follows the station prediction.
        </p>
      {/if}
    {/if}
    <p>Predicted height · metres above {datum}</p>
    <svg
      viewBox="-30 -12 338 116"
      role="img"
      aria-label="Predicted tide heights"
    >
      {#if cursorX !== undefined}
        <line
          x1={cursorX}
          x2={cursorX}
          y1="0"
          y2="84"
          stroke="currentColor"
          stroke-dasharray="3 3"
        >
          <title>Now</title>
        </line>
      {/if}
      <g class="tide-axis" fill="currentColor">
        <text x="-4" y="10" text-anchor="end">{graph.max.toFixed(1)}</text>
        {#if graph.min !== graph.max}<text x="-4" y="82" text-anchor="end">
            {graph.min.toFixed(1)}
          </text>{/if}
        <text x="0" y="100">{axisTime(graph.start)}</text>
        <text x="300" y="100" text-anchor="end">{axisTime(graph.end)}</text>
        {#if cursorX !== undefined}<text x={Math.min(279, cursorX + 2)} y="-2">
            Now
          </text>{/if}
      </g>
      <path d={graph.line} fill="none" stroke="#37768c" stroke-width="2" />
    </svg>
    {#each upcoming.slice(0, 6) as e}<p>
        <b>{e.high ? 'High' : 'Low'} · {e.level.toFixed(2)} m</b> · {new Date(
          e.time,
        ).toLocaleString()}
      </p>{/each}<small>
      {selectedSite?.attribution}
    </small>
  {:else}<p role="status">
      {!position
        ? 'Awaiting vessel fix'
        : error || (loading ? 'Loading tide predictions' : 'No predictions')}
    </p>{/if}
</aside>

<style>
  svg {
    width: 100%;
    max-height: 130px;
  }
  .tide-axis {
    font:
      10px system-ui,
      sans-serif;
  }
</style>
