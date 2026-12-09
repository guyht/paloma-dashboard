<script lang="ts">
  import { onMount } from 'svelte';
  import { PanelRightClose, PanelRightOpen } from '@lucide/svelte';
  import InstrumentRail from './InstrumentRail.svelte';
  import SeaMap from './SeaMap.svelte';
  import {
    connect,
    coordinates,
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
      fresh={!!position && fresh(positionPath)}
      heading={fresh('navigation.headingTrue')
        ? (Number(samples['navigation.headingTrue'].value) * 180) / Math.PI
        : undefined}
    />
    {#if !expanded}
      <InstrumentRail {samples} {fresh} />
    {/if}
  </div>
  <footer>
    <div>
      <small>GPS FIX</small><b>
        {position && fresh(positionPath)
          ? 'Current'
          : position
            ? 'Stale'
            : 'Waiting'}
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
