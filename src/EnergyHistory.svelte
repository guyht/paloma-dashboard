<script lang="ts">
  import { recordingInterval, type RecordPoint } from './records';
  import { prettyValue } from './systems';
  let { history, now }: { history: RecordPoint[]; now: number } = $props();
  const channels = [
    {
      path: 'electrical.batteries.house.voltage',
      name: 'House voltage · V',
      unit: 'V',
    },
    {
      path: 'electrical.batteries.house.power',
      name: 'House power · W',
      unit: 'W',
    },
    {
      path: 'electrical.batteries.house.capacity.stateOfCharge',
      name: 'State of charge · %',
      unit: 'ratio',
    },
  ];
  let channel = $state(channels[0]);
  const day = 86400000;
  const end = $derived(Math.floor(now / recordingInterval) * recordingInterval);
  const clock = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const chart = $derived.by(() => {
    const samples = history.filter(
      (row) =>
        row.time >= end - day &&
        row.time <= end &&
        Number.isFinite(row.readings[channel.path]),
    );
    if (!samples.length) return;
    const values = samples.map((row) => row.readings[channel.path]);
    const low = Math.min(...values),
      high = Math.max(...values);
    const segments: string[] = [];
    let previousTime = -Infinity;
    for (const [index, sample] of samples.entries()) {
      const x = 3 + (294 * (sample.time - end + day)) / day;
      const y =
        high === low ? 40 : 75 - (70 * (values[index] - low)) / (high - low);
      const point = x.toFixed(2) + ' ' + y.toFixed(2);
      // Round line caps keep even a single recorded sample visible.
      segments.push(
        sample.time - previousTime > recordingInterval
          ? 'M' + point + 'l0 0'
          : 'L' + point,
      );
      previousTime = sample.time;
    }
    return { path: segments.join(' '), low, high, latest: samples.at(-1)! };
  });
</script>

<label>
  Last 24 hours
  <select bind:value={channel}>
    {#each channels as option}<option value={option}>
        {option.name}
      </option>{/each}
  </select>
</label>
{#if chart}
  <figure aria-label="Recorded energy history">
    <figcaption>
      Low {prettyValue(chart.low, channel.unit)} · High {prettyValue(
        chart.high,
        channel.unit,
      )}
    </figcaption>
    <svg role="img" aria-label="Recorded house readings" viewBox="0 0 300 80">
      <path
        d={chart.path}
        fill="none"
        stroke="#338b83"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <div class="axis">
      <span>24 h ago</span><span>12 h ago</span><span>Now</span>
    </div>
    <p>
      Last recorded {prettyValue(
        chart.latest.readings[channel.path],
        channel.unit,
      )} · {clock.format(chart.latest.time)} UTC
    </p>
  </figure>
{:else}<p>Awaiting recorded samples</p>{/if}

<style>
  figure {
    margin: 0.75rem 0;
    font-variant-numeric: tabular-nums;
  }
  svg {
    display: block;
    width: 100%;
    border-bottom: 1px solid #899ba1;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    font-size: 0.78rem;
  }
</style>
