<script lang="ts">
  import { tideAt, type Level, type TideStation } from './tides';

  import { nightSpans } from './night-spans';

  let {
    series,
    events,
    now,
    datum,
    station,
  }: {
    series: Level[];
    events: (Level & { high: boolean })[];
    now: number;
    datum: string;
    station?: TideStation;
  } = $props();
  let picked = $state<number>();
  const start = $derived(Date.parse(series[0].time));
  const end = $derived(Date.parse(series[series.length - 1].time));
  const nights = $derived(
    station ? nightSpans(start, end, station.latitude, station.longitude) : [],
  );
  const points = $derived(
    series.map((p) => ({ time: Date.parse(p.time), height: p.level })),
  );
  const extremes = $derived(
    events.map((event) => ({ ...event, instant: Date.parse(event.time) })),
  );
  const plotted = $derived(
    extremes.filter((event) => event.instant >= start && event.instant <= end),
  );
  const upcoming = $derived(
    extremes.filter((event) => event.instant >= now).slice(0, 6),
  );
  const bounds = $derived.by(() => {
    let min = Infinity,
      max = -Infinity;
    for (const point of points) {
      min = Math.min(min, point.height);
      max = Math.max(max, point.height);
    }
    for (const event of plotted) {
      min = Math.min(min, event.level);
      max = Math.max(max, event.level);
    }
    return { min, max };
  });
  function x(time: number) {
    return (300 * (time - start)) / (end - start);
  }
  function y(height: number) {
    return bounds.max === bounds.min
      ? 44
      : 80 - (72 * (height - bounds.min)) / (bounds.max - bounds.min);
  }
  const path = $derived(
    points
      .map(
        (p, i) =>
          (i === 0 || p.time - points[i - 1].time > 3600000 ? 'M' : 'L') +
          x(p.time) +
          ',' +
          y(p.height),
      )
      .join(' '),
  );
  const time = $derived(picked ?? now);
  const visible = $derived(time >= start && time <= end);
  const selectedEvent = $derived(
    plotted.find((event) => event.instant === picked),
  );
  const height = $derived(selectedEvent?.level ?? tideAt(series, time)?.height);
  const sliderTime = $derived(Math.min(end, Math.max(start, time)));
  const format = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
</script>

<p>
  Predicted height · metres above {datum}{nights.length
    ? ' · Shaded hours are night at the station'
    : ''}
</p>
<svg viewBox="-30 -12 338 116" role="img" aria-label="Predicted tide heights">
  {#each nights as span}
    <rect
      x={x(span.start)}
      y="0"
      width={x(span.end) - x(span.start)}
      height="84"
      fill="currentColor"
      opacity="0.12"
    />
  {/each}
  <g fill="currentColor">
    <text x="-4" y={y(bounds.max) + 3} text-anchor="end">
      {bounds.max.toFixed(1)}
    </text>
    {#if bounds.min !== bounds.max}<text x="-4" y="83" text-anchor="end">
        {bounds.min.toFixed(1)}
      </text>{/if}
    <text x="0" y="100">{format.format(start)} UTC</text>
    <text x="300" y="100" text-anchor="end">{format.format(end)} UTC</text>
  </g>
  <path d={path} fill="none" stroke="#37768c" stroke-width="2" />
  {#each plotted as event}
    <g transform={'translate(' + x(event.instant) + ' ' + y(event.level) + ')'}>
      <title>
        {event.high ? 'High' : 'Low'} · {format.format(event.instant)} UTC · {event.level.toFixed(
          2,
        )} m
      </title>
      <circle r="2.6" fill="currentColor" />
      <text text-anchor="middle" y={event.high ? 13 : -6} fill="currentColor">
        {event.high ? 'H' : 'L'}
      </text>
    </g>
  {/each}
  {#if visible}
    <line
      x1={x(time)}
      x2={x(time)}
      y1="0"
      y2="84"
      stroke="currentColor"
      stroke-dasharray="3 3"
    />
    <text x={Math.min(264, x(time) + 2)} y="-2" fill="currentColor">
      {picked === undefined ? 'Now' : 'Selected'}
    </text>
    {#if height !== undefined}<circle
        cx={x(time)}
        cy={y(height)}
        r="3.5"
        fill="#37768c"
        stroke="white"
      />{/if}
  {/if}
</svg>
<label>
  Inspect tide time
  <input
    type="range"
    min="0"
    max={Math.ceil((end - start) / 60000)}
    step="1"
    value={sliderTime === end
      ? Math.ceil((end - start) / 60000)
      : Math.round((sliderTime - start) / 60000)}
    aria-valuetext={format.format(sliderTime) + ' UTC'}
    oninput={(event) =>
      (picked = Math.min(
        end,
        start + event.currentTarget.valueAsNumber * 60000,
      ))}
  />
</label>
{#if picked !== undefined}
  <p aria-live="polite">
    <b>
      {selectedEvent
        ? selectedEvent.high
          ? 'High · '
          : 'Low · '
        : ''}{format.format(time)} UTC
    </b>
    · {height === undefined
      ? 'No prediction for this time'
      : height.toFixed(2) + ' m above ' + datum}
  </p>
  <div class="plan-actions">
    <button onclick={() => (picked = undefined)}>Back to now</button>
  </div>
{/if}

{#if upcoming.length}
  <h2>Upcoming highs and lows</h2>
  <div class="extreme-list">
    {#each upcoming as event}
      <button
        disabled={event.instant < start || event.instant > end}
        aria-pressed={event.instant === picked}
        onclick={() => (picked = event.instant)}
      >
        <strong>
          {event.high ? 'High' : 'Low'} · {event.level.toFixed(2)} m
        </strong>
        <span>
          {format.format(event.instant)} UTC{nights.some(
            (span) => event.instant >= span.start && event.instant < span.end,
          )
            ? ' · Night'
            : ''}
        </span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .extreme-list {
    display: grid;
    gap: 4px;
  }
  .extreme-list button {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
    min-height: 44px;
  }
  .extreme-list button[aria-pressed='true'] {
    outline: 2px solid currentColor;
    outline-offset: -2px;
  }
  svg {
    width: 100%;
    max-height: 130px;
  }
  text {
    font:
      10px system-ui,
      sans-serif;
  }
</style>
