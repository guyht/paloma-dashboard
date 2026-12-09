<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Map,
    Marker,
    setWorkerUrl,
    NavigationControl,
    ScaleControl,
  } from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { discoverCharts, type RasterChart } from './charts';
  import { Crosshair, Layers, Navigation2 } from '@lucide/svelte';
  import coastline from 'world-atlas/land-10m.json?url';
  import { feature } from 'topojson-client';
  let {
    position,
    fresh,
    heading,
  }: { position?: [number, number]; fresh: boolean; heading?: number } =
    $props();
  let host: HTMLDivElement, symbol: HTMLDivElement;
  let map = $state.raw<Map>();
  let marker: Marker;
  let following = true;
  let error = $state('');
  let coastReady = $state(false);
  let charts = $state<RasterChart[]>([]);
  let selected = $state<RasterChart>();
  let chooser = $state(false);
  let catalogueStatus = $state('Loading local charts');
  function selectChart(chart?: RasterChart) {
    if (!map) return;
    if (map.getLayer('local-chart')) map.removeLayer('local-chart');
    if (map.getSource('local-chart')) map.removeSource('local-chart');
    selected = chart;
    chooser = false;
    error = '';
    if (chart) {
      map.addSource('local-chart', {
        type: 'raster',
        tiles: [chart.url],
        tileSize: 256,
        minzoom: chart.minzoom,
        maxzoom: chart.maxzoom,
        bounds: chart.bounds,
      });
      map.addLayer({
        id: 'local-chart',
        type: 'raster',
        source: 'local-chart',
      });
    }
  }
  function recenter() {
    if (!position || !map) return;
    following = true;
    map.jumpTo({ center: position });
  }
  onMount(() => {
    const abort = new AbortController();
    try {
      setWorkerUrl(workerUrl);
      const chart = new Map({
        container: host,
        center: [-79.9, 9.36],
        zoom: 9,
        maxZoom: 13,
        attributionControl: false,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: 'sea',
              type: 'background',
              paint: { 'background-color': '#c7dfe6' },
            },
          ],
        },
      });
      map = chart;
      marker = new Marker({ element: symbol, rotationAlignment: 'map' });
      chart.addControl(
        new NavigationControl({ showCompass: false }),
        'bottom-right',
      );
      chart.addControl(new ScaleControl({ unit: 'nautical' }), 'bottom-left');
      chart.on('error', (event) => {
        if ('sourceId' in event && event.sourceId === 'local-chart')
          error = 'Local chart tile unavailable';
      });
      chart.on('dragstart', () => (following = false));
      chart.on('load', async () => {
        try {
          const topology = await (
            await fetch(coastline, { signal: abort.signal })
          ).json();
          if (abort.signal.aborted) return;
          chart.addSource('coast', {
            type: 'geojson',
            data: feature(topology, topology.objects.land),
          });
          chart.addLayer({
            id: 'land',
            type: 'fill',
            source: 'coast',
            paint: { 'fill-color': '#f1ede0', 'fill-outline-color': '#968f7d' },
          });
          chart.once('idle', () => (coastReady = true));
          try {
            const available = await discoverCharts(abort.signal);
            if (abort.signal.aborted) return;
            charts = available;
            catalogueStatus = charts.length
              ? 'Local raster charts'
              : 'No local raster charts';
            if (charts.length === 1) selectChart(charts[0]);
          } catch {
            if (!abort.signal.aborted)
              catalogueStatus = 'Chart catalogue unavailable';
          }
        } catch {
          if (!abort.signal.aborted) error = 'Coastline unavailable';
        }
      });
      const observer = new ResizeObserver(() => chart.resize());
      observer.observe(host);
      return () => {
        abort.abort();
        observer.disconnect();
        chart.remove();
      };
    } catch {
      error = 'Map renderer unavailable';
    }
  });
  $effect(() => {
    if (!map || !marker) return;
    if (!position) {
      marker.remove();
      return;
    }
    marker
      .setLngLat(position)
      .setRotation(heading ?? 0)
      .addTo(map);
    if (following) map.setCenter(position);
  });
</script>

<section class="chart" data-ready={coastReady} aria-label="Vessel position map">
  <div class="canvas" bind:this={host}></div>
  <div
    class="ownship"
    class:stale={!fresh}
    bind:this={symbol}
    aria-label={fresh ? 'Vessel position' : 'Last known position'}
  >
    <Navigation2 size={32} fill="currentColor" />
  </div>
  <div class="map-caption">
    <button
      class="chart-source"
      aria-label="Chart sources"
      aria-expanded={chooser}
      onclick={() => (chooser = !chooser)}
    >
      <Layers size={20} /><span>
        <b>{selected?.name ?? 'Position plot'}</b><small>
          {selected
            ? 'Signal K · Local raster chart'
            : 'Natural Earth · General coastline'}
        </small>
      </span>
    </button>
    {#if chooser}
      <div class="source-list">
        <small>{catalogueStatus}</small>
        {#each charts as chart}
          <button
            aria-pressed={selected?.url === chart.url}
            onclick={() => selectChart(chart)}
          >
            {chart.name}
          </button>
        {/each}
        <button aria-pressed={!selected} onclick={() => selectChart()}>
          General coastline
        </button>
        {#if selected?.description}<small>{selected.description}</small>{/if}
      </div>
    {/if}
  </div>
  {#if error}<p class="map-error" role="alert">{error}</p>{/if}
  <button
    class="center"
    onclick={recenter}
    disabled={!fresh}
    aria-label="Center on vessel"
  >
    <Crosshair size={20} />
  </button>
</section>
