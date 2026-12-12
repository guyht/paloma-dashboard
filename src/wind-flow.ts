import type { Map } from 'maplibre-gl';
import { cellAt, fieldColor, limits, type Grid, type Layer } from './weather';
import type { Point } from './traffic';

const bands = 7;
const maximum = limits.wind[1];
const trails = Array.from({ length: bands }, (_, index) => ({
  color: fieldColor('wind', index * maximum / (bands - 1)),
  width: 1 + index * 2 / (bands - 1),
}));

export function drawWindFlow(map: Map, layer: Layer, grid: Grid, isLand?: (position: Point) => boolean) {
  const canvas = document.createElement('canvas');
  canvas.className = 'wind-flow';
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
  function seed() {
    return {
      x: Math.random() * width,
      y: Math.random() * height,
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
    particles = Array.from(
      { length: Math.min(320, Math.ceil((width * height) / 2500)) },
      seed,
    );
  }
  function clear() {
    ctx.clearRect(0, 0, width, height);
  }
  function draw(time: number) {
    frame = requestAnimationFrame(draw);
    if (map.isMoving() || time - previous < 40) return;
    const dt = Math.min((time - previous) / 1000, 0.1);
    previous = time;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,.13)';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    const paths = trails.map(() => new Path2D());
    const angle = (map.getBearing() * Math.PI) / 180;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const location = map.unproject([p.x, p.y]).wrap();
      const point: Point = [location.lng, location.lat];
      const cell = isLand?.(point) ? null : cellAt(layer, point);
      const east = cell === null ? null : grid.values[cell];
      const v = cell === null ? null : north[cell];
      p.life -= dt;
      if (
        p.life <= 0 ||
        p.x < 0 ||
        p.y < 0 ||
        p.x >= width ||
        p.y >= height ||
        east === null ||
        v === null
      ) {
        particles[i] = seed();
        continue;
      }
      const speed = Math.hypot(east, v);
      if (speed < 0.01) continue;
      const band = Math.min(bands - 1, Math.round(speed * (bands - 1) / maximum));
      const path = paths[band];
      // Screen motion illustrates relative wind speed; it is not a distance scale.
      path.moveTo(p.x, p.y);
      p.x += (east * cos - v * sin) * dt * 2;
      p.y -= (east * sin + v * cos) * dt * 2;
      path.lineTo(p.x, p.y);
    }
    paths.forEach((path, index) => {
      ctx.strokeStyle = trails[index].color;
      ctx.lineWidth = trails[index].width;
      ctx.stroke(path);
    });
  }
  function updateMotion() {
    cancelAnimationFrame(frame);
    clear();
    canvas.hidden = reduced.matches || document.hidden;
    if (!canvas.hidden) {
      previous = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }
  resize();
  updateMotion();
  map.on('resize', resize);
  map.on('move', clear);
  reduced.addEventListener('change', updateMotion);
  document.addEventListener('visibilitychange', updateMotion);
  return () => {
    cancelAnimationFrame(frame);
    map.off('resize', resize);
    map.off('move', clear);
    reduced.removeEventListener('change', updateMotion);
    document.removeEventListener('visibilitychange', updateMotion);
    canvas.remove();
  };
}
