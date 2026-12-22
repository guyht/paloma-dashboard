<script lang="ts">
  import { ChevronUp, Crosshair, SlidersHorizontal, CloudSun, X } from '@lucide/svelte';
  import { Toggle } from 'bits-ui';
  import WindRose from './WindRose.svelte';
  import { formatReading } from './telemetry';
  let {speed, depth, course, heading, wind, direction, status, current, hasPosition, oncenter, onweather, onshow}: {
    speed?: number; depth?: number; course?: number; heading?: number; wind?: number; direction?: number;
    status: string; current: boolean; hasPosition: boolean;
    oncenter: () => void; onweather: () => void; onshow: () => void;
  } = $props();
  let glance = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
  function fold() {
    glance = false;
    trigger?.focus({preventScroll:true});
  }
  const from = $derived(formatReading(direction, '°T'));
  const knots = $derived(formatReading(wind, 'kn'));
</script>

<svelte:window onkeydown={e=>{if(glance && e.key==='Escape' && !e.defaultPrevented) fold()}}/>
<div class="chart-dock absolute z-10 bottom-[max(8px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 flex items-center gap-1 p-1 w-[min(390px,calc(100%-12px))] max-[355px]:gap-0 max-[355px]:w-full rounded-[20px] shadow-(--lift) ring-1 ring-white/15 bg-(--ink) text-white whitespace-nowrap [&_button]:flex [&_button]:flex-col [&_button]:items-center [&_button]:justify-center [&_button]:min-h-12 [&_button]:min-w-11 [&_button]:rounded-2xl [&_button]:gap-0.5 [&_button]:appearance-none [&_button]:border-0 [&_button]:text-[11px]! [&_button]:font-semibold! [&_button]:cursor-pointer">
  {#if !current}
    <span role="status" class="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 bg-[#38270e] text-amber-200 rounded-lg px-3 py-1 text-xs">
      {status !== 'Connected' ? `Signal K · ${status}` : hasPosition ? 'Stale GPS fix' : 'Waiting for GPS'}
    </span>
  {/if}
  <button aria-label={!current && hasPosition ? 'Center on last known position' : 'Center on vessel'} disabled={!hasPosition} onclick={oncenter} class="bg-transparent text-(--mint) active:bg-white/10"><Crosshair size={22}/></button>
  <Toggle.Root bind:ref={trigger} bind:pressed={glance} aria-expanded={glance} aria-label="Live instruments"
    class="flex-1 flex-row! gap-2! max-[360px]:gap-1! p-0 bg-white/8 aria-expanded:bg-white/15 text-[#b5d1d1] tabular-nums leading-tight">
    <span>SOG<b class="block text-lg leading-tight text-white max-[360px]:text-base">{formatReading(speed,'kn')}<small class="text-xs ml-0.5">kn</small></b></span>
    <span>Below keel<b class="block text-lg leading-tight text-white max-[360px]:text-base">{formatReading(depth,'m')}<small class="text-xs ml-0.5">m</small></b></span>
    <ChevronUp size={15} class="max-[360px]:hidden text-(--mint) motion-safe:transition-transform {glance ? 'rotate-180' : ''}"/>
  </Toggle.Root>
  <button aria-label="Open Weather" onclick={onweather} class="bg-transparent text-white px-1.5 active:bg-white/10"><CloudSun size={20}/>Weather</button>
  <button aria-label="Show controls" aria-expanded="false" onclick={onshow} class="px-2 bg-(--mint) text-(--ink) active:bg-[#9cf6e6]"><SlidersHorizontal size={20}/>Controls</button>
  {#if glance}
    <div role="group" aria-label="Live readings" class={['absolute inset-x-0 bottom-full rounded-[20px] bg-(--ink) text-white shadow-(--lift) ring-1 ring-white/15 flex items-center justify-around gap-2 p-2 motion-safe:transition motion-safe:duration-150 starting:translate-y-2 starting:opacity-0',current?'mb-2':'mb-9']}>
      <div class="w-28 short:w-20 text-(--mint) [&_svg]:[--needle:#79ebd2]!">
        {#if from !== '—'}<WindRose direction={from} speed={knots}/>
        {:else}<div class="text-center text-sm">True wind<br/>{knots} kn<br/>Direction —</div>{/if}
      </div>
      <dl class="m-0 flex-1 grid grid-cols-[auto_1fr] items-center gap-x-1 gap-y-1 text-xs text-[#b5d1d1] [&_dd]:m-0 [&_dd]:text-right [&_dd]:text-base [&_dd]:text-white [&_dd]:font-[family-name:var(--font-num)]">
        <dt>Wind from</dt><dd>{from}°T</dd>
        <dt>Course</dt><dd>{formatReading(course,'°T')}°T</dd>
        <dt>Heading</dt><dd>{formatReading(heading,'°T')}°T</dd>
      </dl>
      <button class="bg-white/10 text-white self-start" aria-label="Close live readings" onclick={fold}><X size={18}/></button>
    </div>
  {/if}
</div>
