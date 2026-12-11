<script lang="ts">
  import { archivedFrame } from './forecast-cache';
  import {
    fields,
    weatherTime,
    weatherNumber,
    fieldImage,
    sample,
    pointDirection,
    type Field,
    type Overlay,
  } from './weather';
  import type { Point } from './traffic';
  import type { WeatherCoast } from './weather-coast';
  let {
    instant,
    field,
    coast,
    onoverlay,
    position,
  }: {
    instant: number;
    field: Field;
    coast?: WeatherCoast;
    position?: Point;
    onoverlay: (value: Overlay | null) => void;
  } = $props();
  const radar = $derived(field === 'radar');
  let show = $state(false),
    loading = $state(false),
    error = $state('');
  let frame = $state.raw<Awaited<ReturnType<typeof archivedFrame>>>();
  $effect(() => {
    const time = instant,
      key = field;
    frame = undefined;
    error = '';
    if (!show) return;
    const controller = new AbortController();
    loading = true;
    archivedFrame(
      new URL('weather/manifest.json', document.baseURI).href,
      key,
      time,
      controller.signal,
    )
      .then((value) => {
        if (!controller.signal.aborted) frame = value;
      })
      .catch(() => {
        if (!controller.signal.aborted)
          error = radar
            ? 'Radar archive unavailable'
            : 'Forecast archive unavailable';
      })
      .finally(() => {
        if (!controller.signal.aborted) loading = false;
      });
    return () => controller.abort();
  });
  const layer = $derived(frame && { ...frame.info.geometry, frames: [] });
  const reading = $derived(
    frame && layer && position ? sample(layer, frame.grid, position) : null,
  );
  const bearing = $derived(
    frame && layer && position
      ? pointDirection(layer, frame.grid, position, field)
      : null,
  );
  $effect(() => {
    if (frame && layer && show) {
      onoverlay({
        ...fieldImage(layer, frame.grid, frame.info.field, false, radar ? undefined : coast),
        opacity: 0.55,
        field: frame.info.field,
        valid: frame.info.valid,
        archivedSource: frame.info.source,
        run: frame.info.run,
      });
    }
    return () => onoverlay(null);
  });
</script>

<label>
  <input type="checkbox" bind:checked={show} />
  {radar ? 'Show archived radar' : 'Show archived forecast · ' + field}
</label>
{#if show}
  {#if frame}
    <p>
      <strong>
        {radar ? 'Archived radar' : 'Archived forecast'} · {frame.info.source}
      </strong><br />
      {#if radar}Observed {weatherTime(frame.info.valid)}{:else}Issued {weatherTime(
          frame.info.run,
        )} · Valid {weatherTime(frame.info.valid)}{/if}
    </p>
    {#if reading !== null}
      <p>
        {radar ? 'Radar' : 'Forecast'} at recorded position · {weatherNumber(
          reading,
          fields[field],
        )}
        {fields[field]}
      </p>
      {#if bearing !== null}
        <p>
          {field === 'wind' ? 'Wind from' : 'Current toward'}
          {bearing}° true
        </p>
      {/if}
    {:else if position}
      <p>No {radar ? 'radar' : 'forecast'} value at the recorded position.</p>
    {/if}
  {:else}<p role="status">
      {error ||
        (loading
          ? 'Reading ' + (radar ? 'radar' : 'forecast') + ' archive'
          : radar
            ? 'No archived radar scan for this time'
            : 'No archived forecast for this hour')}
    </p>{/if}
{/if}
