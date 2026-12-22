import type { Map } from 'maplibre-gl';
import type { Field, Grid, Layer } from './weather';
import { sampleVector, screenVector } from './weather-vector';
import type { Point } from './traffic';

export function drawWeatherFlow(
  map: Map,
  field: Field | boolean,
  layer: Layer,
  grid: Grid,
  isLand?: (position: Point) => boolean,
) {
  // Keep the boolean wind/current API for standalone map renderers.
  const current = field === true || field === 'current';
  const sea = field === 'wave' || field === 'swell';
  const canvas = document.createElement('canvas');
  canvas.className = sea ? `${field}-flow` : current ? 'current-flow' : 'wind-flow';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  const context = canvas.getContext('2d');
  if (!context || !grid.north) return;
  const ctx = context;
  map.getCanvas().after(canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0,
    height = 0,
    frame = 0,
    previous = 0;
  // One origin per tile avoids clusters obscuring chart symbols.
  let columns = 1,
    rows = 1;
  function seed(index: number, initial = false) {
    return {
      x: (((index % columns) + Math.random()) * width) / columns,
      y: ((Math.floor(index / columns) + Math.random()) * height) / rows,
      age: initial ? Math.random() * 1.4 : 0,
      life: (initial ? 0 : 1) + Math.random() * 1.9,
    };
  }
  let particles: ReturnType<typeof seed>[] = [];
  function resize() {
    const rect = map.getCanvas().getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Scale particle count sublinearly with the area. Dense coverage on
    // short charts should not triple the work on a tall phone.
    const area = width * height;
    const budget = Math.min(3000, (current ? 1150 : 720) * Math.sqrt(area / 108000));
    const spacing = Math.max(current ? 9 : 12, Math.sqrt(area / budget));
    columns = Math.max(1, Math.floor(width / spacing));
    rows = Math.max(1, Math.floor(height / spacing));
    particles = Array.from({ length: columns * rows }, (_, i) => seed(i, true));
  }
  // Unproject once per camera change. A masked sample stays masked even when
  // the neighbouring screen samples carry an otherwise valid flow.
  const step = 9;
  const vector = { x: 0, y: 0 };
  let stride = 0, vx = new Float32Array(0), vy = new Float32Array(0);
  let project: ReturnType<typeof screenVector> | undefined;
  function projectFlow() {
    if (!project) return false;
    stride = Math.ceil(width / step) + 1;
    const count = stride * (Math.ceil(height / step) + 1);
    if (vx.length !== count) {
      vx = new Float32Array(count);
      vy = new Float32Array(count);
    }
    vx.fill(NaN);
    vy.fill(NaN);
    let covered = false;
    for (let i = 0; i < count; i++) {
      if (!project((i % stride) * step, Math.floor(i / stride) * step, vector, i, grid)) continue;
      vx[i] = vector.x;
      vy[i] = vector.y;
      covered = true;
    }
    return covered;
  }
  function sample(x: number, y: number) {
    return x >= 0 && y >= 0 && x < width && y < height &&
      sampleVector(vx, vy, stride, x / step, y / step, vector);
  }
  function clear() {
    ctx.clearRect(0, 0, width, height);
  }
  function stroke(path: Path2D, width: number, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }
  // Ease down the number of visible streaks on slow devices. Keep evenly
  // distributed seeds alive so a change in frame rate never resets the field.
  let cadence = 16, density = 1;
  function draw(time: number) {
    frame = requestAnimationFrame(draw);
    const dt = Math.max(0, Math.min((time - previous) / 1000, 0.05));
    previous = time;
    cadence += (dt * 1000 - cadence) * .08;
    if (cadence > 30) density = Math.max(.48, density - dt * .38);
    else if (cadence < 21) density = Math.min(1, density + dt * .15);
    clear();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const tails = new Path2D(), bodies = new Path2D(), heads = new Path2D();
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles[i] = seed(i);
        continue;
      }
      const visibility = Math.min(1, (density - (i * .61803398875 % 1)) * 12 + 1);
      if (visibility <= 0 || !sample(p.x, p.y)) continue;
      const speed = Math.sqrt(vector.x * vector.x + vector.y * vector.y);
      // Seas: constant visual cue, never a speed inferred from height,
      // period or the magnitude of blended unit directions.
      const rate = sea ? 28 : current
        ? Math.min(74, 19 + speed * 20)
        : Math.min(105, 12 + speed * 2.4);
      p.age += dt;
      p.x += vector.x * dt * rate / speed;
      p.y += vector.y * dt * rate / speed;
      // Recycle off-screen heads at the opposite edge. Only the new local
      // field is traced, never a segment joining the two edges.
      if (p.x < 0 || p.x >= width) p.x = (p.x + width) % width;
      if (p.y < 0 || p.y >= height) p.y = (p.y + height) % height;
      const length = Math.min(48, (current ? 1 : .78) * rate) * Math.min(visibility, p.age * 3, p.life * 3);
      if (length < 1 || !sample(p.x, p.y)) continue;

      // Follow the field back from the bright head in short steps. A single
      // tangent would swivel the whole trail at turns and cut across land.
      let x = p.x, y = p.y;
      const tip = Math.min(3.5, length * 0.2);
      const middle = length * 0.55;
      let distance = 0;
      trace: for (let part = 0; part < 3; part++) {
        const path = part === 0 ? heads : part === 1 ? bodies : tails;
        const end = part === 0 ? tip : part === 1 ? middle : length;
        path.moveTo(x, y);
        while (distance < end) {
          const next = Math.min(end, distance + 7);
          const scale = (next - distance) / Math.sqrt(vector.x * vector.x + vector.y * vector.y);
          x -= vector.x * scale;
          y -= vector.y * scale;
          if (!sample(x, y)) break trace;
          path.lineTo(x, y);
          distance = next;
        }
      }
    }
    // Six strokes for the whole field. Thin, translucent tails build to a
    // sharply cased white head that reads over light charts and satellite.
    if (density > .75) stroke(tails, 1.4, 'rgba(3,24,39,.07)');
    stroke(bodies, 1.8, 'rgba(3,24,39,.18)');
    stroke(heads, 2.6, current ? 'rgba(3,24,39,.28)' : 'rgba(3,24,39,.58)');
    stroke(tails, 0.75, 'rgba(255,255,255,.28)');
    stroke(bodies, 1, 'rgba(255,255,255,.63)');
    stroke(heads, 1.35, '#fff');
  }
  function pause() {
    cancelAnimationFrame(frame);
    project = undefined;
    canvas.hidden = true;
    clear();
  }
  function updateMotion() {
    pause();
    if (reduced.matches || document.hidden || map.isMoving()) return;
    resize();
    if (!width || !height) return;
    project = screenVector(map, { layer, grid, isLand });
    refresh();
  }
  function refresh() {
    if (!project) return;
    if (!projectFlow()) {
      cancelAnimationFrame(frame);
      clear();
      canvas.hidden = true;
      return;
    }
    if (!canvas.hidden) return;
    canvas.hidden = false;
    previous = performance.now();
    frame = requestAnimationFrame(draw);
  }
  updateMotion();
  map.on('resize', updateMotion);
  map.on('movestart', pause);
  map.on('moveend', updateMotion);
  reduced.addEventListener('change', updateMotion);
  document.addEventListener('visibilitychange', updateMotion);
  function stop() {
    cancelAnimationFrame(frame);
    map.off('resize', updateMotion);
    map.off('movestart', pause);
    map.off('moveend', updateMotion);
    reduced.removeEventListener('change', updateMotion);
    document.removeEventListener('visibilitychange', updateMotion);
    canvas.remove();
  }
  return Object.assign(stop, {
    update(next: Grid) {
      if (next === grid) return;
      grid = next;
      refresh();
    },
  });
}