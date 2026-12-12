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
    selected = -1,
    onpreview,
    oncommit,
    onselect,
    onaction,
  }: {
    map: Chart;
    points: Point[];
    marks?: Point[];
    route?: boolean;
    selected?: number;
    onpreview: (points?: Point[]) => void;
    oncommit: (points: Point[], index: number) => void;
    onaction?: (action: 'move' | 'insert' | 'delete', index: number) => void;
    onselect: (index: number) => void;
  } = $props();
  let menu = $state<HTMLDialogElement>()!;
  let pointIndex = $state(0);
  function selectPoint(i: number) {
    onselect(i);
    if (!route || !onaction || !coords[i]) return;
    pointIndex = i;
    const box = map.getContainer().getBoundingClientRect();
    const { x, y } = coords[i];
    menu.showModal();
    const width = menu.offsetWidth,
      height = menu.offsetHeight;
    const right = box.left + x + width + 30 < window.innerWidth;
    const below = !right && box.left + x < width + 30;
    const left = box.left + x + (right ? 25 : below ? -width / 2 : -width - 25);
    menu.style.left =
      Math.max(6, Math.min(left, window.innerWidth - width - 6)) + 'px';
    menu.style.top =
      Math.max(
        6,
        Math.min(
          box.top + y + (below ? 26 : -height / 2),
          window.innerHeight - height - 6,
        ),
      ) + 'px';
  }
  function act(action: 'move' | 'insert' | 'delete') {
    menu.close();
    map.getCanvas().focus({ preventScroll: true });
    onaction?.(action, pointIndex);
  }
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
  // Separate overlapping ruler grips without changing either measured point.
  const grips = $derived.by(() => {
    if (route || coords.length !== 2) return coords;
    const [a, b] = coords;
    const dx = b.x - a.x, dy = b.y - a.y;
    const span = Math.hypot(dx, dy);
    if (span >= 48) return coords;
    const ux = span ? dx / span : 1, uy = span ? dy / span : 0;
    return coords.map(({ x, y }, i) => ({
      x: x + (i ? 26 : -26) * ux,
      y: y + (i ? 26 : -26) * uy,
    }));
  });
  // Leave a crossing clear for the chart's nearest-leg hit test. Index
  // handles by touch-sized cells so long routes stay cheap to pan.
  const crowded = $derived.by(() => {
    const hidden = new Set<number>();
    const cells = new Map<string, { x: number; y: number; index: number }[]>();
    if (!route) return hidden;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i];
      if (Math.hypot(a.x - b.x, a.y - b.y) <= 72) continue;
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      const col = Math.floor(x / 44), row = Math.floor(y / 44);
      for (let u = col - 1; u <= col + 1; u++) {
        for (let v = row - 1; v <= row + 1; v++) {
          for (const other of cells.get(u + ',' + v) ?? []) {
            if (Math.abs(x - other.x) < 44 && Math.abs(y - other.y) < 44) {
              hidden.add(i);
              hidden.add(other.index);
            }
          }
        }
      }
      const key = col + ',' + row;
      const cell = cells.get(key) ?? [];
      cell.push({ x, y, index: i });
      cells.set(key, cell);
    }
    return hidden;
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
  const moving = $derived(proposed && drag ? drag.index : -1);
  function legLabelY(x: number, y: number) {
    // Leave space above the selected pin for its name and bearing.
    const pin = moving < 0 ? coords[selected] : undefined;
    const nearFlag = pin && Math.abs(pin.x - x) < 150 && Math.abs(pin.y - y) < 34;
    return y + (nearFlag ? 32 : -32);
  }
  const original = $derived.by(() => {
    void version;
    if (!route || !drag || !proposed) return [];
    const { index, insert, initial } = drag;
    return initial.slice(Math.max(index - 1, 0), index + (insert ? 1 : 2)).map(project);
  });
  // Open menus on click, after touch release. Otherwise the same tap can
  // activate whichever dialog action appears underneath the finger.
  let suppressClick = false;
  let frame = 0;
  function begin(
    e: PointerEvent & { currentTarget: HTMLButtonElement },
    index: number,
    insert = false,
  ) {
    if (!e.isPrimary || e.button !== 0 || drag) return;
    suppressClick = false;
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
    suppressClick = !!next;
    if (next) oncommit(next, index);
    else if (insert) insertMid(index);
    else if (!route) onselect(index);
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
    if (e.key === 'Escape' && drag) {
      e.preventDefault();
      cancel();
    }
  }}
/>
{#if route}
  <dialog
    bind:this={menu}
    aria-label="Route point actions"
    onpointerdown={(e) => {
      if (e.target === menu) menu.close();
    }}
    onkeydown={(e) => {
      if (['Delete', 'Backspace'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        act('delete');
      }
    }}
  >
    <div>
      <strong>WP {pointIndex + 1}</strong>
      <button onclick={() => act('move')}>Move point</button>
      <button onclick={() => act('insert')}>Insert point after</button>
      <button class="delete" onclick={() => act('delete')}>Delete point</button>
      <button onclick={() => menu.close()}>Close</button>
    </div>
  </dialog>
{/if}
<div class="handles" class:route>
  {#if original.length}
    <svg class="original" width="100%" height="100%" aria-hidden="true">
      <polyline points={original.map(p => p.x + ',' + p.y).join(' ')}
        fill="none" stroke="#6b2846" stroke-width="2" stroke-dasharray="6 5"/>
    </svg>
  {/if}
  {#if grips !== coords}
    <svg width="100%" height="100%" aria-hidden="true">
      {#each coords as dot, i}
        <line x1={dot.x} y1={dot.y} x2={grips[i].x} y2={grips[i].y}
          stroke="var(--ink)" stroke-width="1.5" />
        <circle cx={dot.x} cy={dot.y} r="3.5" fill="var(--ink)" stroke="white" />
      {/each}
    </svg>
  {/if}
  {#each grips as xy, i}
    <button
      class="pin"
      class:chosen={route && (moving >= 0 ? moving : selected) === i}
      aria-pressed={route ? (moving >= 0 ? moving : selected) === i : undefined}
      aria-label={route
        ? 'Route point ' + (i + 1)
        : 'Measurement ' + (i ? 'B' : 'A')}
      style:left={xy.x + 'px'}
      style:top={xy.y + 'px'}
      oncontextmenu={(e) => {
        if (route) {
          e.preventDefault();
          suppressClick = true;
          cancel();
          selectPoint(i);
        }
      }}
      onpointerdown={(e) => begin(e, i)}
      onpointermove={move}
      onpointerup={end}
      onlostpointercapture={cancel}
      onclick={(e) => {
        if (!e.detail || (route && !suppressClick)) selectPoint(i);
      }}
    >
      {route ? i + 1 : i ? 'B' : 'A'}
    </button>
    {#if route && i}
      {@const a = coords[i - 1]}
      {@const span = Math.hypot(a.x - xy.x, a.y - xy.y)}
      {#if (span > 84 && !crowded.has(i)) || (drag?.insert && drag.index === i)}
        <button
          class="mid"
          class:dragging={moving >= 0}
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
      {#if span > 72 && !crowded.has(i)}
        <span
          class:affected={moving >= 0 && (i === moving || i === moving + 1)}
          style:left={(xy.x + a.x) / 2 + 'px'}
          style:top={legLabelY((xy.x + a.x) / 2, (xy.y + a.y) / 2) + 'px'}
        >
          {leg(points[i - 1], points[i]).nm.toFixed(2)} nm
        </span>
      {/if}
    {/if}
  {/each}
</div>

<style>
  dialog {
    margin: 0;
    padding: 0;
    position: fixed;
    inset: auto;
    border: 1px solid #53656a;
    border-radius: 12px;
    background: #0d1c22;
    color: white;
    box-shadow: 0 6px 25px #0004;
  }
  dialog::backdrop {
    background: #0c253015;
  }
  dialog div {
    display: grid;
    width: 202px;
    padding: 6px;
  }
  dialog strong {
    padding: 7px 12px;
    color: #8ee4cf;
  }
  dialog button {
    min-height: 44px;
    text-align: left;
    padding: 8px 12px;
    background: transparent;
    color: white;
    border: 0;
    border-top: 1px solid #304147;
  }
  dialog button:hover {
    background: #274049;
  }
  dialog .delete {
    color: #ff9f8c;
  }
  .handles {
    z-index: 1;
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    --ink: #076d71;
  }
  .route {
    --ink: #bf3566;
  }
  .handles button,
  span {
    position: absolute;
    transform: translate(-50%, -50%);
    font: bold 13px var(--font-mono);
    white-space: nowrap;
  }
  .handles button {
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
  .chosen {
    box-shadow: 0 0 0 2px #a22959, inset 0 0 0 6px #a2295920;
    z-index: 1;
  }
  .dragging {opacity: 0}
  span.affected {color: white; background: #92254d}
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
    ) no-repeat;
    font-size: 19px;
  }
  span {
    color: #15252c;
    background: #fffe;
    border-radius: 4px;
    padding: 3px 5px;
  }
</style>
