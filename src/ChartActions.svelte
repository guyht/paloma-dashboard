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
  import { signalK } from './signal-k';
  import {
    MapPinPlus,
    NotebookPen,
    Route,
    ListPlus,
    Ruler,
    CloudSun,
    Copy,
    Check,
    Crosshair,
    X,
  } from '@lucide/svelte';
  import type { Point } from './traffic';
  import { formatPosition, formatLeg } from './navigation';
  import { leg } from './routes.svelte';
  import { Popover } from 'bits-ui';

  let {
    own,
    append,
    onaction,
  }: {
    own?: Point;
    append: boolean;
    onaction: (action: ChartAction, point: Point) => void;
  } = $props();
  let open = $state(false);
  let returnFocus: HTMLElement | undefined;
  let boundary = $state.raw<Element | undefined>();
  let location = $state.raw<{ x: number; y: number; canvas: HTMLElement }>();
  let anchor = $state.raw<{getBoundingClientRect: () => DOMRect; contextElement: HTMLElement}>();
  let close = $state<HTMLButtonElement | null>(null);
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
      if (!coordinates || selected !== point || !open) return;
      coordinates.focus();
      coordinates.select();
      copyState = 'manual';
    }
  }
  export function show(point: Point, x: number, y: number, canvas: HTMLElement) {
    returnFocus = canvas;
    boundary = canvas.closest('.workspace') ?? undefined;
    location = { x, y, canvas };
    copyState = 'ready';
    selected = point;
    open = true;
  }
  $effect(() => {
    if (!open || !location) return;
    const {x, y, canvas} = location;
    const area = boundary;
    function position() {
      // Floating UI observes the canvas, not an arbitrary collision boundary.
      // Refresh the virtual anchor when a warning moves the workspace edge.
      const box = area?.getBoundingClientRect();
      const top = box ? Math.max(box.top + 8, Math.min(y, box.bottom - 8)) : y;
      anchor = { getBoundingClientRect: () => new DOMRect(x, top, 0, 0), contextElement: canvas };
    }
    position();
    if (!area) return;
    const resize = new ResizeObserver(position);
    resize.observe(area);
    return () => resize.disconnect();
  });
</script>

<Popover.Root bind:open>
  <Popover.Portal to="main">
  <Popover.Content customAnchor={anchor} strategy="fixed" side="bottom" sideOffset={10}
    collisionBoundary={boundary} collisionPadding={8} trapFocus={false} aria-label="Chart location"
    class="chart-popup relative z-[15] flex w-64 max-w-[calc(100vw-16px)] max-h-[min(380px,65dvh,var(--bits-popover-content-available-height,65dvh))] flex-col overflow-hidden rounded-xl bg-(--ink) text-[#e9f3f4] shadow-(--lift) ring-1 ring-white/20"
    onOpenAutoFocus={event => {event.preventDefault(); close?.focus({preventScroll:true});}}
    onCloseAutoFocus={event => {
      event.preventDefault();
      returnFocus?.focus({ preventScroll: true });
    }}>
    {#if selected}
        <div class="flex shrink-0 items-center gap-1 border-b border-white/15 pl-2">
          <Crosshair size={15} aria-hidden="true" class="shrink-0 text-(--mint)"/>
          <input bind:this={coordinates} aria-label="Coordinates" readonly value={formatPosition(selected)}
            class="w-full min-w-0 border-0 bg-transparent text-inherit font-(family-name:--font-num) text-[11px]"/>
          <button class="grid size-11 shrink-0 place-items-center border-0 bg-transparent text-white" aria-label="Copy coordinates" onclick={copyPosition}>
            {#if copyState === 'copied'}<Check size={17}/>{:else}<Copy size={17}/>{/if}
          </button>
          <Popover.Close bind:ref={close} aria-label="Close chart location" class="grid size-11 shrink-0 place-items-center border-0 bg-transparent text-white"><X size={19}/></Popover.Close>
        </div>
        <span class="sr-only" role="status">
          {copyState === 'copied' ? 'Copied' : copyState === 'manual' ? 'Copy selected coordinates' : ''}
        </span>
      <div class="grid min-h-0 grid-cols-2 gap-1 overflow-auto overscroll-contain p-1.5">
        {#each options as [option, Icon]}
          {#if (append || option !== 'Append to route') && !(signalK.readOnly && option === 'Add waypoint')}
            <button class="flex min-h-11 items-center gap-1.5 rounded-lg border-0 bg-white/10 px-2 text-left text-xs leading-tight text-inherit hover:bg-white/20" onclick={() => {
              open = false;
              if (selected) onaction(option, selected);
            }}><Icon size={16} aria-hidden="true" class="shrink-0"/>{option}</button>
          {/if}
        {/each}
        {#if own}<small class="col-span-2 px-1 text-[11px] text-[#bdd6da]">{formatLeg(leg(own, selected))} from boat</small>{/if}
      </div>
    {/if}
  </Popover.Content>
  </Popover.Portal>
</Popover.Root>
