import type { Map as MapLibreMap } from 'maplibre-gl';
import { advect, outside, spawn, windAt, type Bounds, type GridLike } from './particles';

/**
 * Animated wind streamlines over the chart.
 *
 * A 2D canvas rather than a WebGL layer: at 48 by 32 cells with a few hundred
 * particles the per-frame cost is a few hundred projections, and a plain canvas
 * cannot disagree with MapLibre about the projection the way a hand-written
 * WebGL program can.
 */

const PARTICLES = 420;
const TRAIL_ALPHA = 0.09;

interface Particle {
  lon: number;
  lat: number;
  age: number;
}

export class WindParticles {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private grid: GridLike | null = null;
  private bounds: Bounds | null = null;
  private raf = 0;
  private last = 0;
  private resize: () => void;

  /**
   * The canvas is owned by Svelte and passed in. Creating it here and appending
   * it to MapLibre's container looked right and produced no canvas at all once
   * the component re-rendered.
   */
  constructor(
    private readonly map: MapLibreMap,
    canvas: HTMLCanvasElement
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;

    this.resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || canvas.parentElement?.clientWidth || 1;
      const height = canvas.clientHeight || canvas.parentElement?.clientHeight || 1;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  setField(grid: GridLike, bounds: Bounds) {
    this.grid = grid;
    this.bounds = bounds;
    this.particles = Array.from({ length: PARTICLES }, () => {
      const [lon, lat] = spawn(bounds);
      return { lon, lat, age: Math.random() * 120 };
    });
  }

  start() {
    if (this.raf) return;
    // Size on the first frame: at construction the canvas has not been laid out
    // yet, so clientWidth is zero and it keeps its default 300 by 150.
    this.resize();
    this.last = performance.now();
    const frame = (now: number) => {
      this.step(now);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this.resize);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private step(now: number) {
    const w = window as unknown as { __windFrames?: number };
    w.__windFrames = (w.__windFrames ?? 0) + 1;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.grid || !this.bounds) return;

    const ctx = this.ctx;
    // Fade rather than clear: the fading tail is the whole point of a streamline.
    ctx.fillStyle = `rgba(255,255,255,${TRAIL_ALPHA})`;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    ctx.strokeStyle = 'rgba(10,90,150,0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();

    for (const particle of this.particles) {
      const vector = windAt(this.grid, this.bounds, particle.lon, particle.lat);
      if (!vector) {
        const [lon, lat] = spawn(this.bounds);
        particle.lon = lon;
        particle.lat = lat;
        continue;
      }

      // Slow the field down for the eye: a knot of wind crossing the screen in
      // real time would be a blur at basin scale.
      const [lon, lat] = advect(particle.lon, particle.lat, vector, dt * 900);
      const from = this.map.project([particle.lon, particle.lat]);
      const to = this.map.project([lon, lat]);

      particle.lon = lon;
      particle.lat = lat;
      particle.age += dt;

      if (particle.age > 140 || outside(this.bounds, lon, lat)) {
        const [sx, sy] = spawn(this.bounds);
        particle.lon = sx;
        particle.lat = sy;
        particle.age = 0;
        continue;
      }

      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
    }

    ctx.stroke();
  }
}
