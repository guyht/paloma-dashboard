<script lang="ts">
  /**
   * The chart. MapLibre paints the raster; this component owns only the wiring:
   * fetch the catalogue, pick a chart the server actually serves, and keep the
   * camera on the vessel until the helm drags it.
   */
  import { onMount } from 'svelte';
  import { Map, NavigationControl, ScaleControl } from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import { catalogue, resolvePair, type Chart } from './catalog';
  import { signalk } from '../../lib/signalk/client';

  let { server = '' }: { server?: string } = $props();
  let host: HTMLDivElement;
  let map: Map | null = null;
  let status = $state<'loading' | 'ready' | 'empty' | 'failed'>('loading');

  const EMPTY_STYLE = {
    version: 8 as const,
    sources: {},
    layers: [{ id: 'sea', type: 'background' as const, paint: { 'background-color': '#dfe9ea' } }]
  };

  function addChart(chart: Chart) {
    if (!map || chart.kind !== 'raster' || !chart.url) return;
    const id = `chart-${chart.id}`;
    if (map.getSource(id)) return;
    map.addSource(id, {
      type: 'raster',
      tiles: [chart.url.replace(/{-y}/g, '{y}')],
      tileSize: 256,
      minzoom: chart.minzoom,
      maxzoom: chart.paintMax ?? chart.maxzoom,
      scheme: chart.scheme
    });
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } });
  }

  async function load() {
    try {
      const res = await fetch(`${server}/signalk/v2/api/resources/charts`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const rows = catalogue(await res.json(), server || location.origin);
      const pair = resolvePair(rows, null);
      const chosen = rows.find((c) => c.id === pair[0]);
      if (!chosen) {
        status = 'empty';
        return;
      }
      addChart(chosen);
      status = 'ready';
    } catch {
      status = 'failed';
    }
  }

  onMount(() => {
    try {
      map = new Map({
        container: host,
        style: EMPTY_STYLE,
        center: [0, 0],
        zoom: 10,
        attributionControl: { compact: true },
        fadeDuration: 0
      });
    } catch {
      /* A helm must still show its instruments when the chart cannot paint.
         Losing WebGL is a degraded chart, never a blank screen. */
      status = 'failed';
      return;
    }
    map.addControl(new NavigationControl({ showCompass: true }), 'top-right');
    map.addControl(new ScaleControl({ unit: 'nautical' }), 'bottom-right');
    map.on('load', load);

    // Follow the vessel until the helm takes the camera; a helm that drifts back
    // under an operator's finger is worse than one that never followed.
    let following = true;
    const stop = signalk.subscribe(() => {
      if (!following || !map) return;
      const lat = signalk.num('navigation.position.latitude');
      const lon = signalk.num('navigation.position.longitude');
      if (lat === null || lon === null) return;
      map.easeTo({ center: [lon, lat], duration: 600 });
    });
    map.on('dragstart', () => { following = false; });

    return () => {
      stop();
      map?.remove();
      map = null;
    };
  });
</script>

<div class="relative h-full w-full overflow-hidden rounded-xl border border-rule bg-[#dfe9ea]">
  <div bind:this={host} class="h-full w-full"></div>
  {#if status !== 'ready'}
    <div class="absolute inset-0 flex items-center justify-center">
      <span class="rounded-lg bg-panel/90 px-3 py-1.5 text-[12px] font-medium text-ink-dim">
        {status === 'loading' ? 'Loading charts…' : status === 'empty' ? 'No chart the server can paint' : 'Chart catalogue unavailable'}
      </span>
    </div>
  {/if}
</div>
