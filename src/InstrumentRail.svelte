<script lang="ts">
  import { instrumentGroups, formatReading, type Samples } from './telemetry';
  import { trendPath, type Trends } from './instrument-trends';
  let {
    samples,
    fresh,
    trends,
    now,
  }: {
    samples: Samples;
    trends: Trends;
    now: number;
    fresh: (path: string) => boolean;
  } = $props();
</script>

<aside aria-label="Instruments">
  <div class="rail-title"><h1>Instruments</h1></div>
  <div class="readings">
    {#each instrumentGroups as group}
      <section class="instrument-group">
        <h2>{group.title}</h2>
        <div class="group-values">
          {#each group.channels as [name, path, unit]}
            {@const reading = fresh(path)
              ? formatReading(samples[path]?.value, unit)
              : '—'}
            {@const line =
              trends[path] && reading !== '—'
                ? trendPath(trends[path], now)
                : ''}
            <article data-path={path}>
              <h3>{name}</h3>
              <div class="reading"><b>{reading}</b><small>{unit}</small></div>
              <span class="source">
                {reading !== '—'
                  ? 'Signal K'
                  : !samples[path]
                    ? 'Awaiting source'
                    : fresh(path)
                      ? 'Unavailable'
                      : 'Stale'}{line ? ' · 1 min' : ''}
              </span>
              {#if line}
                <svg
                  class="instrument-trend"
                  viewBox="0 0 100 18"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={name + ' over the last minute'}
                >
                  <title>{name} over the last minute</title>
                  <path
                    d={line}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    vector-effect="non-scaling-stroke"
                  />
                </svg>
              {/if}
            </article>
          {/each}
        </div>
      </section>
    {/each}
  </div>
</aside>
