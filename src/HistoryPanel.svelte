<script lang="ts">
  import {
    readTracks,
    downloadTrip,
    distanceRun,
    type RecordPoint,
  } from './records';
  import { formatReading, instrumentGroups } from './telemetry';
  let {
    vessel,
    ontrack,
    onclose,
    storageError,
  }: {
    vessel: string;
    storageError: boolean;
    ontrack: (rows: RecordPoint[], index: number) => void;
    onclose: () => void;
  } = $props();
  let tracks = $state.raw<RecordPoint[][]>([]),
    trip = $state(0),
    index = $state(0),
    playing = $state(false),
    error = $state('');
  const rows = $derived(tracks[trip] ?? []),
    record = $derived(rows[index]);
  $effect(() => {
    const id = vessel;
    if (!id) return;
    let active = true;
    const load = () =>
      readTracks(id)
        .then((result) => {
          if (active) {
            tracks = result;
            error = '';
          }
        })
        .catch(() => {
          if (active) error = 'Local recording unavailable';
        });
    load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
      ontrack([], -1);
    };
  });
  $effect(() => {
    ontrack(rows, index);
  });
  $effect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (index >= rows.length - 1) playing = false;
      else index++;
    }, 900);
    return () => clearInterval(timer);
  });
</script>

<aside class="plan-panel" aria-label="Recorded tracks">
  <div class="panel-heading">
    <h1>Recorded tracks</h1>
    <button onclick={onclose}>Back to live</button>
  </div>
  <p>On this device · 10 s samples · 7 days</p>
  {#if storageError || error}<p role="status">
      Local recording unavailable
    </p>{/if}
  {#if rows.length}
    <label>
      Track<select
        bind:value={trip}
        onchange={() => {
          index = 0;
          playing = false;
        }}
      >
        {#each tracks as t, i}<option value={i}>
            {new Date(t[0].time).toLocaleString()} · {t.length} fixes
          </option>{/each}
      </select>
    </label>
    <p>
      <b>{distanceRun(rows).toFixed(2)} nm</b> · {Math.round(
        (rows.at(-1)!.time - rows[0].time) / 60000,
      )} min
    </p>
    <label>
      Recorded time<input
        type="range"
        min="0"
        max={rows.length - 1}
        step="1"
        bind:value={index}
      />
    </label>
    {#if record}<p>Recorded · {new Date(record.time).toLocaleString()}</p>
      <dl>
        {#each instrumentGroups as group}{#each group.channels as [label, path, unit]}<div>
              <dt>{label}</dt>
              <dd>{formatReading(record.readings[path], unit)} {unit}</dd>
            </div>{/each}{/each}
      </dl>{/if}
    <div class="plan-actions">
      <button
        disabled={rows.length < 2}
        onclick={() => {
          if (index === rows.length - 1) index = 0;
          playing = !playing;
        }}
      >
        {playing ? 'Pause' : 'Play'}
      </button><button onclick={() => downloadTrip(rows)}>Export GPX</button>
    </div>
  {:else}<p>Awaiting recorded positions</p>{/if}
</aside>
