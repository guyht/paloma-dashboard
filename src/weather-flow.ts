import type { Map } from 'maplibre-gl';
import { cellAt, type Grid, type Layer } from './weather';
import type { Point } from './traffic';

export function drawWeatherFlow(
  map: Map,
  current: boolean,
  layer: Layer,
  grid: Grid,
  isLand?: (position: Point) => boolean,
) {
  const canvas = document.createElement('canvas');
  canvas.className = current ? 'current-flow' : 'wind-flow';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  const context = canvas.getContext('2d');
  if (!context || !grid.north) return;
  const ctx = context;
  const north = grid.north;
  map.getCanvas().after(canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0,
    height = 0,
    frame = 0,
    previous = 0;
  // One origin per tile avoids clusters obscuring chart symbols.
  let columns = 1,
    rows = 1;
  function seed(index: number) {
    return {
      x: (((index % columns) + Math.random()) * width) / columns,
      y: ((Math.floor(index / columns) + Math.random()) * height) / rows,
      age: 0,
      life: 0.4 + Math.random() * 1.8,
    };
  }
  let particles: ReturnType<typeof seed>[] = [];
  function resize() {
    const rect = map.getCanvas().getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const spacing = Math.max(80, Math.sqrt((width * height) / 260));
    columns = Math.ceil(width / spacing);
    rows = Math.ceil(height / spacing);
    particles = Array.from({ length: columns * rows }, (_, i) => seed(i));
  }
  function clear() {
    ctx.clearRect(0, 0, width, height);
  }
  function draw(time: number) {
    frame = requestAnimationFrame(draw);
    const dt = Math.min((time - previous) / 1000, 0.08);
    previous = time;
    clear();
    ctx.lineCap = 'round';
    const paths = new Path2D();
    const tips = new Path2D();
    const angle = (map.getBearing() * Math.PI) / 180;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.life <= 0) {
        particles[i] = seed(i);
        continue;
      }
      const location = map.unproject([p.x, p.y]).wrap();
      const point: Point = [location.lng, location.lat];
      const cell = isLand?.(point) ? null : cellAt(layer, point);
      const east = cell === null ? null : grid.values[cell];
      const v = cell === null ? null : north[cell];
      p.life -= dt;
      if (
        p.x < 0 ||
        p.y < 0 ||
        p.x >= width ||
        p.y >= height ||
        east === null ||
        v === null
      ) {
        continue;
      }
      if (p.life <= 0) continue;
      const speed = Math.hypot(east, v);
      if (speed < 0.01) continue;
      // Exaggerate currents separately so a knot of set is still legible.
      // Screen speed conveys relative strength within one field only.
      const rate = current
        ? Math.min(68, 10 + speed * 16)
        : Math.min(105, 12 + speed * 2.1);
      const dx = (east * cos - v * sin) / speed;
      const dy = -(east * sin + v * cos) / speed;
      p.age += dt;
      p.x += dx * dt * rate;
      p.y += dy * dt * rate;
      const length = Math.min(p.age, p.life, 0.32) * rate;
      paths.moveTo(p.x - dx * length, p.y - dy * length);
      paths.lineTo(p.x, p.y);
      tips.moveTo(p.x, p.y);
      tips.lineTo(p.x + dx, p.y + dy);
    }
    // Two passes keep the leading edge visible over satellite and pale charts.
    for (const outline of [true, false]) {
      ctx.strokeStyle = outline
        ? 'rgba(3,31,48,.78)'
        : current
          ? '#83ffec'
          : '#fff';
      ctx.lineWidth = outline ? 3.6 : 1.6;
      ctx.stroke(paths);
      ctx.lineWidth = outline ? 5 : 3;
      ctx.stroke(tips);
    }
  }
  function updateMotion() {
    cancelAnimationFrame(frame);
    clear();
    canvas.hidden = reduced.matches || document.hidden || map.isMoving();
    if (!canvas.hidden) {
      previous = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }
  resize();
  updateMotion();
  map.on('resize', resize);
  map.on('movestart', updateMotion);
  map.on('moveend', updateMotion);
  reduced.addEventListener('change', updateMotion);
  document.addEventListener('visibilitychange', updateMotion);
  return () => {
    cancelAnimationFrame(frame);
    map.off('resize', resize);
    map.off('movestart', updateMotion);
    map.off('moveend', updateMotion);
    reduced.removeEventListener('change', updateMotion);
    document.removeEventListener('visibilitychange', updateMotion);
    canvas.remove();
  };
}
