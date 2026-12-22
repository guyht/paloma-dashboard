import type { Map as Chart, CameraOptions } from 'maplibre-gl';
import {
  listResources,
  routeCoordinates,
  type Resource,
} from './routes.svelte';
import type { Point } from './traffic';

export type RouteChoice = { id: string; name: string; points: Point[] };
export type RouteProbe = {
  point: Point;
  place: string;
  eta: number;
  reading: string;
  accent: string;
};

// Camera and tools belong to the workspace, including the chart behind Boat.
export class ChartSession {
  catalogue = $state.raw<Record<string, Resource>>({});
  savedRoutes = $derived<RouteChoice[]>(
    Object.entries(this.catalogue).flatMap(([id, route]) => {
      const points = routeCoordinates(route);
      return points?.length ? [{ id, name: route.name || id, points }] : [];
    }),
  );
  routeSearch = $state.raw<RouteChoice[]>([]);
  viewport = $state.raw<import('./weather').Layer['bounds']>();
  localWeatherSource = $state('');
  publicWeather = $state(false);
  weatherFallback = $state(false);
  scans = $state.raw<ReturnType<typeof import('./marine-reports').radarScans>>([]);
  radarPending = $state(false);
  weatherSamples = $state.raw<Point[]>();
  routeProbe = $state.raw<RouteProbe>();
  lightningScans = $state.raw<number[]>([]);
  lightningCursor = $state<number>();
  lightningScan = $derived(this.lightningCursor===undefined ? this.lightningScans.at(-1) :
    this.lightningScans.find(t=>t===this.lightningCursor));
  densityTime = $state<number>();
  scanIndex = $state(0);
  radar = $derived(this.scans[this.scanIndex]);
  showSaved = $state(true);
  private revision = 0;
  async refreshRoutes() {
    const request = ++this.revision;
    const routes = await listResources('routes');
    if (request === this.revision) this.catalogue = routes;
  }
  rememberRoute(id: string, route: Resource) {
    this.revision++;
    this.catalogue = { ...this.catalogue, [id]: route };
  }
  routePreview = $state.raw<Point[]>();
  split = $state(false);
  inspection = $state<{ id: string; secondary: boolean }>();
  following = true;
  measuring = $state(false);
  measurement = $state<Point[]>([]);
  movingEndpoint = $state<'start' | 'end'>();
  preview = $state.raw<Point[]>();
  fromBoat = $state(false);
  resetMeasure(active = false) {
    this.measuring = active;
    this.fromBoat = false;
    this.measurement = [];
    this.preview = this.movingEndpoint = undefined;
  }

  placeEndpoint(point: Point) {
    if (this.movingEndpoint === 'start') {
      this.fromBoat = false;
      this.measurement = [point, this.measurement[1]];
    } else {
      // Compare successive destinations from the same origin until Reset.
      this.measurement = this.measurement.length ? [this.measurement[0], point] : [point];
    }
    this.movingEndpoint = undefined;
  }

  cursor = $state.raw<Point>();
  private camera?: CameraOptions;
  private syncing = false;
  private charts = new Set<Chart>();

  attach(chart: Chart) {
    if (this.camera) chart.jumpTo(this.camera);
    this.charts.add(chart);
    const sync = () => {
      if (this.syncing) return;
      this.syncing = true;
      try {
        this.camera = {
          center: chart.getCenter(),
          zoom: chart.getZoom(),
          bearing: chart.getBearing(),
          pitch: chart.getPitch(),
        };
        for (const other of this.charts)
          if (other !== chart) other.jumpTo(this.camera);
      } finally {
        this.syncing = false;
      }
    };
    chart.on('move', sync);
    // Keep the coordinate origin shared by MapLibre and HTML annotations.
    // Only the raster / field extends under the floating panels. MapLibre's
    // camera padding keeps the target in the unobstructed part of the chart.
    const host = chart.getContainer();
    const area = host.parentElement!;
    const frame = area.closest('main')!;
    const resize = new ResizeObserver(() => {
      const rect = area.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const split = !!area.closest('.map-deck.comparison');
      const bounds = frame.getBoundingClientRect();
      const right = split ? 0 : Math.max(0, Math.round(bounds.right - rect.right));
      const bottom = split ? 0 : Math.max(0, Math.round(bounds.bottom - rect.bottom));
      host.style.right = `-${right}px`;
      host.style.bottom = `-${bottom}px`;
      host.style.setProperty('--rail-space', `${right}px`);
      host.style.setProperty('--dock-space', `${bottom}px`);
      chart.resize();
      const previous = chart.getPadding();
      if (previous.right !== right || previous.bottom !== bottom) chart.setPadding({right, bottom});
    });
    resize.observe(area);
    resize.observe(frame);
    resize.observe(frame.firstElementChild!);
    return () => {
      resize.disconnect();
      chart.off('move', sync);
      this.charts.delete(chart);
    };
  }
}