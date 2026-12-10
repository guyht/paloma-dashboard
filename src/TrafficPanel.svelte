<script lang="ts">
  import {
    recent,
    targetState,
    relativeMotion,
    type Point,
    type Target,
  } from './traffic';
  import { formatReading } from './telemetry';
  let {
    targets,
    vectorMinutes = $bindable(),
    now,
    own,
    ownSpeed,
    ownCourse,
    selected,
    onselect,
    onclose,
  }: {
    targets: Target[];
    vectorMinutes: number;
    now: number;
    own?: Point;
    ownSpeed?: number;
    ownCourse?: number;
    selected: string;
    onselect: (id: string) => void;
    onclose: () => void;
  } = $props();
  const target = $derived(targets.find((t) => t.id === selected));
  const metrics = $derived(
    target && own && recent(target.time, now)
      ? relativeMotion(
          own,
          target.position,
          ownSpeed,
          ownCourse,
          target.speed,
          target.course,
        )
      : undefined,
  );
  const readings = $derived(
    target
      ? [
          ['Range', metrics ? (metrics.range / 1852).toFixed(2) + ' nm' : '—'],
          [
            'Bearing true',
            metrics?.bearing === undefined
              ? '—'
              : (Math.round(metrics.bearing) % 360) + '°T',
          ],
          [
            'CPA',
            metrics?.cpa !== undefined
              ? (metrics.cpa / 1852).toFixed(2) + ' nm'
              : '—',
          ],
          [
            'TCPA',
            metrics?.seconds !== undefined
              ? Math.round(metrics.seconds / 60) + ' min'
              : '—',
          ],
          [
            'Speed',
            target.speed === undefined
              ? '—'
              : formatReading(target.speed, 'kn') + ' kn',
          ],
          [
            'Course over ground',
            target.course === undefined
              ? '—'
              : formatReading(target.course, '°T') + '°T',
          ],
          [
            'True heading',
            target.heading === undefined
              ? '—'
              : formatReading(target.heading, '°T') + '°T',
          ],
        ]
      : [],
  );
</script>

<aside class="traffic-panel" aria-label="AIS traffic">
  <div class="panel-heading">
    <h1>AIS traffic</h1>
    <button onclick={onclose}>Instruments</button>
  </div>
  <label class="vector-duration">
    Course vectors
    <select bind:value={vectorMinutes}>
      <option value={0}>Off</option>
      {#each [3, 6, 12] as minutes}
        <option value={minutes}>{minutes} min</option>
      {/each}
    </select>
  </label>
  {#each targets as entry (entry.id)}
    <button
      class="target-row"
      aria-pressed={entry.id === selected}
      onclick={() => onselect(entry.id)}
    >
      {entry.name}<small>
        {targetState(entry, now)}
      </small>
    </button>
  {:else}<p>Awaiting vessel reports</p>{/each}
  {#if target}
    <section class="instrument-group">
      <h2>{target.name}</h2>
      <p>
        {[
          target.shipType,
          target.callsign,
          target.mmsi && 'MMSI ' + target.mmsi,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p>
        {targetState(target, now)} · Position {Math.max(
          0,
          Math.floor((now - target.time) / 1000),
        )} s ago
      </p>
      <dl>
        {#each readings as [name, value]}
          <div>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>{/each}
      </dl>
    </section>{/if}
</aside>

<style>
  .vector-duration {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 10px 0;
  }
  select {
    min-height: 44px;
    font: inherit;
    padding: 0 8px;
  }
</style>
