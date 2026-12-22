<script lang="ts">
  import { onDestroy } from 'svelte';

  let { disabled, onarm }: { disabled: boolean; onarm: () => void } = $props();
  const holdDuration = 800;
  let holding = $state(false);
  let confirming = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelHold() {
    clearTimeout(timer);
    timer = undefined;
    holding = false;
  }
  function startHold() {
    if (disabled || holding || confirming) return;
    holding = true;
    timer = setTimeout(() => {
      cancelHold();
      if (!disabled) onarm();
    }, holdDuration);
  }
  function movePointer(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
    if (!holding) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) cancelHold();
  }
  function keyDown(event: KeyboardEvent) {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) startHold();
  }
  function keyUp(event: KeyboardEvent) {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    cancelHold();
  }
  $effect(() => {
    if (!disabled) return;
    confirming = false;
    cancelHold();
  });
  onDestroy(cancelHold);
</script>

<svelte:window onblur={cancelHold} />
<svelte:document onvisibilitychange={cancelHold} />

{#if confirming}
  <button type="button" {disabled} onclick={() => {
    confirming = false;
    if (!disabled) onarm();
  }}>Confirm arm watch</button>
  <button type="button" onclick={() => (confirming = false)}>Cancel</button>
{:else}
  <button
    class="hold-arm"
    type="button"
    {disabled}
    data-holding={holding}
    style:--hold-duration={holdDuration + 'ms'}
    aria-label="Hold to arm watch"
    onpointerdown={(event) => {
      if (event.isPrimary && event.button === 0) startHold();
    }}
    onpointermove={movePointer}
    onpointerup={cancelHold}
    onpointercancel={cancelHold}
    onpointerleave={cancelHold}
    oncontextmenu={(event) => event.preventDefault()}
    onkeydown={keyDown}
    onkeyup={keyUp}
    onblur={cancelHold}
    onclick={(event) => {
      if (!disabled && event.detail === 0) confirming = true;
    }}
  >
    {#if holding}<span class="hold-progress" aria-hidden="true"></span>{/if}
    <span class="hold-label" class:hold-size={holding}>Hold to arm watch</span>
    {#if holding}<span class="hold-label">Keep holding</span>{/if}
  </button>
{/if}

<style>
  .hold-arm {
    position: relative;
    display: grid;
    place-items: center;
    isolation: isolate;
    overflow: hidden;
    touch-action: none;
    user-select: none;
  }
  .hold-label { grid-area: 1 / 1; }
  .hold-size { visibility: hidden; }
  .hold-progress {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: #286e64;
    transform-origin: left;
    animation: arm var(--hold-duration) linear forwards;
  }
  @keyframes arm {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .hold-progress {
      animation: none;
    }
  }
</style>
