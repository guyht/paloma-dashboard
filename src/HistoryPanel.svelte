<script lang="ts">
  import { trackTime } from './track-display';
  import InstrumentTrend from './InstrumentTrend.svelte';
  import { recordedDepthMinimum, recordedTrendPaths } from './instrument-trends';
  import { formatPosition } from './navigation';
  import { exportTrack } from './gpx';
  import TrackPicker from './TrackPicker.svelte';
  import type { Point } from './traffic';
  import TrackActions from './TrackActions.svelte';
  import ArchivedWeather from './ArchivedWeather.svelte';
  import type { Field, Overlay } from './weather';
  import type { WeatherCoast } from './weather-coast';
  import { readHistoryWindow, atInstant } from './server-history';
  import {
    readTracks,
    trackSummary,
    trackStartDate,
    type RecordPoint,
  } from './records';
  import { formatReading, visibleInstrumentGroups } from './telemetry';
  let {
    field,
    coast,
    onoverlay,
    vessel,
    instant,
    onbrowse,
    onplan,
    ontrack,
    storageError,
  }: {
    field: Field;
    coast?: WeatherCoast;
    onoverlay: (overlay: Overlay | null) => void;
    instant?: number;
    onbrowse: () => void;
    onplan: (name: string, positions: Point[]) => void;
    vessel: string;
    storageError: boolean;
    ontrack: (rows: RecordPoint[], index: number) => void;
  } = $props();
  let tracks = $state.raw<RecordPoint[][]>([]),
    trip = $state<number>(),
    date = $state(''),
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
        const sameDay = date && result.find(track => trackStartDate(track[0].time) === date);
        if (!sameDay) date = '';
        trip = (sameDay || result[0])?.[0].time;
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
  let historyUnavailable = $state(false);
  let historyAttempt = $state(0);
  $effect(() => {
    const id = vessel,
      time = instant;
    void historyAttempt;
    historyUnavailable = false;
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
        if (!abort.signal.aborted) historyUnavailable = true;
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
    if (serverMatch) return { ...serverMatch, sourceRows: serverRows };
    for (const track of tracks) {
      const local = atInstant(track, instant);
      if (local) {
        const end = local.track[local.sample].time;
        // Saved trips are newest first. Trend points need chronological order.
        const sourceRows = tracks
          .filter(trip => trip[0].time <= end && trip[trip.length - 1].time >= end - 7200000)
          .reverse()
          .flat();
        return { ...local, sourceRows };
      }
    }
    return null;
  });
  const rows = $derived(
      instant === undefined
        ? (tracks.find((track) => track[0].time === trip) ?? [])
        : (matched?.track ?? []),
    ),
    record = $derived(rows[matched?.sample ?? index]);
  const routePoints = $derived.by(() => {
    if (instant !== undefined || !record) return [];
    const fixes = atInstant(rows, record.time)?.track ?? [];
    return fixes.map(fix => fix.position).filter((point, i, points) =>
      i === 0 || point[0] !== points[i - 1][0] || point[1] !== points[i - 1][1],
    );
  });
  export function seek(next: number) {
    if (instant !== undefined || next < 0 || next >= rows.length) return;
    playing = false;
    index = next;
  }
  const instrumentRows = $derived(matched?.sourceRows ?? rows);
  const primary = new Set(['navigation.speedOverGround','navigation.courseOverGroundTrue',
    'environment.wind.speedTrue','environment.wind.directionTrue','environment.depth.belowKeel']);
  const recordedChannels = $derived(record ? visibleInstrumentGroups(record.readings).flatMap(group => group.channels) : []);
  const trends = $derived(
    record ? recordedTrendPaths(instrumentRows, record.time) : {},
  );
  const depthMinimum = $derived(
    record ? recordedDepthMinimum(instrumentRows, record.time) : undefined,
  );
  const summary = $derived(
    trackSummary(matched ? rows.slice(0, matched.sample + 1) : rows),
  );
  $effect(() => {
    ontrack(rows, matched?.sample ?? index);
  });
  $effect(() => {
    if (instant !== undefined) {
      playing = false;
      return;
    }
    if (!playing) return;
    const timer = setInterval(() => {
      if (index >= rows.length - 1) playing = false;
      else index++;
    }, 900);
    return () => clearInterval(timer);
  });
</script>

{#if instant}<p>Viewing history · {trackTime(instant)}</p>
  <ArchivedWeather {instant} {field} {coast} {onoverlay} position={record?.position} />
  <button onclick={onbrowse}>Browse saved tracks</button>{/if}
{#if serverMatch}
  <p>Signal K history · 10 s samples</p>
{:else if instant === undefined || matched}
  <p>On this device · 10 s samples · 7 days</p>
{/if}
{#if storageError || error}<p role="status">Local recording unavailable</p>{/if}
{#if rows.length}
  {#if instant === undefined}
    <TrackPicker
      {tracks}
      selected={trip}
      bind:date
      onselect={(start) => {
        if (trip === start) return;
        trip = start;
        index = 0;
        playing = false;
      }}
    />
  {/if}
  {#if instant === undefined}
    <dl class="track-summary" aria-label="Track summary">
      <div>
        <dt>Distance</dt>
        <dd>{summary.distance.toFixed(2)} nm</dd>
      </div>
      <div>
        <dt>Duration</dt>
        <dd>
          {Math.floor(summary.seconds / 3600)}:{String(
            Math.floor(summary.seconds / 60) % 60,
          ).padStart(2, '0')}:{String(summary.seconds % 60).padStart(2, '0')}
        </dd>
      </div>
      <div>
        <dt>Average SOG</dt>
        <dd>{formatReading(summary.average, 'kn')} kn</dd>
      </div>
      <div>
        <dt>Maximum SOG</dt>
        <dd>{formatReading(summary.maximum, 'kn')} kn</dd>
      </div>
    </dl>
    {#if summary.gaps}
      <p>{summary.gaps} recording {summary.gaps === 1 ? 'gap' : 'gaps'} · distance excludes gaps</p>
    {/if}
    {#if summary.start !== undefined && summary.end !== undefined}
      <p class="track-times">
        Start · {trackTime(summary.start)}<br />Last fix · {trackTime(
          summary.end,
        )}
      </p>
    {/if}
  {:else}<p>
      Track to selected fix · <b>{summary.distance.toFixed(2)} nm</b> · {Math.round(
        summary.seconds / 60,
      )} min
    </p>{/if}
  {#if instant === undefined}
    <label>
      Recorded time · fix {index + 1} of {rows.length}
      <input
        type="range"
        aria-label="Recorded time"
        min="0"
        max={rows.length - 1}
        step="1"
        value={index}
        aria-valuetext={record ? trackTime(record.time) : undefined}
        oninput={(event) => seek(event.currentTarget.valueAsNumber)}
      />
    </label>
    <div class="plan-actions">
      <button disabled={index <= 0} onclick={() => seek(index - 1)}>
        Previous fix
      </button>
      <button
        disabled={rows.length < 2}
        onclick={() => {
          if (index === rows.length - 1) index = 0;
          playing = !playing;
        }}
      >
        {playing ? 'Pause track' : 'Play track'}
      </button>
      <button
        disabled={index >= rows.length - 1}
        onclick={() => seek(index + 1)}
      >
        Next fix
      </button>
    </div>
  {/if}
  {#if record}<p>Recorded · {trackTime(record.time)}</p>
    {#if Object.values(trends).some(Boolean)}<p>Instrument trends · preceding 2 h</p>{/if}
    <dl>
      <div><dt>Recorded position</dt><dd>{formatPosition(record.position)}</dd></div>
    </dl>
    {#snippet channel(path:string,label:string,unit:string)}
      <div class="record-value">
        <dt>{label}
          {#if trends[path]}
            <InstrumentTrend line={trends[path]} label={label + ' in the two hours before the recorded fix'} />
          {/if}
        </dt>
        <dd>{formatReading(record.readings[path], unit)} {unit === '° relative' ? '' : unit}</dd>
      </div>
    {/snippet}
    <dl class="primary">
      {#each recordedChannels as [label,path,unit]}
        {#if primary.has(path)}{@render channel(path,label,unit)}{/if}
      {/each}
      <div class="record-value"><dt>Minimum depth · last hour</dt><dd>{formatReading(depthMinimum, 'm')} m</dd></div>
    </dl>
    <details>
      <summary>More recorded instruments</summary>
      <dl>
        {#each recordedChannels as [label,path,unit]}
          {#if !primary.has(path) && Number.isFinite(record.readings[path])}{@render channel(path,label,unit)}{/if}
        {/each}
      </dl>
    </details>
  {/if}
  {#if instant === undefined}{#key rows[0].time}<TrackActions
        {rows}
        onupdated={() => reloadTracks(vessel)}
        canPlan={routePoints.length >= 2}
        planLabel={summary.gaps ? 'Plan route from selected segment' : 'Plan route from track'}
        onplan={() => onplan(rows.at(-1)?.trackName || 'Recorded track', routePoints)}
      />{/key}{/if}
  <div class="plan-actions">
    <button onclick={() => exportTrack(rows)}>Export GPX</button>
  </div>

{:else if historyUnavailable}
  <p role="status">Signal K history unavailable. No local fix for this time.</p>
  <button onclick={() => historyAttempt++}>Retry history</button>
{:else}<p>
    {fetching
      ? 'Loading recorded fixes'
      : instant
        ? 'No recorded fix for this time'
        : 'Awaiting recorded positions'}
  </p>{/if}

<style>
  .primary {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
  .primary .record-value {display:flex;flex-direction:column;align-items:stretch;padding:9px;border-radius:8px;border:1px solid #82969850;background:#4589780a}
  .primary dt {font-size:12px}
  .primary dd {margin:0;font:600 17px 'Chivo Mono',monospace}
  summary {cursor:pointer;padding:12px 0}
  .record-value dt {
    flex: 1;
    min-width: min-content;
  }
  dl.track-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    margin: 0.75rem 0;
  }
  dl.track-summary div {
    display: block;
    padding: 0.45rem 0.6rem;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    border-radius: 6px;
  }
  dl.track-summary dt,
  .track-times {
    font-size: 0.78rem;
  }
  dl.track-summary dd {
    margin: 0.2rem 0 0;
    font-size: 1rem;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
</style>
