<script lang="ts">
  import { untrack } from 'svelte';
  import { X } from '@lucide/svelte';
  import type { Map } from 'maplibre-gl';
  import { nearLongitude } from './navigation';
  import {
    fieldNames,
    fields,
    pointDirection,
    sample,
    weatherNumber,
    type Overlay,
  } from './weather';
  import type { Point } from './traffic';

  let {
    map,
    samples,
    point,
    overlay,
    onpick,
  }: {
    map: Map;
    samples?:Point[];
    point: Point;
    overlay: Overlay | null;
    onpick: (point?: Point) => void;
  } = $props();

  let version = $state(0);
  let drag = $state.raw<{ id: number; dx: number; dy: number }>();
  let preview = $state.raw<Point>();
  const location = $derived(preview ?? point);
  $effect(() => {
    // Chart movement can be triggered by another reactive effect (boat follow).
    const update = () => untrack(() => version++);
    map.on('move', update);
    map.on('resize', update);
    return () => {
      map.off('move', update);
      map.off('resize', update);
    };
  });
  const dots=$derived.by(()=>{
    void version;
    if(!samples || preview)return;
    return samples.map(p=>map.project([nearLongitude(p[0],map.getCenter().lng),p[1]]));
  });
  const pin = $derived.by(() => {
    void version;
    const { x, y } = map.project([
      nearLongitude(location[0], map.getCenter().lng),
      location[1],
    ]);
    const { clientWidth: w, clientHeight: h } = map.getContainer().parentElement!;
    if (x < 0 || x > w || y < 0 || y > h) return;
    // On a short phone chart, dock beside the chart selector when the
    // readout would overlap the colour scale at the lower left.
    const above = y >= 68;
    const top = above ? Math.max(4, y - 76) : y + 22;
    const dock = w <= 540 && top + 60 > h - 110 && x < 282;
    const left = Math.max(dock ? 64 : 4, Math.min(x - 88, w - 244));
    if (dock && above) return { x, y, left, top: 4 };
    return { x, y, left, top };
  });
  const reading = $derived.by(() => {
    if (!overlay?.picker || overlay.picker.isLand?.(location)) return;
    const { layer, grid, period, origin } = overlay.picker;
    const { field } = overlay;
    const value = sample(layer, grid, location);
    if (value === null) return;
    const unit = fields[field];
    const bearing = pointDirection(layer, grid, location, field);
    const seconds = period && sample(layer,period,location);
    const from = origin && sample(layer,origin,location);
    return {
      value: weatherNumber(value, unit) + (unit === '°' ? '' : ' ') + unit,
      direction: field==='wave' || field==='swell'
        ? `${seconds?.toFixed(1) ?? '—'} s · ${from == null || value<=0 ? 'direction —' : 'from '+weatherNumber(from,'°')+'°'}` :
        bearing === null
          ? ''
          : (field === 'wind' ? 'from ' : 'to ') + bearing + '°',
    };
  });
  function start(e: PointerEvent) {
    if (!pin || !e.isPrimary || e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, dx: pin.x - e.clientX, dy: pin.y - e.clientY };
  }
  function at(x: number, y: number): Point {
    const canvas = map.getContainer().parentElement!;
    const p = map
      .unproject([
        Math.min(canvas.clientWidth - 1, Math.max(1, x)),
        Math.min(canvas.clientHeight - 1, Math.max(1, y)),
      ])
      .wrap();
    return [p.lng, p.lat];
  }
  function move(e: PointerEvent) {
    if (drag?.id === e.pointerId)
      preview = at(e.clientX + drag.dx, e.clientY + drag.dy);
  }
  function cancel() {
    drag = undefined;
    preview = undefined;
  }
  function finish(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    if (preview) onpick(preview);
    cancel();
  }
  function nudge(e: KeyboardEvent) {
    if (!pin || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const d = e.shiftKey ? 40 : 8;
    onpick(
      at(
        pin.x + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0),
        pin.y + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0),
      ),
    );
  }
</script>

{#if dots}
  <svg class="absolute inset-0 w-full h-full pointer-events-none" aria-label="Weather sample positions" role="img">
    {#each dots as dot,i}
      <circle cx={dot.x} cy={dot.y} r={i===1?8:15} stroke="#062936" stroke-width="4" fill="none"/>
      <circle cx={dot.x} cy={dot.y} r={i===1?8:15} stroke="#ffda88" stroke-width="2" fill={i===1?'#0b2936':'none'}/>
      {#if i===1}<circle cx={dot.x} cy={dot.y} r="3" fill="#ffda88"/>{/if}
    {/each}
  </svg>
{/if}
{#if pin}
  <button
    class="probe"
    aria-label="Move forecast point"
    title="Drag to inspect another location"
    style:left={pin.x + 'px'}
    style:top={pin.y + 'px'}
    onpointerdown={start}
    onpointermove={move}
    onpointerup={finish}
    onpointercancel={cancel}
    onlostpointercapture={cancel}
    onkeydown={nudge}
  >
    <span role="img" aria-label="Picked weather point"></span>
  </button>
  <div class="probe-card" style:left={pin.left + 'px'} style:top={pin.top + 'px'}>
    <div>
      <small>
        {overlay ? fieldNames[overlay.field] : 'Forecast'}{overlay?.stale
          ? ' · Stale'
          : ''}
      </small>
      <b class="weather-point-reading">
        {reading?.value ?? (overlay ? 'No coverage' : 'Unavailable')}
      </b>
      {#if reading?.direction}<span>{reading.direction}</span>{/if}
    </div>
    <button aria-label="Clear forecast point" onclick={() => onpick()}>
      <X size={19} />
    </button>
  </div>
{/if}

<style>
  .probe,
  .probe-card {
    position: absolute;
    z-index: 3;
  }
  button {
    padding: 0;
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    cursor: pointer;
    border: 0;
    background: transparent;
    color: inherit;
  }
  .probe {
    transform: translate(-50%, -50%);
    touch-action: none;
    cursor: grab;
  }
  .probe:active {
    cursor: grabbing;
  }
  .probe span {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid white;
    box-shadow: 0 0 0 2px #0c242e;
    background: radial-gradient(circle, #fff 0 3px, #102c3888 4px);
  }
  .probe-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: #f1fbfa;
    background: #0e2029;
    border: 1px solid #c8eeea99;
    border-radius: 10px;
    box-shadow: 0 4px 14px #09222e30;
    font-size: 12px;
    pointer-events: none;
  }
  .probe-card div {
    padding: 5px 8px 6px;
    min-width: 95px;
  }
  .probe-card small {
    display: block;
    color: #a9ded7;
    font: 600 11px/1.3 var(--font-mono);
    text-transform: uppercase;
  }
  b {
    font: 700 15px/1.4 var(--font-mono);
  }
  .probe-card span {
    white-space: nowrap;
    color: #d6ebee;
    margin-left: 4px;
  }
  .probe-card button {
    pointer-events: auto;
    border-left: 1px solid #ffffff29;
  }
</style>
