<script lang="ts">
  import type { Map as Chart } from 'maplibre-gl';
  import type { FlashFeed } from './glm-feed.svelte';
  import { nearLongitude } from './navigation';
  import { interval } from './glm';

  let { map, feed, live }: { map: Chart; feed: FlashFeed; live: boolean } = $props();
  let canvas: HTMLCanvasElement;
  const bolt = new Path2D('M 1 -10 L -7 2 L -1 2 L -3 10 L 7 -3 L 1 -3 L 4 -10 Z');
  let lastEnd = 0,
    pulseStart = 0;

  $effect(() => {
    const points = feed.points,
      end = feed.end,
      current = live;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (lastEnd !== end && feed.latest === end) {
      pulseStart = current && !reduced ? performance.now() : 0;
      lastEnd = end;
    }

    let animation = 0;
    let marks: { x: number; y: number; age: number }[] = [];
    function project() {
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      const ratio = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      const center = map.getCenter().lng,
        bounds = map.getBounds();
      const occupied = new Set<number>();
      let count = 0;
      marks = [];
      // Keep the newest real flash at low zoom. Never relocate points to a centroid.
      for (const [lon, lat, t] of points) {
        const lng = nearLongitude(lon, center);
        if (
          lat < bounds.getSouth() ||
          lat > bounds.getNorth() ||
          lng < bounds.getWest() ||
          lng > bounds.getEast()
        )
          continue;
        const { x, y } = map.project([lng, lat]);
        if (x < 0 || y < 0 || x > width || y > height) continue;
        count++;
        const cell = Math.floor(x / 14) + Math.floor(y / 14) * 65536;
        if (occupied.has(cell)) continue;
        occupied.add(cell);
        marks.push({ x, y, age: end - t });
      }
      feed.visible = count;
      draw();
    }
    function draw() {
      cancelAnimationFrame(animation);
      const c = ctx!;
      c.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      const progress = pulseStart && current ? (performance.now() - pulseStart) / 1400 : 1;
      let animating = false;
      for (let i = marks.length - 1; i >= 0; i--) {
        const { x, y, age } = marks[i];
        c.save();
        c.translate(x, y);
        if (age < interval && progress < 1) {
          c.strokeStyle = 'rgba(255,246,150,' + (1 - progress) + ')';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(0, 0, 9 + progress * 24, 0, Math.PI * 2);
          c.stroke();
          animating = true;
        }
        const scale = age < 60000 ? 1 : age < 120000 ? 0.85 : 0.7;
        c.scale(scale, scale);
        c.lineJoin = 'round';
        c.lineWidth = 3;
        c.strokeStyle = '#241f36';
        c.stroke(bolt);
        c.fillStyle = age < 60000 ? '#fffbd5' : age < 120000 ? '#ffcf3f' : '#ff8942';
        c.fill(bolt);
        c.restore();
      }
      if (animating) animation = requestAnimationFrame(draw);
    }
    project();
    map.on('move', project);
    map.on('resize', project);
    return () => {
      cancelAnimationFrame(animation);
      map.off('move', project);
      map.off('resize', project);
    };
  });
</script>

<canvas
  bind:this={canvas}
  class="absolute inset-0 w-full h-full pointer-events-none"
  aria-label="Lightning flashes"
  data-state={feed.status}
  data-end={feed.end}
  data-visible-flashes={feed.visible}
></canvas>
