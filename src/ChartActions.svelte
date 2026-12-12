<script module lang="ts">
  export type ChartAction = 'Add waypoint' | 'Add note' | 'Start route' | 'Append to route' | 'Measure from here' | 'Weather here';
</script>
<script lang="ts">
  import type { Point } from './traffic';
  import { formatPosition, formatLeg } from './navigation';
  import { leg } from './routes.svelte';
  import { tick } from 'svelte';
  let { own, append, onaction }: {
    own?: Point;
    append: boolean;
    onaction: (action: ChartAction, point: Point) => void;
  } = $props();
  let dialog: HTMLDialogElement;
  let selected = $state<Point>();
  const options: ChartAction[] = ['Add waypoint','Add note','Start route','Append to route','Measure from here','Weather here'];
  export async function show(point: Point, x: number, y: number) {
    selected = point;
    await tick();
    dialog.showModal();
    dialog.style.left = Math.max(8, Math.min(x+8, innerWidth-dialog.offsetWidth-8)) + 'px';
    dialog.style.top = Math.max(8, Math.min(y+8, innerHeight-dialog.offsetHeight-8)) + 'px';
  }
</script>

<dialog bind:this={dialog} aria-label="Chart location" onpointerdown={event => {
  if(event.target === dialog) {
    const box = dialog.getBoundingClientRect();
    if(event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  }
}}>
  {#if selected}
    <header>{formatPosition(selected)}
      {#if own}<small>{formatLeg(leg(own,selected))} from boat</small>{/if}
    </header>
    {#each options as option}
      {#if append || option !== 'Append to route'}
        <button onclick={() => { dialog.close(); if(selected) onaction(option,selected); }}>{option}</button>
      {/if}
    {/each}
    <button onclick={() => dialog.close()}>Cancel</button>
  {/if}
</dialog>

<style>
  dialog { position:fixed; margin:0; padding:6px; width:min(270px, 94vw); max-height:calc(100dvh - 20px); border:1px solid #35464a; background:#0c191f; color:#effafa; border-radius:14px; box-shadow:0 8px 30px #0005 }
  dialog::backdrop { background:#02131a14 }
  header { padding:12px; font:600 13px var(--font-number, monospace); color:#74dacb }
  small { display:block; margin-top:6px; color:#d3e4e5 }
  button {display:block; width:100%; text-align:left; min-height:44px; background:none; border:none; border-top:1px solid #ffffff20; color:inherit; padding:0 12px}
  button:hover,button:focus-visible {background:#ffffff18}
</style>
