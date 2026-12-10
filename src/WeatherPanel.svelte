<script lang="ts">
  import { onMount } from 'svelte';
  import {
    fields,
    loadManifest,
    loadFrame,
    fieldImage,
    sample,
    nearestFrame,
    type Field,
    type Manifest,
    type Grid,
    type Overlay,
  } from './weather';
  import type { Point } from './traffic';
  let {
    point,
    onoverlay,
  }: { point?: Point; onoverlay: (overlay: Overlay | null) => void } = $props();
  let manifest = $state.raw<Manifest>(),
    field = $state<Field>('wind'),
    index = $state(0),
    grid = $state.raw<Grid>(),
    arrows = $state(true),
    error = $state(''),
    playing = $state(false),
    opacity = $state(0.6);
  const layer = $derived(manifest?.layers[field]),
    valid = $derived(layer?.frames[index]?.valid);
  const stale = $derived(
    layer?.run &&
      manifest &&
      Date.now() - Date.parse(layer.run) > manifest.maxAgeMinutes * 60000,
  );
  const picked = $derived(
    point && grid && layer ? sample(layer, grid, point) : null,
  );
  onMount(() => {
    const cancel = new AbortController();
    loadManifest(cancel.signal)
      .then((m) => {
        field = Object.keys(m.layers)[0] as Field;
        index = nearestFrame(m.layers[field]!, Date.now());
        manifest = m;
      })
      .catch(() => {
        if (!cancel.signal.aborted) error = 'Weather feed unavailable';
      });
    return () => {
      cancel.abort();
      onoverlay(null);
    };
  });
  $effect(() => {
    const l = layer,
      i = index;
    if (!l || !l.frames[i]) return;
    const cancel = new AbortController();
    grid = undefined;
    error = '';
    loadFrame(l, i, cancel.signal)
      .then((data) => {
        if (!cancel.signal.aborted) {
          grid = data;
        }
      })
      .catch(() => {
        if (!cancel.signal.aborted) error = 'Weather frame unavailable';
      });
    return () => cancel.abort();
  });
  const image = $derived(
    layer && grid ? fieldImage(layer, grid, field, arrows) : null,
  );
  $effect(() => {
    onoverlay(
      image
        ? { ...image, opacity: opacity * (stale?.valueOf() ? 0.55 : 1) }
        : null,
    );
  });
  $effect(() => {
    if (!playing || !layer) return;
    const length = layer.frames.length;
    const timer = setInterval(() => (index = (index + 1) % length), 900);
    return () => clearInterval(timer);
  });
</script>

<aside class="plan-panel weather-panel" aria-label="Weather forecast">
  <h1>Weather</h1>
  {#if manifest && layer}<p>{manifest.source}{stale ? ' · Stale run' : ''}</p>
    {#if manifest.cached || grid?.cached}<p role="status">
        Cached forecast · {layer.run
          ? new Date(layer.run).toLocaleString()
          : 'Run time unknown'}
      </p>{/if}
    <label>
      Weather field<select
        value={field}
        onchange={(e) => {
          const next = e.currentTarget.value as Field;
          index = nearestFrame(manifest!.layers[next]!, Date.parse(valid!));
          field = next;
        }}
      >
        {#each Object.keys(fields) as key}<option
            value={key}
            disabled={!manifest.layers[key as Field]}
          >
            {key} · {fields[key as Field]}
          </option>{/each}
      </select>
    </label>
    <label>
      Forecast time<input
        type="range"
        min="0"
        max={layer.frames.length - 1}
        step="1"
        bind:value={index}
      />
    </label>
    <b>{new Date(valid!).toLocaleString()}</b>
    <div class="plan-actions">
      <button onclick={() => (playing = !playing)}>
        {playing ? 'Pause' : 'Play'}
      </button><button
        onclick={() => {
          playing = false;
          index = nearestFrame(layer!, Date.now());
        }}
      >
        Back to now
      </button>
    </div>
    <label>
      Overlay opacity<input
        type="range"
        min="0"
        max="1"
        step=".05"
        bind:value={opacity}
      />
    </label>
    {#if grid?.north}<label>
        <input type="checkbox" bind:checked={arrows} /> Direction arrows
      </label>{/if}
    <h2>Picked point</h2>
    <p>
      {point
        ? point.map((v) => v.toFixed(3) + '°').join(' / ')
        : 'Tap the chart'}
    </p>
    <strong>
      {picked !== null
        ? picked.toFixed(1) + ' ' + fields[field]
        : point
          ? 'No coverage'
          : '—'}
    </strong>
  {/if}{#if error}<p role="status">{error}</p>{/if}
</aside>
