<script lang="ts">
  import {
    ArrowUpRight,
    Clock3,
    Minus,
    Plus,
    Sun,
    Moon,
    X,
    MoveRight,
  } from '@lucide/svelte';
  import { getPosition } from 'suncalc';
  import { untrack } from 'svelte';
  import { compareWindows, transect, type WindowRow } from './lens';
  import { weatherTime, type Manifest, type loadFrame } from './weather';
  import type { Point } from './traffic';
  let {
    feed,
    boat,
    pin,
    reference,
    instant,
    now,
    load,
    onhour,
    onsamples,
  }: {
    feed: Manifest;
    boat: Point;
    pin?: Point;
    reference: number;
    instant?: number;
    now: number;
    load: typeof loadFrame;
    onhour: (h: number) => void;
    onsamples: (p?: Point[]) => void;
  } = $props();
  let origin = $state.raw<Point>();
  let speed = $state(6);
  let attempt = $state(0);
  let rows = $state.raw<WindowRow[]>();
  let failed = $state(false);
  const line = $derived(origin && transect(origin, pin ?? origin, speed));
  const passage = $derived(!!line?.nm);
  const minute = $derived(Math.floor(now / 60000));
  const fixedReference = $derived(instant === undefined ? undefined : reference);
  const offset = $derived(
    instant === undefined ? 0 : (instant - reference) / 3600000,
  );
  const selected = $derived(rows?.find((r) => r.offset === offset));
  const clock = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  function fmt(v: number | null, j: number) {
    return v == null ? '—' : v.toFixed(j === 2 ? 1 : 0);
  }
  function light(eta: number, point: Point) {
    return getPosition(new Date(eta), point[1], point[0]).altitude > 0;
  }
  $effect(() => {
    onsamples(passage ? line?.points : undefined);
    return () => onsamples(undefined);
  });
  $effect(() => {
    // Refresh once per minute, but sample the exact instant at frame boundaries.
    void minute;
    const path = line,
      source = feed,
      current = untrack(() => now),
      base = fixedReference ?? current;
    void attempt;
    rows = undefined;
    failed = false;
    if (!path) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      compareWindows(
        source,
        path,
        base,
        current,
        [0, 6, 12, 24],
        load,
        controller.signal,
      )
        .then((data) => {
          if (!controller.signal.aborted) rows = data;
        })
        .catch(() => {
          if (!controller.signal.aborted) failed = true;
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });
</script>

{#if !origin}
  <button
    class="launch deck:-order-3 flex items-center w-full justify-between gap-1 rounded-xl px-3 my-2 text-left"
    aria-label={pin ? 'Compare departures' : 'Compare six hour windows'}
    onclick={() => {
      origin = [...boat];
    }}
  >
    <span class="flex gap-2 items-center">
      {#if pin}<ArrowUpRight size={18} />{:else}<Clock3 size={17} />{/if}{pin
        ? 'Compare departures'
        : 'Compare 6h windows'}
    </span><MoveRight size={17} />
  </button>
  {#if !pin}<div
      class="deck:-order-2 text-xs text-center font-medium opacity-80 deck:hidden mb-2"
    >
      Tap the chart to explore a passage
    </div>{/if}
{:else if line}
  <section
    class="lens deck:-order-3 rounded-xl my-2 p-3 bg-[#0b2833] text-[#edfaf8]"
    aria-label="Departure comparison"
  >
    <div class="flex items-center justify-between gap-1">
      <div>
        <div
          class="uppercase tracking-widest text-[10px] font-bold text-[#7ce0ca]"
        >
          {passage ? 'Departure lab' : '6h windows'} · UTC
        </div>
        <div class="font-bold text-base">
          {passage ? `${line.nm.toFixed(1)} nm to pin` : 'At boat fix'}
        </div>
      </div>
      <button
        aria-label="Close comparison"
        onclick={() => (origin = undefined)}
      >
        <X size={17} />
      </button>
    </div>
    {#if passage}
      <div class="flex items-center justify-between my-1 gap-1">
        <button
          aria-label="Decrease planning speed"
          disabled={speed <= 1}
          onclick={() => (speed -= 0.5)}
        >
          <Minus size={16} />
        </button>
        <div class="text-center font-mono font-bold">
          {speed.toFixed(1)} kn
          <div class="text-[11px] text-[#b0cbd1]">
            {(line.duration / 3600000).toFixed(1)} h · fixed
          </div>
        </div>
        <button
          aria-label="Increase planning speed"
          disabled={speed >= 20}
          onclick={() => (speed += 0.5)}
        >
          <Plus size={16} />
        </button>
      </div>
    {/if}
    <div class="text-xs leading-snug text-[#c0d6dd]">
      {passage
        ? 'Boat fix → midpoint → pin. Samples only, not a route.'
        : 'Start, +3 h and +6 h at the opening fix.'}
    </div>
    <div class="text-[11px] font-semibold mt-3 mb-2 text-[#97cbbb]">
      Highest of 3 samples · kn / kn / m
    </div>
    {#if fixedReference !== undefined && Math.floor(fixedReference / 60000) !== minute}<div class="mb-1 text-xs">
        Offsets from {weatherTime(fixedReference)}
      </div>{/if}
    <div class="matrix text-[#c1d9e2] mb-1">
      <span>Start</span><span>Wind</span><span>Gust</span><span>Sea</span>
    </div>
    {#if rows}
      {#each rows as row}
        <button
          class="matrix w-full mb-1"
          aria-label={'Select departure +' + row.offset + ' h'}
          aria-pressed={row === selected}
          onclick={() => onhour(row.offset)}
        >
          <span>{row.offset ? '+' + row.offset + ' h' : 'Now'}</span>
          {#each row.max as n, j}
            <span class="relative font-mono text-sm">
              {fmt(n, j)}
              {#if n != null}<i
                  class="absolute h-[3px] rounded-full left-0 -bottom-1"
                  style:background={['#68e5c9', '#f5be72', '#88cfff'][j]}
                  style:width={(100 * n) /
                    Math.max(1, ...rows.map((r) => r.max[j] ?? 0)) +
                    '%'}
                ></i>{/if}
            </span>
          {/each}
        </button>
      {/each}
      {#if selected}
        {@const end = selected.points[2].eta}
        {@const sun = light(end, line.points[2])}
        <div class="text-xs mt-3 mb-1 font-medium">
          Start · {weatherTime(selected.points[0].eta)}
        </div>
        <div class="flex gap-1.5 items-center text-[13px] font-bold mb-3">
          {#if sun}<Sun color="#fbc97c" size={16} />{:else}<Moon
              color="#b8d5ff"
              size={16}
            />{/if}{passage ? 'ETA' : 'End'} · {weatherTime(end)}
        </div>
        <div class="text-[11px] text-[#b8d1db] mb-1">
          Sample · day & UTC · wind / gust / sea
        </div>
        {#each selected.points as sample, i}
          <div
            class="flex flex-wrap items-center justify-between gap-1 py-1 text-xs border-t border-solid border-x-0 border-b-0 border-white/10"
          >
            <span>
              {(passage
                ? ['Origin', 'Midpoint', 'Pin']
                : ['Start', '+3 h', '+6 h'])[i]}
            </span>
            <span title={weatherTime(sample.valid)}>
              {sample.valid ? clock.format(Date.parse(sample.valid)) : '—'}
            </span>
            <span class="font-mono">{sample.values.map(fmt).join(' / ')}</span>
          </div>
        {/each}
      {:else}<div class="text-xs">
          Choose a start to see all three samples.
        </div>{/if}
      {#if rows.some((r) => r.cached)}<div class="text-xs mt-2">
          Includes cached data
        </div>{/if}
      {#if rows.some((r) => r.max.includes(null))}<div
          class="text-xs mt-2 text-[#ffc277]"
        >
          — Incomplete coverage or no matching fresh run
        </div>{/if}
    {:else if !failed}<div role="status" class="py-6 text-sm">
        Sampling the forecast…
      </div>{/if}
    {#if failed || rows?.some((r) => r.failed)}<button
        class="mt-2 w-full"
        onclick={() => attempt++}
      >
        Retry missing frames
      </button>{/if}
  </section>
{/if}

<style>
  .launch,
  .lens button {
    min-height: 44px;
    min-width: 44px;
    border: 0;
    font-size: 13px;
    font-weight: 600;
  }
  .launch {
    background: #10595c;
    color: #f3fffc;
  }
  .lens button {
    display: grid;
    place-items: center;
    background: #1c414d;
    color: inherit;
    border-radius: 8px;
  }
  .lens button[aria-pressed='true'] {
    background: #1a535b;
    box-shadow: inset 0 0 0 1.5px #76e2ce;
  }
  .lens button:disabled {
    opacity: 0.4;
  }
  .matrix {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) repeat(3, minmax(0, 1fr));
    align-items: center;
    text-align: center;
    padding: 0;
    font-size: 11px;
  }
  button.matrix > span {
    width: 70%;
  }
</style>
