<script lang="ts">
  import { signalK } from './signal-k';
  import { depthDetails } from './depth';
  import { depthPath, type Samples } from './telemetry';
  let { samples, vessel }: { samples: Samples; vessel: string } = $props();
  let design = $state.raw<Record<string, { value?: unknown }>>({});
  $effect(() => {
    design = {};
    if (!vessel) return;
    const abort = new AbortController();
    async function refresh() {
      try {
        const response = await signalK.request('/signalk/v1/api/vessels/self/design', {
          cache: 'no-store',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]),
        });
        const data = response.ok ? await response.json() : null;
        if (!abort.signal.aborted) design = data ?? {};
      } catch {
        if (!abort.signal.aborted) design = {};
      }
    }
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  });
  const dimension = (key: string) =>
    samples['design.' + key]
      ? samples['design.' + key].value
      : design[key]?.value;
  const details = $derived(
    depthDetails(
      samples[depthPath]?.value,
      dimension('draft'),
      dimension('bowAnchorRollerHeight'),
    ),
  );
</script>

{#if details}
  <div class="true-depth">True {details.depth.toFixed(1)} m</div>
  {#if details.rode}
    <div
      class="scope"
      title="Rode from the bow roller, rounded up to whole metres"
    >
      {#each details.rode as item}<span>
          {item.ratio}:1 <b>{item.metres} m</b>
        </span>{/each}
    </div>
  {/if}
{/if}

<style>
  .true-depth,
  .scope {
    font: 12px var(--font-mono);
    margin-top: 4px;
  }
  .scope {
    display: flex;
    gap: 3px 12px;
    flex-wrap: wrap;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .true-depth,
    .scope {
      font-size: 10px;
    }
  }
</style>
