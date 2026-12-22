<script lang="ts">
  import { ChartNoAxesCombined, LocateFixed, X } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import { compareWindows, metrics, routeProfile, type WindowRow } from './lens';
  import { cellAt, loadFrame, weatherTime, type Grid, type Layer, type Manifest } from './weather';
  import type { Point } from './traffic';

  let { session, onlocate, points, speed, start, manifest, options, offset = $bindable() }: {
    session: ChartSession; onlocate: (point: Point) => void;
    points: Point[]; speed: number; start: number; manifest: Manifest;
    options: {hours: number; label: string}[]; offset: number;
  } = $props();
  let opened = $state(false), retry = $state(0), cursor = $state(0);
  let focus = $state<number>();
  let rows = $state.raw<WindowRow[]>();
  let error = $state(false);
  const path = $derived(routeProfile(points, speed));
  const outside = $derived(path && !path.points.some(point => metrics.some(key => {
    const layer = manifest.layers[key];
    return layer && cellAt(layer, point) !== null;
  })));
  const current = $derived(rows?.find(row => row.offset === offset));
  const metric = ['Wind', 'Gust', 'Sea'];
  const ink = ['#75ead2', '#ffc177', '#93caff'];
  const unit = ['kn', 'kn', 'm'];
  const grids = new WeakMap<Layer['frames'][number], Grid>();
  const read: typeof loadFrame = async (layer, index, signal) => {
    const frame = layer.frames[index];
    const grid = grids.get(frame) ?? await loadFrame(layer, index, signal);
    if (!grid.cached && !signal.aborted) grids.set(frame, grid);
    return grid;
  };
  function fmt(value: number | null) { return value === null ? '—' : value.toFixed(1); }
  function where(i: number) {
    if (!path || !i) return 'Start · Leg ' + (path?.legs[1] ?? 1);
    const name = 'Leg ' + path.legs[i];
    if (i === path.points.length - 1) return 'Arrival · ' + name;
    return name + (path.fractions[i] === 1 ? ' · end' : ' · ' + Math.round(100 * path.fractions[i]) + '%');
  }
  const sample = $derived(current?.points[cursor]);
  // Publish the exact sampled position, not the nearest grid cell or waypoint.
  $effect(() => {
    const point = path?.points[cursor];
    if (!opened || !sample || !point || outside || !manifest.layers.wind) return;
    const j = focus ?? 0;
    const value = sample.values[j];
    session.routeProbe = {
      point, place: where(cursor), eta: sample.eta,
      reading: value == null ? `${metric[j]} unavailable` : `${metric[j]} ${fmt(value)} ${unit[j]}`,
      accent: value == null ? '#d0dce0' : ink[j],
    };
    return () => { session.routeProbe = undefined; };
  });
  function peak(j: number) {
    if (!current || current.max[j] == null) return;
    cursor = current.points.findIndex(point => point.values[j] === current?.max[j]);
    focus = j;
  }
  const coverage = $derived(current?.points.filter(p => p.values.every(v => v != null)).length ?? 0);
  const missing = $derived(rows?.some(row => row.max.some(v => v === null)));
  const maxima = $derived(metric.map((_, j) => Math.max(1, ...(current?.points.map(p => p.values[j] ?? 0) ?? []))));
  $effect(() => { void path; cursor = 0; focus = undefined; });
  $effect(() => {
    const line = path, feed = manifest, base = start;
    void retry;
    if (!opened || !line || !feed.layers.wind || outside) { rows = undefined; return; }
    const controller = new AbortController();
    rows = undefined;
    error = false;
    const timer = setTimeout(() => {
      compareWindows(feed, line, base, base, options.map(o => o.hours), read, controller.signal)
        .then(next => { if (!controller.signal.aborted) rows = next; })
        .catch(() => { if (!controller.signal.aborted) error = true; });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  });
</script>

<section aria-label="Along the route" class="rounded-xl bg-[#0b2833] text-[#e8f6f7] p-3 my-3 text-xs">
  {#if !manifest.layers.wind}
    <b>Route scan unavailable</b><div>This forecast has no wind timeline.</div>
  {:else if outside}
    <b class="text-sm text-[#ffd08d]">Outside this forecast area</b>
    <div class="text-[#c2dbe1]">None of the route samples fall inside the available wind, gust or sea grids.</div>
  {:else if !opened}
    <button class="flex items-center gap-2 text-left w-full min-h-11 bg-transparent! text-inherit! border-0! p-0!" onclick={() => opened = true} aria-label="Scan between waypoints">
      <ChartNoAxesCombined size={22} color="#79e0cd" />
      <span><b class="block text-sm">Scan between waypoints</b><span class="text-[#c2dbe1]">Compare wind, gusts and seas en route</span></span>
    </button>
  {:else}
    <div class="flex justify-between items-center gap-1">
      <div><b class="text-sm text-[#77ead2]">Along the route</b><div>Sampled peaks · fixed {speed} kn</div></div>
      <button class="grid place-items-center size-11 bg-transparent! text-inherit! border-0!" aria-label="Close route scan" onclick={() => opened = false}><X size={17}/></button>
    </div>
    {#if !path}
      <div role="status">No moving legs or too many samples. Check the speed and route length.</div>
    {:else if error}
      <div role="status">Forecast scan unavailable</div>
    {:else if rows && current && sample}
      <div class="grid grid-cols-4 text-center text-[11px] text-[#c4dbe1] mb-1">
        <span>Leave</span>{#each metric as name, j}<span>{name} {unit[j]}</span>{/each}
      </div>
      {#each rows as row}
        <button aria-label={'Inspect departure +' + row.offset + ' h'} aria-pressed={row === current}
          class="grid! grid-cols-4 items-center w-full min-h-11 mb-1 p-0! rounded-lg border-0! text-inherit! bg-[#173b48]! aria-pressed:bg-[#235a60]! aria-pressed:ring-1 aria-pressed:ring-[#75ead2]"
          onclick={() => offset = row.offset}>
          <b class="text-xs">{row.offset ? '+' + row.offset + ' h' : 'Now'}</b>
          {#each row.max as n,j}<span class="font-mono text-[13px]" style:color={ink[j]}>{fmt(n)}</span>{/each}
        </button>
      {/each}
      <div class="flex flex-wrap justify-between items-center gap-1 mt-3 mb-1"><strong>{where(cursor)}</strong><span>{cursor + 1} of {path.points.length} samples</span></div>
      {#if focus !== undefined && current.max[focus] !== null && sample.values[focus] === current.max[focus]}
        <div class="font-semibold" style:color={ink[focus]}>{metric[focus]} peak · {fmt(current.max[focus])} {unit[focus]}</div>
      {/if}
      <div class="flex items-center justify-between gap-1 text-[#c2dbe1]">
        <div><div>ETA · {weatherTime(sample.eta)}</div>
          <div>Model · {weatherTime(sample.valid) ?? 'No matching frame'}</div></div>
        <button aria-label="Locate sample on chart" title="Locate sample on chart"
          class="grid! place-items-center shrink-0 size-11 p-0! rounded-lg bg-[#173b48]! text-[#75ead2]! border-0!"
          disabled={session.measuring} onclick={() => { if (path) onlocate(path.points[cursor]); }}>
          <LocateFixed size={20} />
        </button>
      </div>
      <div class="relative my-2">
        {#each metric as name,j}
          <button class="flex! w-full min-h-11 items-center gap-2 p-0! bg-transparent! border-0! text-left" style:color={ink[j]}
            aria-label={'Find peak ' + metric[j].toLowerCase()} disabled={current.max[j] === null} onclick={() => peak(j)}>
            <span class="w-8 text-[11px]">{name}</span>
            <svg aria-hidden="true" class="flex-1 min-w-0 h-6" viewBox={'0 0 ' + path.points.length + ' 24'} preserveAspectRatio="none">
              {#each current.points as point,i}
                {@const v = point.values[j]}
                {@const h = v === null ? 2 : Math.max(1,21 * v / maxima[j])}
                <rect x={i + .06} y={v === null ? 11 : 23-h} width="0.88" height={h} fill={v === null ? '#b5c1c7' : ink[j]} opacity={i === cursor ? 1 : .54} />
              {/each}
              <rect x={cursor} width="1" height="24" fill="none" stroke="white" vector-effect="non-scaling-stroke" />
            </svg>
            <b class="w-16 text-right font-mono">{fmt(sample.values[j])} {unit[j]}</b>
          </button>
        {/each}
        <input class="w-full! min-h-11! p-0! accent-[#75ead2]" type="range" aria-label="Inspect route sample" aria-valuetext={where(cursor) + ' ' + weatherTime(sample.eta)} min="0" max={path.points.length - 1} step="1" bind:value={cursor}/>
      </div>
      <div class="text-[#c2dbe1]">{coverage}/{path.points.length} complete · drag to inspect or tap a graph for its peak. One bar per sample, up to 3 h apart. Independent scales.</div>
      {#if missing}<div class="mt-1 text-[#ffd08d]">Grey or — means missing coverage or no matching fresh run. Incomplete peaks withheld.</div>{/if}
      {#if rows.some(row => row.cached)}<div>Includes cached forecast</div>{/if}
    {:else}
      <div role="status">Checking the legs…</div>
    {/if}
    {#if error || rows?.some(row => row.failed)}<button class="min-h-11 text-inherit! bg-transparent!" onclick={() => retry++}>Retry missing frames</button>{/if}
  {/if}
</section>
