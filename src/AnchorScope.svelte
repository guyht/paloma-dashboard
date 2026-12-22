<script lang="ts">
  import { anchorScope } from './anchor-scope';

  let { onradius }: { onradius?: (radius: number) => void } = $props();
  let rode = $state<number>();
  let depth = $state<number>();
  let accuracy = $state<number>();
  const estimate = $derived(anchorScope(rode, depth, accuracy));
  const radius = $derived(estimate?.radius);
  const canFill = $derived(!!onradius && radius !== undefined && radius >= 1 && radius <= 10000);
</script>

<details class="watch-scope" name="anchor-options">
  <summary>Rode and scope</summary>
  <div class="watch-settings-panel">
    <label>Rode paid out (m) <input type="number" inputmode="decimal" min="0" step="any" bind:value={rode} /></label>
    <label>Seabed to bow roller (m) <input type="number" inputmode="decimal" min="0" step="any" bind:value={depth} /></label>
    <label>GPS allowance (m) <input type="number" inputmode="decimal" min="0" step="any" bind:value={accuracy} /></label>
    <div role="status" aria-live="polite">
      {#if estimate}
        <p><b>Scope {estimate.scope.toFixed(1)} : 1</b></p>
        <p>Horizontal reach {estimate.reach.toFixed(1)} m with taut rode</p>
        {#if radius !== undefined}
          <p>Radius estimate {radius} m</p>
          <small>Horizontal reach plus 10% and GPS allowance</small>
        {:else}
          <small>Enter a GPS allowance of zero or more to estimate a radius.</small>
        {/if}
      {:else if rode !== undefined && depth !== undefined}
        <p>Enter a positive depth and rode at least as long as that depth.</p>
      {:else}
        <p>Enter rode and depth to calculate scope.</p>
      {/if}
    </div>
    {#if canFill}
      <button type="button" onclick={() => radius !== undefined && onradius?.(radius)}>Fill radius field</button>
    {/if}
  </div>
</details>
