import type { Map } from 'maplibre-gl';
import type { Grid, Overlay } from './weather';
import { screenVector } from './weather-vector';

// Open-Meteo gives the origin of a wave train. Keep scalar heights intact
// and build a separate unit vector pointing in the direction of travel.
export function waveVectors(height: Grid, direction?: Grid): Grid | undefined {
  if (!direction || direction.values.length !== height.values.length) return;
  const angles = direction.values.map((degrees, i) =>
    typeof degrees === 'number' && degrees >= 0 && degrees <= 360 &&
    Number.isFinite(height.values[i]) && (height.values[i] ?? 0) > 0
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
  vectors: NonNullable<Overlay['vectors']>,
  streaming = false,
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
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  let sample: ReturnType<typeof screenVector> | undefined;
  let grid = vectors.grid;
  function paint() {
    canvas.hidden = map.isMoving();
    if (canvas.hidden) return;
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.scale(ratio, ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    sample = screenVector(map, vectors);
    redraw();
  }
  function redraw() {
    if (!sample || canvas.hidden) return;
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    ctx.clearRect(0, 0, w, h);
    const arrows = new Path2D();
    let index = 0;
    const v = { x: 0, y: 0 };
    // Stagger the rows so the cues don't read as model grid points. Give
    // static mode a closer spacing and slightly larger, still fine heads.
    const subtle = streaming && !preference.matches;
    const space = subtle ? 78 : 54;
    const size = subtle ? 0.78 : 1;
    for (let row = 0, y = space / 2; y < h; row++, y += space) {
      for (let x = space * (row % 2 ? 0.75 : 0.25); x < w; x += space) {
        if (!sample(x, y, v, index++, grid)) continue;
        const scale = size / Math.hypot(v.x, v.y);
        const dx = v.x * scale, dy = v.y * scale;
        arrows.moveTo(x - 7 * dx, y - 7 * dy);
        arrows.lineTo(x + 7 * dx, y + 7 * dy);
        arrows.moveTo(x + 2 * dx - 3 * dy, y + 2 * dy + 3 * dx);
        arrows.lineTo(x + 7 * dx, y + 7 * dy);
        arrows.lineTo(x + 2 * dx + 3 * dy, y + 2 * dy - 3 * dx);
      }
    }
    ctx.lineWidth = subtle ? 2.5 : 2.9;
    ctx.strokeStyle = 'rgba(3,24,39,.78)';
    ctx.stroke(arrows);
    ctx.lineWidth = subtle ? 1.1 : 1.35;
    ctx.strokeStyle = '#fff';
    ctx.stroke(arrows);
  }
  const hide = () => { canvas.hidden = true; };
  map.on('movestart', hide);
  map.on('moveend', paint);
  map.on('resize', paint);
  preference.addEventListener('change', paint);
  paint();
  function stop() {
    map.off('movestart', hide);
    map.off('moveend', paint);
    map.off('resize', paint);
    preference.removeEventListener('change', paint);
    canvas.remove();
  }
  return Object.assign(stop, {
    update(next: Grid) {
      if (grid === next) return;
      grid = next;
      redraw();
    },
  });
}
