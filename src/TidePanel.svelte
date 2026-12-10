<script lang="ts">
  import { onMount } from 'svelte';
  import { leg, validPoint } from './routes.svelte';
  import type { Point } from './traffic';
  interface Station {
    id: string;
    name: string;
    longitude: number;
    latitude: number;
    predictions?: boolean;
    attribution?: string;
  }
  interface Level {
    time: string;
    level: number;
  }
  let { position }: { position?: Point } = $props();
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
          t.timeline.length < 2 ||
          !t.timeline.every(valid) ||
          !Array.isArray(e.extremes) ||
          !e.extremes.every(valid)
        )
          throw Error();
        series = t.timeline;
        events = e.extremes.filter((v: Level) => Date.parse(v.time) >= now);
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
  const graph = $derived.by(() => {
    if (series.length < 2) return '';
    const min = Math.min(...series.map((p) => p.level)),
      max = Math.max(...series.map((p) => p.level)),
      start = Date.parse(series[0].time),
      span = Date.parse(series.at(-1)!.time) - start;
    return series
      .map(
        (p) =>
          ((Date.parse(p.time) - start) / span) * 300 +
          ',' +
          (80 - ((p.level - min) / Math.max(0.01, max - min)) * 72),
      )
      .join(' ');
  });
</script>

<aside class="plan-panel" aria-label="Tide predictions">
  <h1>Tides</h1>
  {#if sites.length}<label>
      Tide station<select bind:value={station}>
        {#each sites as s}<option value={s.id}>{s.name}</option>{/each}
      </select>
    </label>{/if}
  {#if graph}<p>Predicted height · metres above {datum}</p>
    <svg viewBox="0 0 300 84" role="img" aria-label="Predicted tide heights">
      <polyline points={graph} fill="none" stroke="#37768c" stroke-width="2" />
    </svg>
    {#each events.slice(0, 6) as e}<p>
        <b>{e.high ? 'High' : 'Low'} · {e.level.toFixed(2)} m</b> · {new Date(
          e.time,
        ).toLocaleString()}
      </p>{/each}<small>
      {sites.find((s) => s.id === station)?.attribution}
    </small>
  {:else}<p role="status">
      {!position
        ? 'Awaiting vessel fix'
        : error || (loading ? 'Loading tide predictions' : 'No predictions')}
    </p>{/if}
</aside>
