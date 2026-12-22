<script lang="ts">
  import type { Map } from 'maplibre-gl';

  let { map }: { map: Map } = $props();
  type Tick = { pixel: number; text: string };
  let meridians = $state.raw<Tick[]>([]);
  let parallels = $state.raw<Tick[]>([]);

  // Keep ticks on whole subdivisions of a nautical mile. The reference
  // coastline is north-up only here. Never draw a false grid after rotation.
  const minutes = [
    0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30,
    60, 120, 300, 600, 900, 1800,
  ];
  function ticks(
    start: number,
    end: number,
    extent: number,
    longitude: boolean,
  ) {
    const step = minutes.find((m) => m * extent >= 116 * (end - start) * 60);
    const result: Tick[] = [];
    if (!step || !(end > start)) return result;
    for (let n = Math.ceil((start * 60) / step); n * step <= end * 60; n++) {
      const value = (n * step) / 60;
      const pixel = longitude
        ? map.project([value, 0]).x
        : map.project([map.getCenter().lng, value]).y;
      const wrapped = longitude
        ? value - 360 * Math.floor((value + 180) / 360)
        : value;
      const side = longitude
        ? wrapped < 0
          ? 'W'
          : 'E'
        : wrapped < 0
          ? 'S'
          : 'N';
      const precision = Math.max(0, -Math.floor(Math.log10(step)));
      const total = Number((60 * Math.abs(wrapped)).toFixed(precision));
      const part = (total % 60)
        .toFixed(precision)
        .padStart(precision ? precision + 3 : 2, '0');
      result.push({
        pixel,
        text: Math.floor(total / 60) + '°' + part + '′' + side,
      });
    }
    return result;
  }
  $effect(() => {
    const chart = map;
    function update() {
      const { clientWidth: w, clientHeight: h } = chart.getCanvas();
      if (chart.getBearing() || chart.getPitch() || !w || !h) {
        meridians = [];
        parallels = [];
        return;
      }
      const bounds = chart.getBounds();
      meridians = ticks(bounds.getWest(), bounds.getEast(), w, true);
      parallels = ticks(bounds.getSouth(), bounds.getNorth(), h, false);
    }
    update();
    chart.on('move', update);
    chart.on('resize', update);
    return () => {
      chart.off('move', update);
      chart.off('resize', update);
    };
  });
</script>

<svg aria-hidden="true" width="100%" height="100%">
  {#each meridians as { pixel, text }}
    <line x1={pixel} x2={pixel} y1="0" y2="100%" />
    {#if pixel > (map.getCanvas().clientWidth > 740 ? 254 : 95) && pixel < map.getCanvas().clientWidth - 95}
      <text text-anchor="middle" x={pixel} y="14">{text}</text>
    {/if}
  {/each}
  {#each parallels as { pixel, text }}
    <line y1={pixel} y2={pixel} x1="0" x2="100%" />
    {#if pixel > 78 && pixel < map.getCanvas().clientHeight - 36}
      <text x="5" y={pixel - 4}>{text}</text>
    {/if}
  {/each}
</svg>

<style>
  svg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    color: #214b61;
  }
  line {
    stroke: currentColor;
    stroke-width: 0.75;
    opacity: 0.2;
  }
  text {
    font: 500 10px var(--font-ui);
    fill: currentColor;
    paint-order: stroke;
    stroke: #ffffff66;
    stroke-width: 2px;
  }
  :global(.night) svg {
    color: #a5baca;
  }
  :global(.night) text {
    stroke: #0c2534;
  }
</style>
