<script lang="ts">
  import { Play, Pause, ChevronLeft, ChevronRight } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import { weatherTime } from './weather';
  let {
    session,
    now,
    close,
  }: { session: ChartSession; now: number; close: () => void } = $props();
  let playing = $state(false);
  const frames = $derived(session.scans);
  const index = $derived(session.scanIndex);
  const last = $derived(frames.length - 1);
  const selected = $derived(frames[index]);
  function seek(i: number) {
    playing = false;
    session.scanIndex = Math.max(0, Math.min(i, last));
  }
  $effect(() => {
    if (!playing || last < 1) return;
    const next = (index + 1) % frames.length;
    const timer = setTimeout(
      () => (session.scanIndex = next),
      next === 0 ? 1300 : 700,
    );
    return () => clearTimeout(timer);
  });
  function clock(ms: number) {
    return new Date(ms).toISOString().slice(11, 16);
  }
</script>

<section class="time-axis radar-axis" aria-label="Radar history">
  <div class="heading">
    <b>Radar · {selected.historical ? 'Past scan' : 'Latest scan'}</b><span>
      {clock(selected.time)} UTC · {Math.max(
        0,
        Math.floor((now - selected.time) / 60000),
      )} min ago
    </span>
  </div>
  <div class="actions">
    <button disabled={index === last && !playing} onclick={() => seek(last)}>
      Latest
    </button>
    <button onclick={close}>Forecast</button>
  </div>
  <div class="transport">
    <button
      aria-label="Previous scan"
      disabled={!index}
      onclick={() => seek(index - 1)}
    >
      <ChevronLeft />
    </button>
    <button
      class="play"
      aria-label={playing ? 'Pause radar' : 'Play radar'}
      disabled={!last}
      onclick={() => (playing = !playing)}
    >
      {#if playing}<Pause size={19} />{:else}<Play size={19} />{/if}
    </button>
    <button
      aria-label="Next scan"
      disabled={index === last}
      onclick={() => seek(index + 1)}
    >
      <ChevronRight />
    </button>
  </div>
  <div class="track">
    <input
      type="range"
      aria-label="Radar scan"
      aria-valuetext={weatherTime(selected.time)}
      min="0"
      max={last}
      disabled={!last}
      value={index}
      onpointerdown={() => (playing = false)}
      oninput={(e) => seek(e.currentTarget.valueAsNumber)}
    />
    <div class="ticks">
      {#each frames as scan, i}<span class:active={i === index}>
          {clock(scan.time)}
        </span>{/each}
    </div>
  </div>
</section>

<style>
  .radar-axis {
    background: #101e24;
    color: #ecf4f7;
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 4px 16px;
    padding: 10px 16px;
    font-size: 13px;
  }
  .heading,
  .actions,
  .transport,
  .ticks {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .heading {
    grid-column: 1/3;
    gap: 12px;
    flex-wrap: wrap;
  }
  b,
  .active {
    color: #71e0ca;
  }
  button {
    height: 44px;
    min-width: 44px;
    display: grid;
    place-items: center;
    border: 1px solid #43575d;
    background: #192e36;
    color: inherit;
    border-radius: 9px;
    cursor: pointer;
    font-size: 13px;
  }
  button:disabled {
    opacity: 0.45;
  }
  .play {
    border-radius: 50%;
    background: white;
    color: #101e24;
  }
  .actions {
    grid-row: 1/3;
    grid-column: 3;
  }
  .actions button {
    padding: 0 14px;
  }
  .track {
    min-width: 0;
  }
  .track input {
    display: block;
    width: 100%;
    cursor: ew-resize;
    touch-action: none;
    accent-color: #71e0ca;
    margin: 0;
    height: 32px;
    background: transparent;
    padding: 0;
    border: 0;
  }
  .ticks {
    font: 11px var(--font-mono);
    justify-content: space-between;
    color: #b5c7c9;
    gap: 0;
  }
  @media (max-width: 750px) {
    .radar-axis {
      padding: 6px 10px;
      grid-template-columns: auto 1fr;
      gap: 4px;
      font-size: 12px;
    }
    .heading {
      grid-column: 1;
      display: grid;
      gap: 2px;
    }
    .actions {
      grid-column: 2;
      grid-row: 1;
      justify-content: end;
    }
    .actions button {
      padding: 0 8px;
    }
    .transport {
      gap: 2px;
    }
    .ticks span:not(:first-child):not(:last-child) {
      display: none;
    }
  }
</style>
