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
    source,
    point,
    timelineReference,
    instant,
    onhour,
  }: {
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
      from: pointDirection(l, grid, point, field),
    };
  }
  const outlook = $derived(
    [0, 3, 6, 12, 24].map((h) => {
      const t = timelineReference + h * 3600000;
      return {
        h,
        wind: reading('wind', t),
        gust: reading('gust', t)?.speed,
        wave: reading('wave', t)?.speed,
      };
    }),
  );
</script>

<div class="outlook" role="group" aria-label="Sailing outlook">
  <div>
    <b>Forecast</b><span>From</span><span>Wind kn</span><span>
      Gust kn
    </span><span>Sea m</span>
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
        title={row.wind?.from != null ? row.wind.from + '° true' : undefined}
      >
        {#if row.wind?.from != null}<ArrowUp
            size={17}
            style={'transform:rotate(' + row.wind.from + 'deg)'}
          />{:else}—{/if}
      </span>
      <strong>{row.wind?.speed?.toFixed(0) ?? '—'}</strong>
      <strong class="gust">{row.gust?.toFixed(0) ?? '—'}</strong>
      <span>{row.wave?.toFixed(1) ?? '—'}</span>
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
