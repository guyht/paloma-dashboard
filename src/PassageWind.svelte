<script lang="ts">
  import { formatTrueBearing } from './navigation';
  import type { PassageLeg, passageWeather } from './passage-weather';

  type Forecast = Awaited<ReturnType<typeof passageWeather>>;
  let {
    legs,
    forecast,
    departure,
    endpointNames,
  }: {
    legs: PassageLeg[];
    forecast: Forecast;
    departure?: Forecast[number];
    endpointNames: string[];
  } = $props();

  const samples = $derived.by(() => {
    let distance = 0;
    const arrivals = legs.map(({ nm }, i) => {
      distance += nm;
      return {
        distance,
        wind: forecast[i]?.wind?.value,
        gust: forecast[i]?.gust?.value,
      };
    });
    return [{ distance: 0, wind: departure?.wind?.value, gust: departure?.gust?.value }, ...arrivals];
  });
  const total = $derived(samples.at(-1)?.distance ?? 0);
  let reefingWind = $state<number | null>(null);
  const reference = $derived(
    reefingWind !== null && Number.isFinite(reefingWind) && reefingWind > 0
      ? reefingWind
      : undefined,
  );
  const referenceSummary = $derived.by(() => {
    if (reference === undefined) return;
    let incomplete = false;
    for (const [index, { wind, gust }] of samples.entries()) {
      const readings: string[] = [];
      if (wind != null && wind >= reference) readings.push('wind ' + wind.toFixed(1) + ' kn');
      if (gust != null && gust >= reference) readings.push('gust ' + gust.toFixed(1) + ' kn');
      incomplete ||= wind == null || gust == null;
      if (readings.length) {
        const location = index === 0 ? 'departure' : 'leg ' + index + ' arrival';
        return 'First available sample at or above reference · ' + location + ' · ' +
          endpointNames[index] + ' · ' + readings.join(' · ') +
          (incomplete ? '. Incomplete forecast coverage.' : '');
      }
    }
    return incomplete ? 'Available samples are below reference. Incomplete forecast coverage.' :
      'Wind and gusts are below reference at all sampled points.';
  });
  const ceiling = $derived.by(() => {
    let peak = reference ?? 0;
    for (const s of samples) peak = Math.max(peak, s.wind ?? 0, s.gust ?? 0);
    return Math.max(5, Math.min(Number.MAX_VALUE, Math.ceil(peak / 5) * 5));
  });
  function x(distance: number) {
    return 27 + (distance / total) * 218;
  }
  function y(value: number) {
    return 91 - (value / ceiling) * 75;
  }
</script>

{#if total > 0 && samples.some((s) => s.wind != null || s.gust != null)}
  <figure>
    <figcaption>Wind along the passage</figcaption>
    <label>
      Reefing reference (kn)
      <input type="number" min="0" step="any" placeholder="Optional" bind:value={reefingWind} />
    </label>
    {#if reefingWind !== null && reference === undefined}
      <p>Enter a wind speed greater than zero.</p>
    {/if}
    <div class="legend">
      <span>Wind</span><span>Gust</span>
      {#if reference !== undefined}<span class="reef">Reef at {reference} kn</span>{/if}
    </div>
    <p>
      At departure · Wind {departure?.wind?.value.toFixed(1) ?? '—'} kn · Gust {departure?.gust?.value.toFixed(1) ?? '—'} kn{#if departure?.wind?.windFrom !== undefined} · Wind from {formatTrueBearing(departure.wind.windFrom)}{/if}{#if departure?.wind?.cached || departure?.gust?.cached} · Cached forecast{/if}
    </p>
    {#if referenceSummary}<p aria-label="Reefing reference comparison">{referenceSummary}</p>{/if}
    <svg
      viewBox="0 0 258 117"
      role="img"
      aria-label="Forecast wind and gusts at departure and leg arrivals, by distance from departure."
    >
      {#each [0, ceiling] as tick}
        <line class="axis" x1="27" x2="245" y1={y(tick)} y2={y(tick)} />
        <text x="20" y={y(tick) + 3} text-anchor="end">{tick}</text>
      {/each}
      <text x="0" y="8">kn</text>
      <text x="27" y="109">0 nm</text>
      <text x="245" y="109" text-anchor="end">{total.toFixed(2)} nm</text>
      {#if reference !== undefined}
        <line class="reef-line" x1="27" x2="245" y1={y(reference)} y2={y(reference)}>
          <title>Reefing reference · {reference} kn</title>
        </line>
      {/if}
      {#each ['wind', 'gust'] as channel}
        <g class:gust={channel === 'gust'} class:wind={channel === 'wind'}>
          {#each samples as s, i}
            {@const value = channel === 'wind' ? s.wind : s.gust}
            {@const prior = samples[i - 1]}
            {@const previous = channel === 'wind' ? prior?.wind : prior?.gust}
            {#if value != null}
              {#if previous != null}
                <line
                  x1={x(prior.distance)}
                  y1={y(previous)}
                  x2={x(s.distance)}
                  y2={y(value)}
                />
              {/if}
              <circle cx={x(s.distance)} cy={y(value)} r="2.8" />
            {/if}
          {/each}
        </g>
      {/each}
    </svg>
  </figure>
{/if}

<style>
  figure {
    margin: 12px 0;
    padding: 10px;
    border: 1px solid #82969655;
    border-radius: 8px;
  }
  figcaption {
    font-weight: 650;
  }
  p { font-size: 0.8rem; margin: 0.25rem 0; }
  .legend {
    display: flex;
    gap: 12px;
    font-size: 0.75rem;
    margin: 5px 0;
  }
  .legend span::before {
    display: inline-block;
    width: 13px;
    margin-right: 4px;
    vertical-align: middle;
    content: '';
    border-top: 2px solid #368b80;
  }
  .legend span:nth-child(2)::before {
    border-top: 2px dashed #b27525;
  }
  .legend { flex-wrap: wrap; }
  .legend .reef::before { border-top: 2px dotted #bc5875; }
  .reef-line { stroke: #bc5875; stroke-dasharray: 1 3; stroke-width: 1.5; }
  svg {
    display: block;
    width: 100%;
    max-height: 140px;
  }
  text {
    font: 9px monospace;
    fill: currentColor;
  }
  .axis {
    stroke: #82969655;
  }
  .wind {
    fill: #368b80;
    stroke: #368b80;
  }
  .gust {
    fill: #b27525;
    stroke: #b27525;
  }
  g line {
    stroke-width: 2;
  }
  .gust line {
    stroke-dasharray: 4 3;
  }
</style>
