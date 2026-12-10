<script lang="ts">
  import { trackSummary, type RecordPoint } from './records';
  import { formatReading } from './telemetry';

  let {
    tracks,
    selected,
    onselect,
  }: {
    tracks: RecordPoint[][];
    selected?: number;
    onselect: (start: number) => void;
  } = $props();
  const clock = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const trips = $derived(
    tracks.map((rows) => ({
      start: rows[0].time,
      times: clock.formatRange(rows[0].time, rows.at(-1)!.time),
      name: rows.at(-1)!.trackName ?? 'Recorded track',
      fixes: rows.length,
      summary: trackSummary(rows),
    })),
  );
  const totalDistance = $derived(
    trips.reduce((sum, trip) => sum + trip.summary.distance, 0),
  );
</script>

<h2>Saved tracks</h2>
<p>
  {trips.length}
  {trips.length === 1 ? 'track' : 'tracks'} · {totalDistance.toFixed(2)} nm in the
  last 7 days
</p>
<div class="trip-list" role="group" aria-label="Saved tracks">
  {#each trips as trip (trip.start)}
    <button
      type="button"
      class="trip"
      aria-pressed={trip.start === selected}
      onclick={() => onselect(trip.start)}
    >
      <strong>{trip.name}</strong>
      <span>{trip.times} UTC</span>
      <span>
        {trip.summary.distance.toFixed(2)} nm · {formatReading(
          trip.summary.average,
          'kn',
        )} kn avg · {trip.fixes}
        {trip.fixes === 1 ? 'fix' : 'fixes'}
      </span>
    </button>
  {/each}
</div>

<style>
  .trip-list {
    display: grid;
    gap: 5px;
    max-height: 28vh;
    overflow-y: auto;
    padding: 3px;
    margin-bottom: 0.6rem;
  }
  .trip {
    min-height: 48px;
    display: grid;
    gap: 3px;
    padding: 7px 10px;
    border: 1px solid #a9baba;
    border-radius: 7px;
    text-align: left;
    color: inherit;
    background: transparent;
    cursor: pointer;
    font: inherit;
  }
  .trip[aria-pressed='true'] {
    border-color: #408e83;
    box-shadow: inset 3px 0 #408e83;
    background: #468e8614;
  }
  .trip strong {
    overflow-wrap: anywhere;
  }
  .trip span {
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }
</style>
