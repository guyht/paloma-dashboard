<script lang="ts">
  import { tick } from 'svelte';

  let { mmsi }: { mmsi: string } = $props();
  let status = $state<'idle' | 'copying' | 'copied' | 'manual'>('idle');
  let numberField = $state<HTMLInputElement>();

  async function copy() {
    status = 'copying';
    try {
      await navigator.clipboard.writeText(mmsi);
      status = 'copied';
    } catch {
      status = 'manual';
      await tick();
      numberField?.focus();
      numberField?.select();
    }
  }
</script>

<button onclick={copy} disabled={status === 'copying'}>Copy MMSI</button>
<span role="status" class:feedback={status === 'manual' || status === 'copied'}>
  {#if status === 'copied'}MMSI copied{/if}
  {#if status === 'manual'}Copy this MMSI manually.{/if}
</span>
{#if status === 'manual'}
  <input
    bind:this={numberField}
    aria-label="MMSI for manual copy"
    value={mmsi}
    readonly
  />
{/if}

<style>
  .feedback {
    display: block;
    margin: 6px 0;
  }
  input {
    font: inherit;
    width: 11ch;
    max-width: 100%;
  }
</style>
