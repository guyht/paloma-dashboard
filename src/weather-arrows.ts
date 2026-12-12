import type { Map } from 'maplibre-gl';
import { cellAt, type Grid, type Overlay } from './weather';

// Open-Meteo gives the origin of a wave train. Keep scalar heights intact
// and build a separate unit vector pointing in the direction of travel.
export function waveVectors(height: Grid, direction?: Grid): Grid | undefined {
  if (!direction || direction.values.length !== height.values.length) return;
  const angles = direction.values.map((degrees, i) =>
    degrees != null && Number.isFinite(degrees) && (height.values[i] ?? 0) > 0
      ? (degrees * Math.PI) / 180
      : null,
  );
  if (angles.every((a) => a == null)) return;
  return {
    values: angles.map((a) => (a == null ? null : -Math.sin(a))),
    north: angles.map((a) => (a == null ? null : -Math.cos(a))),
  };
}

// Sample the field in screen space. A close zoom must not magnify a single arrow.
export function drawWeatherArrows(
  map: Map,
  { layer, grid, isLand }: NonNullable<Overlay['vectors']>,
) {
  const canvas = document.createElement('canvas');
  canvas.className = 'weather-arrows';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  const context = canvas.getContext('2d');
  if (!context) return;
  const ctx = context;
  map.getCanvas().after(canvas);
  function paint() {
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.scale(ratio, ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const arrows = new Path2D();
    const bearing = (map.getBearing() * Math.PI) / 180;
    const space = w < 550 ? 80 : 108;
    for (let x = space / 2; x < w; x += space)
      for (let y = space / 2; y < h; y += space) {
        const p = map.unproject([x, y]).wrap().toArray();
        const i = cellAt(layer, p);
        if (i === null || isLand?.(p)) continue;
        const east = grid.values[i],
          north = grid.north?.[i];
        if (east == null || north == null || Math.hypot(east, north) < 0.01)
          continue;
        const angle = Math.atan2(-north, east) - bearing;
        const dx = Math.cos(angle),
          dy = Math.sin(angle);
        arrows.moveTo(x - 10 * dx, y - 10 * dy);
        arrows.lineTo(x + 10 * dx, y + 10 * dy);
        arrows.moveTo(x + 4 * dx - 4 * dy, y + 4 * dy + 4 * dx);
        arrows.lineTo(x + 10 * dx, y + 10 * dy);
        arrows.lineTo(x + 4 * dx + 4 * dy, y + 4 * dy - 4 * dx);
      }
    ctx.lineWidth = 4.4;
    ctx.strokeStyle = 'rgba(3,24,39,.86)';
    ctx.stroke(arrows);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke(arrows);
    canvas.hidden = false;
  }
  const hide = () => {
    canvas.hidden = true;
  };
  map.on('movestart', hide);
  map.on('moveend', paint);
  if (!map.isMoving()) paint();
  return () => {
    map.off('movestart', hide);
    map.off('moveend', paint);
    canvas.remove();
  };
}
