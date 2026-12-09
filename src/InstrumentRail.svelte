<script lang="ts">
  import { instrumentGroups, formatReading, type Samples } from './telemetry';
  let {
    samples,
    fresh,
  }: { samples: Samples; fresh: (path: string) => boolean } = $props();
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
                      : 'Stale'}
              </span>
            </article>
          {/each}
        </div>
      </section>
    {/each}
  </div>
</aside>
