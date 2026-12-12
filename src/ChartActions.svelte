<script module lang="ts">
  export type ChartAction =
    | 'Add waypoint'
    | 'Add note'
    | 'Start route'
    | 'Append to route'
    | 'Measure from here'
    | 'Weather here';
</script>

<script lang="ts">
  import {
    MapPinPlus,
    NotebookPen,
    Route,
    ListPlus,
    Ruler,
    CloudSun,
    Copy,
    Check,
    X,
  } from '@lucide/svelte';
  import type { Point } from './traffic';
  import { formatPosition, formatLeg } from './navigation';
  import { leg } from './routes.svelte';
  import { tick } from 'svelte';
  let {
    own,
    append,
    onaction,
  }: {
    own?: Point;
    append: boolean;
    onaction: (action: ChartAction, point: Point) => void;
  } = $props();
  let dialog: HTMLDialogElement;
  let selected = $state<Point>();
  const options = [
    ['Add waypoint', MapPinPlus],
    ['Add note', NotebookPen],
    ['Start route', Route],
    ['Append to route', ListPlus],
    ['Measure from here', Ruler],
    ['Weather here', CloudSun],
  ] as const;
  let coordinates = $state<HTMLInputElement>();
  let copyState = $state<'ready' | 'copied' | 'manual'>('ready');
  async function copyPosition() {
    const point = selected;
    if (!coordinates) return;
    try {
      await navigator.clipboard.writeText(coordinates.value);
      if (selected === point) copyState = 'copied';
    } catch {
      if (!coordinates || selected !== point || !dialog.open) return;
      coordinates.focus();
      coordinates.select();
      copyState = 'manual';
    }
  }
  export async function show(point: Point, x: number, y: number) {
    copyState = 'ready';
    selected = point;
    await tick();
    dialog.showModal();
    dialog.style.left =
      Math.max(8, Math.min(x + 8, innerWidth - dialog.offsetWidth - 8)) + 'px';
    dialog.style.top =
      Math.max(8, Math.min(y + 8, innerHeight - dialog.offsetHeight - 8)) +
      'px';
  }
</script>

<dialog
  bind:this={dialog}
  aria-label="Chart location"
  onpointerdown={(event) => {
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      )
        dialog.close();
    }
  }}
>
  {#if selected}
    <div class="location">
      <input
        bind:this={coordinates}
        aria-label="Coordinates"
        readonly
        value={formatPosition(selected)}
      />
      <button class="copy" aria-label="Copy coordinates" onclick={copyPosition}>
        {#if copyState === 'copied'}<Check />{:else}<Copy />{/if}
      </button>
      <span role="status">
        {copyState === 'copied'
          ? 'Copied'
          : copyState === 'manual'
            ? 'Copy selected coordinates'
            : ''}
      </span>
      {#if own}<small>{formatLeg(leg(own, selected))} from boat</small>{/if}
    </div>
    {#each options as [option, Icon]}
      {#if append || option !== 'Append to route'}
        <button
          onclick={() => {
            dialog.close();
            if (selected) onaction(option, selected);
          }}
        >
          <Icon />{option}
        </button>
      {/if}
    {/each}
    <button onclick={() => dialog.close()}><X />Cancel</button>
  {/if}
</dialog>

<style>
  dialog {
    position: fixed;
    margin: 0;
    padding: 6px;
    width: min(316px, 94vw);
    max-height: calc(100dvh - 20px);
    border: 1px solid #35464a;
    background: #0c191f;
    color: #effafa;
    border-radius: 14px;
    box-shadow: 0 8px 30px #0005;
  }
  dialog::backdrop {
    background: #02131a14;
  }
  .location {
    position: relative;
    padding: 10px 46px 10px 10px;
    font: 600 13px var(--font-number, monospace);
    color: #74dacb;
  }
  small {
    display: block;
    margin-top: 6px;
    color: #d3e4e5;
  }
  input {
    width: 100%;
    padding: 0;
    color: inherit;
    font: inherit;
    background: none;
    border: none;
  }
  .copy {
    position: absolute;
    right: 0;
    top: 0;
    width: 44px;
    border: 0;
  }
  button :global(svg) {
    width: 20px;
    height: 20px;
    color: #74dacb;
  }
  button {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    text-align: left;
    min-height: 44px;
    background: none;
    border: none;
    border-top: 1px solid #ffffff20;
    color: inherit;
    padding: 0 12px;
  }
  button:hover,
  button:focus-visible {
    background: #ffffff18;
  }
</style>
