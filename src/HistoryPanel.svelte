<script lang="ts">
  import TrackActions from './TrackActions.svelte';
  import ArchivedForecast from './ArchivedForecast.svelte';
  import type { Field, Overlay } from './weather';
  import { readHistoryWindow, atInstant } from './server-history';
  import {
    readTracks,
    downloadTrip,
    distanceRun,
    type RecordPoint,
  } from './records';
  import { formatReading, instrumentGroups } from './telemetry';
  let {
    field,
    onoverlay,
    vessel,
    instant,
    onbrowse,
    ontrack,
    storageError,
  }: {
    field: Field;
    onoverlay: (overlay: Overlay | null) => void;
    instant?: number;
    onbrowse: () => void;
    vessel: string;
    storageError: boolean;
    ontrack: (rows: RecordPoint[], index: number) => void;
  } = $props();
  let tracks = $state.raw<RecordPoint[][]>([]),
    trip = $state<number>(),
    index = $state(0),
    playing = $state(false),
    error = $state('');
  let loadRevision = 0;
  async function reloadTracks(id: string) {
    const revision = ++loadRevision;
    try {
      const result = await readTracks(id);
      if (revision !== loadRevision) return;
      tracks = result;
      if (!result.some((track) => track[0].time === trip)) {
        trip = result[0]?.[0].time;
        index = 0;
        playing = false;
      }
      error = '';
    } catch {
      if (revision === loadRevision) error = 'Local recording unavailable';
    }
  }
  $effect(() => {
    const id = vessel;
    if (!id) return;
    reloadTracks(id);
    const timer = setInterval(() => reloadTracks(id), 5000);
    return () => {
      loadRevision++;
      clearInterval(timer);
      ontrack([], -1);
    };
  });
  let serverRows = $state.raw<RecordPoint[]>([]);
  let fetching = $state(false);
  $effect(() => {
    const id = vessel,
      time = instant;
    serverRows = [];
    fetching = !!id && time !== undefined;
    if (!id || time === undefined) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await readHistoryWindow(
          id,
          time,
          AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]),
        );
        if (!abort.signal.aborted) serverRows = result;
      } catch {
        /* Local history remains available. */
      } finally {
        if (!abort.signal.aborted) fetching = false;
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  });
  const serverMatch = $derived(
    instant === undefined ? null : atInstant(serverRows, instant),
  );
  const matched = $derived.by(() => {
    if (instant === undefined) return null;
    if (serverMatch) return serverMatch;
    for (const track of tracks) {
      const local = atInstant(track, instant);
      if (local) return local;
    }
    return null;
  });
  const rows = $derived(
      instant === undefined
        ? (tracks.find((track) => track[0].time === trip) ?? [])
        : (matched?.track ?? []),
    ),
    record = $derived(rows[matched?.sample ?? index]);
  $effect(() => {
    ontrack(rows, matched?.sample ?? index);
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

{#if instant}<p>Viewing history · {new Date(instant).toLocaleString()}</p>
  {#if field !== 'radar'}
    <ArchivedForecast
      {instant}
      {field}
      {onoverlay}
      position={record?.position}
    />{/if}
  <button onclick={onbrowse}>Browse saved tracks</button>{/if}
<p>
  {serverMatch
    ? 'Signal K history · 10 s samples'
    : 'On this device · 10 s samples · 7 days'}
</p>
{#if storageError || error}<p role="status">Local recording unavailable</p>{/if}
{#if rows.length}
  {#if !instant}<label>
      Track<select
        bind:value={trip}
        onchange={() => {
          index = 0;
          playing = false;
        }}
      >
        {#each tracks as t}<option value={t[0].time}>
            {t.at(-1)?.trackName ?? new Date(t[0].time).toLocaleString()} · {t.length}
            fixes
          </option>{/each}
      </select>
    </label>
  {/if}
  {#if instant === undefined}{#key rows[0].time}<TrackActions
        {rows}
        onupdated={() => reloadTracks(vessel)}
      />{/key}{/if}
  <p>
    <b>{distanceRun(rows).toFixed(2)} nm</b> · {Math.round(
      (rows.at(-1)!.time - rows[0].time) / 60000,
    )} min
  </p>
  {#if !instant}<label>
      Recorded time<input
        type="range"
        min="0"
        max={rows.length - 1}
        step="1"
        bind:value={index}
      />
    </label>
  {/if}{#if record}<p>Recorded · {new Date(record.time).toLocaleString()}</p>
    <dl>
      {#each instrumentGroups as group}{#each group.channels as [label, path, unit]}<div>
            <dt>{label}</dt>
            <dd>{formatReading(record.readings[path], unit)} {unit}</dd>
          </div>{/each}{/each}
    </dl>{/if}
  <div class="plan-actions">
    <button
      hidden={!!instant}
      disabled={rows.length < 2}
      onclick={() => {
        if (index === rows.length - 1) index = 0;
        playing = !playing;
      }}
    >
      {playing ? 'Pause track' : 'Play track'}
    </button><button onclick={() => downloadTrip(rows)}>Export GPX</button>
  </div>
{:else}<p>
    {fetching
      ? 'Loading recorded fixes'
      : instant
        ? 'No recorded fix for this time'
        : 'Awaiting recorded positions'}
  </p>{/if}
