<script lang="ts">
  import WatchPlot from './WatchPlot.svelte';
  import { ArrowUp } from '@lucide/svelte';
  import {
    loadFrame, frameAt, forecastRunsDiffer, type Grid, type Layer,
    cellAt,
    intensity,
    fieldColor,
    nearestFrame,
    pointDirection,
    coversForecastTime,
    type Manifest,
    type Field,
  } from './weather';
  import { SvelteMap } from 'svelte/reactivity';
  import type { Point } from './traffic';
  let {
    field,
    source,
    point,
    timelineReference,
    instant,
    onhour,
    load = loadFrame,
    pinned = false,
  }: {
    field: Field;
    source: Manifest;
    point: Point;
    timelineReference: number;
    instant?: number;
    load?: typeof loadFrame;
    pinned?: boolean;
    onhour: (h: number) => void;
  } = $props();
  // Public forecasts embed their grids. On board, only fetch the visible
  // columns, with bounded concurrency and cancellation on a feed change.
  type Frame = Layer['frames'][number];
  let grids = $state.raw(new SvelteMap<Frame, Grid>());
  const cached = $derived([...grids.values()].some(g => g.cached));
  let failed = $state(false);
  let retry = $state(0);
  $effect(() => {
    const strip = frameArea;
    const primary = layer;
    const feed = source;
    const keys = new Set([display.direction, ...display.rows.map(([key]) => key)]);

    void retry;
    if (!strip || !primary || primary.retrieved) return;
    const loaded = new SvelteMap<Frame, Grid>();
    grids = loaded;
    failed = false;
    const controller = new AbortController();
    const seen = new Set<Frame>();
    const queue: Array<() => Promise<void>> = [];
    let active = 0;
    function pump() {
      while (active < 3 && queue.length && !controller.signal.aborted) {
        active++;
        void queue.shift()!().finally(() => { active--; pump(); });
      }
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || controller.signal.aborted) continue;
        const valid = entry.target.getAttribute('data-valid');
        if (!valid) continue;
        for (const key of keys) {
          const l = feed.layers[key];
          if (!l || forecastRunsDiffer(primary.run, l.run)) continue;
          const index = frameAt(l, valid);
          const frame = l.frames[index];
          if (!frame || frame.grid || seen.has(frame)) continue;
          seen.add(frame);
          queue.push(async () => {
            try {
              const grid = await load(l, index, AbortSignal.any([
                controller.signal, AbortSignal.timeout(12000),
              ]));
              if (!controller.signal.aborted) loaded.set(frame, grid);
            } catch {
              if (!controller.signal.aborted) failed = true;
            }
          });
        }
      }
      pump();
    });
    // Only re-observe when columns change frame, not on every clock tick.
    const watch = () => {
      observer.disconnect();
      strip.querySelectorAll('[data-valid]').forEach(button => observer.observe(button));
    };
    const changes = new MutationObserver(records => {
      if (records.some(r => r.target === strip || r.target === viewport || r.type === 'attributes')) watch();
    });
    changes.observe(strip, { childList: true, subtree: true, attributeFilter: ['data-valid'] });
    watch();
    return () => { controller.abort(); observer.disconnect(); changes.disconnect(); };
  });
  function reading(field: Field, time: number) {
    const l = source.layers[field];
    if (!l || forecastRunsDiffer(layer?.run,l.run) || !coversForecastTime(l, time)) return;
    const frame = l.frames[frameAt(l, new Date(time).toISOString())];
    const grid = frame && (frame.grid ?? grids.get(frame));
    const index = cellAt(l, point);
    if (!grid || index === null) return;
    return {
      speed: intensity(grid, index),
      bearing: pointDirection(l, grid, point, field),
    };
  }
  type Metric = [Field, string, number];
  function displayFor(field: Field): { direction: Field; rows: Metric[] } {
    if (field.startsWith('swell'))
      return {
        direction: 'swellDirection',
        rows: [
          ['swell', 'Swell m', 1],
          ['swellPeriod', 'Period s', 1],
          ['wave', 'Sea m', 1],
        ],
      };
    if (field.startsWith('wave'))
      return {
        direction: 'waveDirection',
        rows: [
          ['wave', 'Sea m', 1],
          ['wavePeriod', 'Period s', 1],
          ['swell', 'Swell m', 1],
        ],
      };
    if (field === 'current' || field === 'sst')
      return {
        direction: 'current',
        rows: [
          ['current', 'Flow kn', 1],
          ['sst', 'Sea °C', 1],
          ['wave', 'Sea m', 1],
        ],
      };
    if (field === 'precip' || field === 'pressure')
      return {
        direction: 'wind',
        rows: [
          ['precip', 'mm/h', 1],
          ['gust', 'Gust kn', 0],
          ['pressure', 'hPa', 0],
        ],
      };
    return {
      direction: 'wind',
      rows: [
        ['wind', 'Wind kn', 0],
        ['gust', 'Gust kn', 0],
        ['wave', 'Sea m', 1],
      ],
    };
  }
  const display = $derived(displayFor(field));
  const id = $props.id();
  const hourMs = 3600000;
  const dayFormat = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const selected = $derived(
    Math.round(((instant ?? timelineReference) - timelineReference) / hourMs),
  );
  const layer = $derived(source.layers[field]);
  const horizon = $derived(
    layer
      ? Math.min(
          168,
          Math.floor(
            (Date.parse(layer.frames.at(-1)!.valid) - timelineReference) /
              hourMs,
          ),
        )
      : -1,
  );

  // Keep a regular comparison grid, plus the exact hour chosen on the timeline.
  const hours = $derived.by(() => {
    const result = [];
    for (let h = 0; h <= horizon; h++) {
      if (h % 3 === 0 || h === selected || h === horizon) result.push(h);
    }
    return result;
  });

  function column(h: number) {
    const time = timelineReference + h * hourMs;
    const frame =
      layer && coversForecastTime(layer, time)
        ? layer.frames[nearestFrame(layer, time)]
        : undefined;
    const valid = frame ? new Date(frame.valid) : new Date(time);
    const vector = reading(display.direction, valid.getTime());
    const bearing =
      display.direction === 'wind' || display.direction === 'current'
        ? vector?.bearing
        : vector?.speed;
    return {
      h,
      valid: frame?.valid,
      day: h ? dayFormat.format(valid) : 'Now',
      clock: valid.toISOString().slice(11, 16),
      // Wind and waves report their origin. Arrows always show travel.
      angle:
        bearing == null
          ? null
          : (bearing + (display.direction === 'current' ? 0 : 180)) % 360,
      values: display.rows.map(([key, , precision]) => {
        const value = reading(key, valid.getTime())?.speed;
        return {
          value,
          text: value?.toFixed(precision) ?? '—',
          color: value == null ? undefined : fieldColor(key, value),
        };
      }),
    };
  }
  const outlook = $derived(hours.map(column));
  let frameArea = $state<HTMLDivElement>();
  // Hold the window until the shared cursor actually moves outside it. Moving
  // the slider bounds under a finger at +24 would turn one drag into two days.
  let start = $state(0);
  $effect(()=>{
    if(selected<start || selected>start+24 || start+24>horizon)
      start=Math.max(0, Math.min(Math.floor(selected/24)*24,horizon-24));
  });
  const trend = $derived(Array.from({length:9}, (_,i)=> {
    const row=column(start+i*3);
    const requested = timelineReference + row.h * hourMs;
    if (!row.valid || Math.abs(Date.parse(row.valid) - requested) > 1.5 * hourMs)
      return {
        ...row,
        valid: undefined,
        clock: new Date(requested).toISOString().slice(11, 16),
        values: row.values.map(v => ({ ...v, value: null, text: '—' })),
      };
    return row;
  }));
  let viewport = $state<HTMLDivElement>();

  function step(event: KeyboardEvent) {
    if (!(event.currentTarget instanceof HTMLButtonElement)) return;
    const button = event.currentTarget;
    const next =
      event.key === 'ArrowRight'
        ? button.nextElementSibling
        : event.key === 'ArrowLeft'
          ? button.previousElementSibling
          : null;
    if (next instanceof HTMLButtonElement) {
      event.preventDefault();
      next.focus({ preventScroll: true });
      next.click();
    }
  }

  // Follow scrubbing without moving the surrounding inspector or resetting a manual swipe.
  $effect(() => {
    const strip = viewport;
    const hour = selected;
    const end = horizon;
    if (!strip || hour < 0 || hour > end) return;
    const align = () => {
      const active = strip.querySelector('[aria-pressed="true"]');
      if (!active) return;
      const box = strip.getBoundingClientRect();
      const cell = active.getBoundingClientRect();
      if (cell.left < box.left - 1 || cell.right > box.right + 1) {
        strip.scrollLeft += cell.left - box.left - (box.width - cell.width) / 2;
      }
    };
    // A touch fling can continue after the timeline changes. Recheck at rest,
    // but give a fresh swipe, keyboard focus or wheel gesture priority.
    const events = new AbortController();
    const observer = new ResizeObserver(align);
    const stop = () => {
      events.abort();
      observer.disconnect();
    };
    observer.observe(strip);
    strip.addEventListener('scrollend', align, { signal: events.signal });
    for (const type of ['pointerdown', 'wheel', 'keydown']) {
      strip.addEventListener(type, stop, {
        signal: events.signal,
        passive: true,
      });
    }
    return stop;
  });
</script>

{#if outlook.length}
  <div class="contents" bind:this={frameArea}>
  {#if horizon >= 24 && selected >= 0 && selected <= horizon && selected >= start}
    <WatchPlot rows={display.rows} {trend} {selected} {start} {onhour} {pinned} {point} reference={timelineReference}/>
  {/if}
  <div class="outlook" role="group" aria-label="Sailing outlook">
    <div class="labels">
      <b>UTC</b><span>Toward</span>
      {#each display.rows as [, name]}<span>{name}</span>{/each}
    </div>
    <div class="hours" bind:this={viewport}>
      {#each outlook as row (row.h)}
        <button
          data-valid={row.valid}
          aria-label={row.h
            ? 'Forecast in ' + row.h + (row.h === 1 ? ' hour' : ' hours')
            : 'Forecast now'}
          aria-describedby={id + '-' + row.h}
          aria-pressed={row.h === selected}
          onkeydown={step}
          onclick={() => onhour(row.h)}
        >
          <span hidden id={id + '-' + row.h}>
            {[
              row.day + ' ' + row.clock + ' UTC',
              row.angle == null
                ? 'No direction'
                : 'Toward ' + row.angle + '° true',
              ...row.values.map((v, i) => display.rows[i][1] + ' ' + v.text),
            ].join(', ')}
          </span>
          <b><small>{row.day}</small>{row.clock}</b>
          <span
            title={row.angle != null
              ? 'Toward ' + row.angle + '° true'
              : undefined}
          >
            {#if row.angle != null}<ArrowUp
                size={17}
                style={'transform:rotate(' + row.angle + 'deg)'}
              />{:else}—{/if}
          </span>
          {#each row.values as value}
            <strong style:--shade={value.color}>{value.text}</strong>
          {/each}
        </button>
      {/each}
    </div>
  </div>
  </div>
  {#if cached && !layer?.retrieved}<small>Includes cached forecast frames</small>{/if}
  {#if failed && !layer?.retrieved}<button onclick={() => retry++}>Outlook incomplete · Retry</button>{/if}
{/if}

<style>
  .outlook {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    margin: 8px 0;
    font-size: 12px;
    --row: 23px;
  }
  .hours {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: max(46px, 20%);
    scroll-padding-inline: 2px;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    overscroll-behavior-x: contain;
    scrollbar-width: thin;
    scrollbar-color: #718f91a8 transparent;
  }
  .labels,
  button {
    display: grid;
    grid-template-rows: 32px repeat(4, var(--row));
    align-items: center;
  }
  button {
    border: 0;
    padding: 0;
    background: #629b9914;
    color: inherit;
    font: inherit;
    cursor: pointer;
    font-variant-numeric: tabular-nums;
    border-radius: 5px;
    overflow: hidden;
    margin-right: 1px;
    scroll-snap-align: start;
  }
  button:is(:hover, :focus-visible, [aria-pressed='true']) {
    outline: 2px solid #237873;
    outline-offset: -2px;
  }
  :global(.night) button:is(:hover, :focus-visible, [aria-pressed='true']) {
    outline-color: #68dcd0;
  }
  button b,
  button span:not([hidden]),
  strong {
    display: grid;
    place-items: center;
    height: 100%;
  }
  button b {
    line-height: 1;
    padding: 3px 0;
    box-sizing: border-box;
  }
  small {
    font-size: 10px;
    font-weight: 500;
  }
  button[aria-pressed='true'] b {
    background: #105e5d;
    color: white;
  }
  strong {
    background: color-mix(in srgb, var(--shade, transparent) 34%, transparent);
    font:
      600 14px 'Chivo Mono',
      monospace;
    border-top: 1px solid #819d9c22;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .outlook {
      margin: 4px 0 20px;
      --row: 18px;
    }
  }
</style>
