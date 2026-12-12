<script lang="ts">
  import type { Map as Chart } from 'maplibre-gl';
  import type { Point } from './traffic';
  import { nearLongitude } from './navigation';
  import { leg } from './routes.svelte';
  import { onDestroy, untrack } from 'svelte';

  let {
    map,
    points,
    marks = [],
    route = false,
    onpreview,
    oncommit,
    onselect,
  }: {
    map: Chart;
    points: Point[];
    marks?: Point[];
    route?: boolean;
    onpreview: (points?: Point[]) => void;
    oncommit: (points: Point[], index: number) => void;
    onselect: (index: number) => void;
  } = $props();
  let version = $state(0);
  $effect(() => {
    const update = () => untrack(() => version++);
    map.on('move', update);
    map.on('resize', update);
    return () => {
      map.off('move', update);
      map.off('resize', update);
    };
  });
  const project = (p: Point) =>
    map.project([nearLongitude(p[0], map.getCenter().lng), p[1]]);
  const coords = $derived.by(() => {
    void version;
    return points.map(project);
  });
  let drag = $state.raw<{
    pointer: number;
    index: number;
    insert: boolean;
    x: number;
    y: number;
    initial: Point[];
  }>();
  let proposed = $state.raw<Point[]>();
  let frame = 0;
  function begin(
    e: PointerEvent & { currentTarget: HTMLButtonElement },
    index: number,
    insert = false,
  ) {
    if (!e.isPrimary || e.button !== 0 || drag) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag = {
      pointer: e.pointerId,
      index,
      insert,
      x: e.clientX,
      y: e.clientY,
      initial: points.slice(),
    };
  }
  function move(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (!proposed && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4)
      return;
    cancelAnimationFrame(frame);
    const box = map.getContainer().getBoundingClientRect();
    const x = e.clientX - box.left,
      y = e.clientY - box.top - (e.pointerType === 'touch' ? 34 : 0);
    const edge = (v: number, size: number) =>
      v < 20 ? -4 : v > size - 20 ? 4 : 0;
    const dx = edge(x, box.width),
      dy = edge(y, box.height);
    if (dx || dy) {
      map.panBy([dx, dy], { duration: 0 });
      frame = requestAnimationFrame(() => move(e));
    }
    const target = map.unproject([x, y]).wrap();
    let point: Point = [target.lng, target.lat],
      nearest = 16;
    for (const mark of marks) {
      const projected = project(mark),
        distance = Math.hypot(projected.x - x, projected.y - y);
      if (distance < nearest) {
        point = mark;
        nearest = distance;
      }
    }
    const next = drag.initial.slice();
    next.splice(drag.index, drag.insert ? 0 : 1, point);
    proposed = next;
    onpreview(next);
  }
  function cancel() {
    cancelAnimationFrame(frame);
    drag = undefined;
    proposed = undefined;
    onpreview();
  }
  function end(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const { index, insert } = drag;
    const next = proposed;
    cancel();
    if (next) oncommit(next, index);
    else if (insert) insertMid(index);
    else onselect(index);
  }
  function insertMid(i: number) {
    const a = coords[i - 1],
      b = coords[i];
    const mid = map.unproject([(a.x + b.x) / 2, (a.y + b.y) / 2]).wrap();
    const next = points.slice();
    next.splice(i, 0, [mid.lng, mid.lat]);
    oncommit(next, i);
  }
  onDestroy(cancel);
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && drag) cancel();
  }}
/>
<div class="handles" class:route>
  {#each coords as xy, i}
    <button
      class="pin"
      aria-label={route
        ? 'Route point ' + (i + 1)
        : 'Measurement ' + (i ? 'B' : 'A')}
      style:left={xy.x + 'px'}
      style:top={xy.y + 'px'}
      onpointerdown={(e) => begin(e, i)}
      onpointermove={move}
      onpointerup={end}
      onlostpointercapture={cancel}
      onclick={(e) => {
        if (!e.detail) onselect(i);
      }}
    >
      {route ? i + 1 : i ? 'B' : 'A'}
    </button>
    {#if route && i}
      {@const a = coords[i - 1]}
      {@const span = Math.hypot(a.x - xy.x, a.y - xy.y)}
      {#if span > 84 || (drag?.insert && drag.index === i)}
        <button
          class="mid"
          aria-label={'Insert on leg ' + i}
          style:left={(xy.x + a.x) / 2 + 'px'}
          style:top={(xy.y + a.y) / 2 + 'px'}
          onpointerdown={(e) => begin(e, i, true)}
          onpointermove={move}
          onpointerup={end}
          onlostpointercapture={cancel}
          onclick={(e) => {
            if (!e.detail) insertMid(i);
          }}
        >
          +
        </button>
      {/if}
      {#if span > 72}
        <span
          style:left={(xy.x + a.x) / 2 + 'px'}
          style:top={(xy.y + a.y) / 2 - 32 + 'px'}
        >
          {leg(points[i - 1], points[i]).nm.toFixed(2)} nm
        </span>
      {/if}
    {/if}
  {/each}
</div>

<style>
  .handles {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    --ink: #076d71;
  }
  .route {
    --ink: #bf3566;
  }
  button,
  span {
    position: absolute;
    transform: translate(-50%, -50%);
    font: bold 13px var(--font-mono);
    white-space: nowrap;
  }
  button {
    pointer-events: auto;
    touch-action: none;
    cursor: grab;
    user-select: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 6px solid transparent;
    background: radial-gradient(
      circle,
      var(--ink) 57%,
      white 60%,
      white 69%,
      transparent 71%
    );
    color: white;
    padding: 0;
    box-sizing: border-box;
  }
  button.pin,
  button.mid {
    background-repeat: no-repeat;
  }
  button:active {
    cursor: grabbing;
  }
  button.mid {
    color: var(--ink);
    background: radial-gradient(
      circle,
      white 42%,
      var(--ink) 45%,
      var(--ink) 50%,
      transparent 52%
    );
    font-size: 19px;
  }
  span {
    color: #15252c;
    background: #fffe;
    border-radius: 4px;
    padding: 3px 5px;
  }
</style>
