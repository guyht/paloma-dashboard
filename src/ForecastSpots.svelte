<script lang="ts">
  import { onMount } from 'svelte';
  import { Star, Trash2 } from '@lucide/svelte';
  import { forecastSpotNameLength, maxForecastSpots, readForecastSpots, sameForecastPoint, type ForecastSpot } from './forecast-spots';
  import { formatPosition } from './navigation';
  import type { Point } from './traffic';
  import { cellAt, intensity, loadFrame, weatherNumber, type Layer } from './weather';

  let {
    point, wind, index, stale, onselect, load = loadFrame,
  }: { point?: Point; wind?: Layer; index?: number; stale: boolean; onselect: (point: Point) => void; load?: typeof loadFrame } = $props();
  const storageKey = 'paloma-forecast-spots';
  let open = $state(false);
  let spots = $state.raw<ForecastSpot[]>([]);
  let name = $state('');
  let editPoint = $state.raw<Point>();
  let storageError = $state(false);
  let outlook = $state.raw<(number[] | undefined)[]>();
  const saved = $derived(point && spots.find(spot => sameForecastPoint(spot.point, point)));

  onMount(() => {
    try {
      spots = readForecastSpots(localStorage.getItem(storageKey));
    } catch {
      storageError = true;
    }
  });

  function update(next: ForecastSpot[]) {
    spots = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      storageError = false;
    } catch {
      storageError = true;
    }
  }

  function save() {
    const label = name.trim();
    if (!editPoint || !label) return;
    const spot = { name: label, point: editPoint };
    if (spots.length < maxForecastSpots && !spots.some(entry => sameForecastPoint(entry.point, spot.point)))
      update([...spots, spot]);
    editPoint = undefined;
    name = '';
  }

  function forecastLabel(values: number[] | undefined) {
    if (!values?.length) return 'Wind unavailable';
    const min = weatherNumber(Math.min(...values), 'kn');
    const max = weatherNumber(Math.max(...values), 'kn');
    return 'Wind ' + (min === max ? min : min + '–' + max) + ' kn · ' +
      values.length + (values.length === 1 ? ' frame' : ' frames');
  }

  $effect(() => {
    outlook = undefined;
    if (!open || !spots.length || !wind || index === undefined) return;
    const layer = wind;
    const first = index;
    const start = Date.parse(layer.frames[first]?.valid);
    const cells = spots.map(spot => cellAt(layer, spot.point));
    const controller = new AbortController();
    const { signal } = controller;
    async function loadOutlook() {
      const values = cells.map(cell => cell === null ? undefined : [] as number[]);
      if (!cells.some(cell => cell !== null)) {
        outlook = values;
        return;
      }
      let previousHour = -1;
      for (let i = first; i < layer.frames.length && !signal.aborted; i++) {
        const hours = (Date.parse(layer.frames[i].valid) - start) / 3600000;
        if (hours > 24) break;
        const hour = Math.ceil(hours);
        if (hour === previousHour) continue;
        previousHour = hour;
        const grid = await load(layer, i, AbortSignal.any([signal, AbortSignal.timeout(5000)])).catch(() => undefined);
        if (signal.aborted) return;
        if (!grid) continue;
        cells.forEach((cell, index) => {
          const value = cell === null ? null : intensity(grid, cell);
          if (typeof value === 'number' && Number.isFinite(value)) values[index]?.push(value);
        });
      }
      if (!signal.aborted) outlook = values;
    }
    void loadOutlook();
    return () => controller.abort();
  });
</script>

<details class="forecast-spots" bind:open>
  <summary>Forecast spots{#if spots.length} · {spots.length}{/if}</summary>
  {#if editPoint}
    <form onsubmit={event => { event.preventDefault(); save(); }}>
      <label>Spot name <input bind:value={name} maxlength={forecastSpotNameLength} required /></label>
      <small>{formatPosition(editPoint)}</small>
      <button type="submit" disabled={!name.trim()}>Save spot</button>
      <button type="button" onclick={() => { editPoint = undefined; name = ''; }}>Cancel</button>
    </form>
  {:else if point && !saved && spots.length < maxForecastSpots}
    <button type="button" onclick={() => (editPoint = point)}>
      <Star size={20} aria-hidden="true" /> Save picked point
    </button>
  {:else if !spots.length}
    <p>Pick a point on the chart to save it.</p>
  {/if}
  {#if storageError}<p role="status">Spot storage unavailable · changes last for this visit</p>{/if}
  {#if spots.length}
    <small>Wind outlook · next 24 h{stale ? ' · Stale run' : ''}</small>
    <ul aria-label="Saved forecast spots">
      {#each spots as spot, i (spot)}
        <li>
          <button type="button" aria-pressed={spot === saved} onclick={() => onselect(spot.point)}>
            <b>{spot.name}</b>
            <small>{!wind || index === undefined ? 'Wind unavailable' : outlook ? forecastLabel(outlook[i]) : 'Loading wind…'}</small>
          </button>
          <button type="button" aria-label={'Remove ' + spot.name} onclick={() => update(spots.filter(entry => entry !== spot))}>
            <Trash2 size={20} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</details>

<style>
  form { display: grid; gap: 6px; grid-template-columns: 1fr 1fr; }
  label, form small { grid-column: 1 / -1; }
  input { display: block; width: 100%; }
  ul { list-style: none; padding: 0; margin: 6px 0 0; }
  li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; margin-bottom: 5px; }
  button { min-height: 44px; overflow-wrap: anywhere; }
  li button:first-child { text-align: left; }
  li button:last-child { min-width: 44px; }
  button[aria-pressed='true'] { outline: 1px solid currentColor; }
  small { display: block; }
</style>
