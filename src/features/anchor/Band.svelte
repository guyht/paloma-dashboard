<script lang="ts">
  import { anchor, armHere, disarm, setRadius, currentRadius } from './anchor.svelte';
  import { fmt, fmtDeg } from '../../lib/units/format';
  import { onMount } from 'svelte';
  import { tide, startTide } from '../tides/tide.svelte';

  onMount(() => startTide());

  /* A tide of zero and no tide at all are different facts, so the cell says
     which one it is rather than showing a bare dash. */
  const tideText = $derived(tide.status === 'ready' ? `${fmt(tide.height, 1)} m` : tide.status === 'loading' ? '…' : 'no data');
  const nextText = $derived(
    tide.next
      ? `${tide.next.kind === 'high' ? 'HW' : 'LW'} ${new Date(tide.next.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
      : '—'
  );
  
  const w = $derived(anchor.current);
  const visible = $derived(w.state !== 'idle');
  let editing = $state(false);
  let radius = $state(currentRadius());
  /* Reactive: the store mirrors the fix, because signalk.num() on its own is
     not a tracked dependency. */
  const hasFix = $derived(anchor.hasFix);

  function apply() {
    setRadius(radius);
    editing = false;
  }
</script>

<!-- The band sits above the page area, outside any transform, so a dialog or a
     spilled chart can never hide a live alarm. -->
<section
  class="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-chrome-rule bg-chrome px-3 py-1.5 text-chrome-ink"
  aria-label="Anchor watch"
>
  {#if !visible}
    <span class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.14em] text-chrome-ink-dim">
      <span class="size-2 rounded-full border border-chrome-ink-dim/60"></span>
      Watch off
    </span>
    <button
      type="button"
      class="ml-auto inline-flex h-9 items-center rounded-lg border border-white/20 px-3 text-[12px] font-medium disabled:opacity-40"
      onclick={() => armHere()}
      disabled={!hasFix}>Drop anchor watch</button
    >
  {:else}
    <span
      class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.14em]"
      class:text-danger={w.state === 'alarm'}
    >
      <span class="size-2 rounded-full" class:bg-accent={w.state === 'armed'} class:bg-danger={w.state === 'alarm'}></span>
      {w.state === 'alarm' ? 'Anchor alarm' : 'Holding'}
    </span>

    {#each [
      { label: 'From anchor', value: w.fromAnchor === null ? '—' : `${fmt(w.fromAnchor, 0)} m` },
      { label: 'To boundary', value: w.toBoundary === null ? '—' : `${fmt(w.toBoundary, 0)} m` },
      { label: 'Bearing', value: fmtDeg(w.bearing) },
      { label: 'Drift · 10 min', value: w.drift === null ? '—' : `${fmt(w.drift, 1)} m` },
      { label: 'Depth', value: w.depth === null ? '—' : `${fmt(w.depth, 1)} m` },
      { label: 'Swing', value: w.swing === null ? '—' : `${fmt(w.swing, 0)}°` },
      { label: 'Tide', value: tideText },
      { label: 'Next', value: nextText },
      { label: 'Max', value: w.maxFromAnchor === null ? '—' : `${fmt(w.maxFromAnchor, 0)} m` }
    ] as cell (cell.label)}
      <div class="flex flex-col leading-tight">
        <span class="text-[9px] font-semibold uppercase tracking-[.14em] text-chrome-ink-dim">{cell.label}</span>
        <span class="font-mono text-[15px] font-medium tabular-nums">{cell.value}</span>
      </div>
    {/each}

    <div class="ml-auto flex items-center gap-2">
      {#if editing}
        <input
          type="range" min="5" max="150" step="5" bind:value={radius}
          class="w-28 accent-accent" aria-label="Watch radius"
        />
        <span class="font-mono text-[13px] tabular-nums">{radius} m</span>
        <button type="button" class="h-9 rounded-lg border border-white/20 px-3 text-[12px]" onclick={apply}>Apply</button>
      {:else}
        <button type="button" class="h-9 rounded-lg border border-white/20 px-3 text-[12px]" onclick={() => (editing = true)}>
          Radius {currentRadius()} m
        </button>
      {/if}
      <button type="button" class="h-9 rounded-lg border border-white/20 px-3 text-[12px]" onclick={disarm}>Disarm</button>
    </div>
  {/if}
</section>
