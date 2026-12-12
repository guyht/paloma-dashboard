<script lang="ts">
  import { ArrowUp } from '@lucide/svelte';
  import {
    cellAt,
    intensity,
    fieldColor,
    nearestFrame,
    pointDirection,
    coversForecastTime,
    type Manifest,
    type Field,
  } from './weather';
  import type { Point } from './traffic';
  let {
    field,
    source,
    point,
    timelineReference,
    instant,
    onhour,
  }: {
    field: Field;
    source: Manifest;
    point: Point;
    timelineReference: number;
    instant?: number;
    onhour: (h: number) => void;
  } = $props();
  function reading(field: Field, time: number) {
    const l = source.layers[field];
    if (!l || !coversForecastTime(l, time)) return;
    const grid = l.frames[nearestFrame(l, time)]?.grid;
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
    const vector = reading(display.direction, time);
    const bearing =
      display.direction === 'wind' || display.direction === 'current'
        ? vector?.bearing
        : vector?.speed;
    return {
      h,
      day: h ? dayFormat.format(valid) : 'Now',
      clock: valid.toISOString().slice(11, 16),
      // Wind and waves report their origin. Arrows always show travel.
      angle:
        bearing == null
          ? null
          : (bearing + (display.direction === 'current' ? 0 : 180)) % 360,
      values: display.rows.map(([key, , precision]) => {
        const value = reading(key, time)?.speed;
        return {
          text: value?.toFixed(precision) ?? '—',
          color: value == null ? undefined : fieldColor(key, value),
        };
      }),
    };
  }
  const outlook = $derived(hours.map(column));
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
  <div class="outlook" role="group" aria-label="Sailing outlook">
    <div class="labels">
      <b>UTC</b><span>Toward</span>
      {#each display.rows as [, name]}<span>{name}</span>{/each}
    </div>
    <div class="hours" bind:this={viewport}>
      {#each outlook as row (row.h)}
        <button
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
    grid-auto-columns: 20%;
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
