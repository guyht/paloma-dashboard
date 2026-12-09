<script lang="ts">
  import { onMount } from 'svelte';
  import {
    PanelRightClose,
    PanelRightOpen,
    Wind,
    Activity,
    Waves,
    Compass,
    Satellite,
  } from '@lucide/svelte';
  import SeaMap from './SeaMap.svelte';
  import {
    connect,
    coordinates,
    formatReading,
    instruments,
    positionPath,
    type Samples,
  } from './telemetry';
  let samples = $state<Samples>({});
  let status = $state('Connecting');
  let now = $state(Date.now());
  let expanded = $state(false);
  const fresh = (path: string) =>
    status === 'Connected' && now - (samples[path]?.time ?? 0) < 10000;
  const position = $derived(coordinates(samples[positionPath]?.value));
  const icons = [
    Wind,
    Wind,
    Activity,
    Compass,
    Waves,
    Compass,
    Waves,
    Satellite,
  ];
  onMount(() => {
    const stop = connect(
      (values) => (samples = values),
      (value) => (status = value),
    );
    const clock = setInterval(() => (now = Date.now()), 1000);
    return () => {
      stop();
      clearInterval(clock);
    };
  });
</script>

<main>
  <header>
    <strong>PALOMA <i>//</i> HELM</strong><span class="mode">Sail</span><span
      class="connection"
      class:live={status === 'Connected'}
    >
      Signal K · {status}
    </span><time>
      {new Date(now).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })}
    </time>
  </header>
  <div class="workspace" class:expanded>
    <SeaMap
      {position}
      fresh={fresh(positionPath)}
      heading={fresh('navigation.headingTrue')
        ? (Number(samples['navigation.headingTrue'].value) * 180) / Math.PI
        : undefined}
    />
    {#if !expanded}
      <aside aria-label="Instruments">
        <div class="rail-title">
          <h1>Instruments</h1>
        </div>
        <div class="readings">
          {#each instruments as [name, path, unit], i}
            {@const Icon = icons[i]}
            <article data-path={path}>
              <div class="label">
                <Icon size={17} />
                <h2>{name}</h2>
              </div>
              <div class="reading">
                <b>
                  {fresh(path)
                    ? formatReading(samples[path]?.value, unit)
                    : '—'}
                </b><small>{unit}</small>
              </div>
              <span class="source">
                {fresh(path)
                  ? 'Signal K'
                  : samples[path]
                    ? 'Last reading stale'
                    : 'Awaiting source'}
              </span>
            </article>
          {/each}
        </div>
      </aside>
    {/if}
  </div>
  <footer>
    <div>
      <small>GPS FIX</small><b>
        {fresh(positionPath) ? 'Current' : position ? 'Stale' : 'Waiting'}
      </b>
    </div>
    <div class="coords">
      <small>POSITION</small><b>
        {position
          ? position
              .slice()
              .reverse()
              .map((v) => v.toFixed(4) + '°')
              .join(' / ')
          : '—'}
      </b>
    </div>
    <button aria-expanded={!expanded} onclick={() => (expanded = !expanded)}>
      {#if expanded}<PanelRightOpen size={18} /> Instruments{:else}<PanelRightClose
          size={18}
        /> Full chart{/if}
    </button>
  </footer>
</main>
