<script lang="ts">
  import { ArrowUp } from '@lucide/svelte';
  import {
    cellAt,
    intensity,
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
  const outlook = $derived(
    [0, 3, 6, 12, 24].map((h) => {
      const time = timelineReference + h * 3600000;
      const vector = reading(display.direction, time);
      const bearing =
        display.direction === 'wind' || display.direction === 'current'
          ? vector?.bearing
          : vector?.speed;
      return {
        h,
        // Meteorological wind and wave bearings are origins, current is a destination.
        angle:
          bearing == null
            ? null
            : (bearing + (display.direction === 'current' ? 0 : 180)) % 360,
        values: display.rows.map(
          ([key, , precision]) =>
            reading(key, time)?.speed?.toFixed(precision) ?? '—',
        ),
      };
    }),
  );
</script>

<div class="outlook" role="group" aria-label="Sailing outlook">
  <div>
    <b>Forecast</b><span> Toward </span>
    {#each display.rows as [, name]}<span>{name}</span>{/each}
  </div>
  {#each outlook as row}
    <button
      aria-label={row.h ? 'Forecast in ' + row.h + ' hours' : 'Forecast now'}
      aria-pressed={row.h ===
        Math.round(
          ((instant ?? timelineReference) - timelineReference) / 3600000,
        )}
      onclick={() => onhour(row.h)}
    >
      <b>{row.h ? '+' + row.h + 'h' : 'Now'}</b>
      <span
        title={row.angle != null ? 'Toward ' + row.angle + '° true' : undefined}
      >
        {#if row.angle != null}<ArrowUp
            size={17}
            style={'transform:rotate(' + row.angle + 'deg)'}
          />{:else}—{/if}
      </span>
      {#each row.values as value, i}
        <strong class:gust={display.rows[i][0] === 'gust'}>{value}</strong>
      {/each}
    </button>
  {/each}
</div>

<style>
  .outlook {
    display: grid;
    grid-template-columns: 1.55fr repeat(5, 1fr);
    gap: 3px;
    margin: 8px 0;
  }
  .outlook > * {
    display: grid;
    grid-template-rows: repeat(5, 23px);
    align-items: center;
    font-size: 12px;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .outlook { margin: 4px 0 12px }
    .outlook > * { grid-template-rows: repeat(5, 20px) }
  }
  button {
    border-radius: 7px;
    border: 1px solid transparent;
    background: #629b9914;
    color: inherit;
    padding: 4px 0;
    text-align: center;
    cursor: pointer;
    font: inherit;
    font-variant-numeric: tabular-nums;
  }
  .outlook > div {
    padding: 5px 0;
  }
  button[aria-pressed='true'],
  button:hover {
    border-color: #369e97;
    background: #53b9ae25;
  }
  button span {
    display: grid;
    place-items: center;
  }
  strong {
    font:
      600 15px 'Chivo Mono',
      monospace;
  }
  .gust {
    color: #a4510a;
  }
  :global(.night) .gust {
    color: #ffb969;
  }
</style>
