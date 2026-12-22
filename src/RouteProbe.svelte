<script lang="ts">
  import { Marker, type Map } from 'maplibre-gl';
  import { untrack } from 'svelte';
  import type { RouteProbe } from './chart-session.svelte';
  import { nearLongitude } from './navigation';
  import { weatherTime } from './weather';

  let { map, probe }: { map: Map; probe: RouteProbe } = $props();
  let node: HTMLDivElement;
  let badge = $state.raw<{ left: number; top: number }>();
  const eta = $derived(weatherTime(probe.eta));

  $effect(() => {
    const chart = map, canvas = chart.getCanvas();
    const point = probe.point;
    const marker = new Marker({ element: node, subpixelPositioning: true })
      .setLngLat([nearLongitude(point[0], chart.getCenter().lng), point[1]])
      .addTo(chart);
    // Paint under ownship and AIS markers, even when the scan opens last.
    canvas.after(node);
    function place() {
      const { x, y } = chart.project([nearLongitude(point[0], chart.getCenter().lng), point[1]]);
      const area = chart.getContainer().parentElement!.getBoundingClientRect();
      const width = 144, height = 44;
      const controls = chart.getContainer().closest('.chart')?.querySelectorAll(
        '.map-caption, .maplibregl-ctrl, .measure, .center, .ownship, .traffic-chart-label, .traffic-marker, .traffic-cluster, .traffic-render-count',
      );
      const boxes = Array.from(controls ?? [], el => el.getBoundingClientRect()).filter(r => r.width && r.height);
      const left = Math.max(5, Math.min(area.width - width - 5, x - width / 2));
      badge = undefined;
      if (x < 0 || x > area.width || y < 0 || y > area.height || left + width > area.width) return;
      for (const top of [y - height - 21, y + 21]) {
        if (top < 5 || top + height > area.height - 5) continue;
        const l = area.left + left, t = area.top + top;
        if (boxes.some(r => r.right + 3 > l && r.left - 3 < l + width && r.bottom + 3 > t && r.top - 3 < t + height)) continue;
        badge = { left: left - x, top: top - y };
        break;
      }
    }
    const update = () => untrack(place);
    update();
    chart.on('moveend', update);
    chart.on('resize', update);
    return () => {
      chart.off('moveend', update);
      chart.off('resize', update);
      marker.remove();
    };
  });
</script>

<div hidden>
  <div bind:this={node} role="img" aria-label={`Route forecast · ${probe.place} · ETA ${eta} · ${probe.reading}`}
    class="pointer-events-none! size-8 rounded-full border-[3px] border-current ring-[2px] ring-[#092332] shadow-[inset_0_0_0_2px_#092332]" style:color={probe.accent}>
    {#if badge}
      <div class="absolute top-1/2 left-1/2 w-36 h-11 flex flex-col justify-center rounded-lg bg-[#092332] border border-current shadow-md text-center whitespace-nowrap tabular-nums"
        style:transform={`translate(${badge.left}px,${badge.top}px)`}>
        <b class="text-[13px] leading-4">{probe.reading}</b>
        <span class="text-[#d6e8ed] text-[10px] leading-4">ETA {eta}</span>
      </div>
    {/if}
  </div>
</div>
