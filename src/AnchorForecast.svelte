<script lang="ts">
  import { onMount } from 'svelte';
  import { anchorWindForecast, type WatchWindForecast } from './anchor-forecast';
  import { weatherNumber, weatherTime } from './weather';

  let {
    longitude, latitude, active, now,
  }: { longitude: number; latitude: number; active: boolean; now: number } = $props();
  const prefKey = 'paloma-anchor-wind-advisory';
  let threshold = $state<number>();
  let draft = $state<number>();
  let checking = $state(false);
  let forecast = $state.raw<WatchWindForecast>();
  const period = $derived(Math.floor(now / (15 * 60000)));
  const enabled = $derived(threshold !== undefined);
  const currentForecast = $derived(forecast?.expires !== undefined && now > forecast.expires ? undefined : forecast);
  const crossing = $derived.by(() => {
    const limit = threshold;
    return limit === undefined ? undefined
      : currentForecast?.readings.find(reading => reading.time >= now && reading.wind >= limit);
  });
  const hasFutureWind = $derived(currentForecast?.readings.some(reading => reading.time >= now) ?? false);

  function valid(value: number | undefined): value is number {
    return value !== undefined && Number.isFinite(value) && value >= 1 && value <= 150;
  }

  function save(value: number | undefined) {
    threshold = valid(value) ? value : undefined;
    try {
      if (threshold === undefined) localStorage.removeItem(prefKey);
      else localStorage.setItem(prefKey, String(threshold));
    } catch {}
  }

  onMount(() => {
    try {
      const saved = Number(localStorage.getItem(prefKey));
      if (valid(saved)) threshold = draft = saved;
    } catch {}
  });

  $effect(() => {
    const anchor: [number, number] = [longitude, latitude];
    void period;
    forecast = undefined;
    if (!enabled) {
      checking = false;
      return;
    }
    const controller = new AbortController();
    checking = true;
    void anchorWindForecast(anchor, Date.now(), controller.signal)
      .then(result => { if (!controller.signal.aborted) forecast = result; })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) checking = false; });
    return () => controller.abort();
  });
</script>

{#if crossing}
  <small class="anchor-forecast-warning" role="status">Forecast wind {weatherNumber(crossing.wind, 'kn')} kn · {weatherTime(new Date(crossing.time).toISOString())}</small>
{/if}
{#if active}
  <details class="watch-alerts" name="anchor-options">
    <summary>Forecast wind</summary>
    <div class="watch-settings-panel">
      <form onsubmit={event => { event.preventDefault(); save(draft); }}>
        <label>Advisory threshold (kn) <input type="number" min="1" max="150" step="any" inputmode="decimal" bind:value={draft} /></label>
        <button type="submit" disabled={!valid(draft)}>Set advisory</button>
        {#if enabled}<button type="button" onclick={() => { draft = undefined; save(undefined); }}>Turn off</button>{/if}
      </form>
      {#if enabled}
        <p role="status">
          {checking ? 'Checking the next 12 hours…'
            : crossing ? 'Forecast reaches the ' + threshold + ' kn threshold at ' + weatherTime(new Date(crossing.time).toISOString())
              : hasFutureWind ? 'Available forecast frames are below ' + threshold + ' kn'
                : 'Current wind outlook unavailable'}
        </p>
        {#if currentForecast?.run}<small>Issued {weatherTime(currentForecast.run)}</small>{/if}
      {/if}
    </div>
  </details>
{/if}

<style>
  .anchor-forecast-warning { color: #ffd58d; }
  form { margin-bottom: 8px; }
</style>
