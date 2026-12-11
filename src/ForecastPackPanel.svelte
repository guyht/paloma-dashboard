<script lang="ts">
  import { onMount } from 'svelte';
  import { readForecastPack, removeForecastPack, saveForecastPack, type ForecastPack } from './forecast-pack';
  import { fieldNames, weatherTime, type Field, type Manifest } from './weather';

  let {
    manifest, field, now, active, onselect,
  }: { manifest?: Manifest; field: Field; now: number; active?: ForecastPack; onselect: (pack?: ForecastPack) => void } = $props();
  let saved = $state.raw<ForecastPack>();
  let operation = $state.raw<AbortController>();
  let removing = $state(false);
  let progress = $state('');
  let status = $state('');
  let storageAvailable = $state(true);

  onMount(() => {
    let mounted = true;
    void readForecastPack().then(pack => { if (mounted) saved = pack; }).catch(() => {
      if (mounted) storageAvailable = false;
    });
    return () => {
      mounted = false;
      operation?.abort();
    };
  });

  async function download() {
    if (operation || !manifest || field === 'radar' || active || removing) return;
    const controller = new AbortController();
    operation = controller;
    status = '';
    try {
      saved = await saveForecastPack(manifest, field, now, (done, total) => {
        progress = done + ' of ' + total + ' frames';
      }, controller.signal);
      status = 'Weather pack saved';
    } catch (error) {
      status = controller.signal.aborted ? 'Download cancelled'
        : error instanceof Error ? error.message : 'Could not save weather pack';
    } finally {
      operation = undefined;
    }
  }

  async function remove() {
    if (operation || removing || !saved) return;
    removing = true;
    try {
      await removeForecastPack(saved.id);
      onselect(undefined);
      saved = undefined;
      status = 'Weather pack removed';
    } catch {
      status = 'Could not remove weather pack';
    } finally {
      removing = false;
    }
  }
</script>

<details class="forecast-pack">
  <summary>Offline weather</summary>
  {#if !storageAvailable}<p role="status">Weather pack storage unavailable</p>
  {:else}
    {#if saved}
      <p><b>{fieldNames[saved.field]}</b> · {saved.source}</p>
      <p>{saved.layer.frames.length} frames · through {weatherTime(saved.layer.frames.at(-1)?.valid)}</p>
      {#if active}
        <button type="button" onclick={() => onselect(undefined)}>Use live feed</button>
      {:else}
        <button type="button" onclick={() => onselect(saved)} disabled={!!operation || removing}>Use saved forecast</button>
      {/if}
      <button type="button" onclick={remove} disabled={!!operation || removing}>Remove saved pack</button>
    {/if}
    {#if operation}
      <p role="status">Downloading forecast · {progress}</p>
      <button type="button" onclick={() => operation?.abort()}>Cancel download</button>
    {:else if manifest?.layers[field] && field !== 'radar' && !active}
      <button type="button" onclick={download} disabled={removing}>
        {saved ? 'Replace saved pack' : 'Save field for offline use'}
      </button>
    {/if}
    {#if status}<p role="status">{status}</p>{/if}
  {/if}
</details>
