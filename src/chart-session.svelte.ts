import type { Map as Chart, CameraOptions } from 'maplibre-gl';
import type { Point } from './traffic';

export type RouteChoice = { id: string; name: string; points: Point[] };

// Camera and tools belong to the workspace, even when Boat unmounts the maps.
export class ChartSession {
  routes = $state.raw<RouteChoice[]>([]);
  routePreview = $state.raw<Point[]>();
  split = $state(false);
  following = true;
  measuring = $state(false);
  measurement = $state<Point[]>([]);
  movingEndpoint = $state<'start' | 'end'>();
  preview = $state.raw<Point[]>();
  fromBoat = $state(false);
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
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(chart.getContainer());
    return () => {
      resize.disconnect();
      chart.off('move', sync);
      this.charts.delete(chart);
    };
  }
}
