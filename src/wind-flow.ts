import type { Map } from 'maplibre-gl';
import { cellAt, type Grid, type Layer } from './weather';

export function drawWindFlow(map: Map, layer: Layer, grid: Grid) {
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
    if (time - previous < 40) return;
    const dt = Math.min((time - previous) / 1000, 0.1);
    previous = time;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,.13)';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(255,255,255,.88)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const angle = (map.getBearing() * Math.PI) / 180;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const location = map.unproject([p.x, p.y]).wrap();
      const cell = cellAt(layer, [location.lng, location.lat]);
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
      if (Math.hypot(east, v) < 0.01) continue;
      // Screen motion illustrates relative wind speed; it is not a distance scale.
      ctx.moveTo(p.x, p.y);
      p.x += (east * cos - v * sin) * dt * 2;
      p.y -= (east * sin + v * cos) * dt * 2;
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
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
