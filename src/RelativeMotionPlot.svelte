<script lang="ts">
  import type { RelativeTrack } from './traffic';
  let { track }: { track: RelativeTrack } = $props();
  let canvas = $state<HTMLCanvasElement>();
  let width = $state(0);
  let height = $state(0);

  $effect(() => {
    if (!canvas || !width || !height) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.scale(ratio, ratio);

    const centerX = width / 2;
    const centerY = height / 2;
    const points = [track.contact, track.closest, track.sixMinutes];
    const scaleEast =
      (centerX - 12) /
      Math.max(1, ...points.map((point) => Math.abs(point.east)));
    const scaleNorth =
      (centerY - 12) /
      Math.max(1, ...points.map((point) => Math.abs(point.north)));
    const scale = Math.min(scaleEast, scaleNorth);
    const plot = ({
      east,
      north,
    }: RelativeTrack['contact']): [number, number] => [
      centerX + east * scale,
      centerY - north * scale,
    ];
    const contact = plot(track.contact);
    const closest = plot(track.closest);
    const sixMinutes = plot(track.sixMinutes);
    const length = (point: [number, number]) =>
      Math.hypot(point[0] - contact[0], point[1] - contact[1]);
    const pathEnd = length(closest) > length(sixMinutes) ? closest : sixMinutes;

    context.strokeStyle = '#9ab2b7';
    context.beginPath();
    context.moveTo(centerX, 5);
    context.lineTo(centerX, height - 5);
    context.moveTo(5, centerY);
    context.lineTo(width - 5, centerY);
    context.stroke();

    context.strokeStyle = '#2f746d';
    context.lineWidth = 2;
    context.setLineDash([4, 3]);
    context.beginPath();
    context.moveTo(...contact);
    context.lineTo(...pathEnd);
    context.stroke();
    context.setLineDash([]);

    const point = (
      x: number,
      y: number,
      size: number,
      paint: string,
      fill: boolean,
    ) => {
      context.beginPath();
      context.arc(x, y, size, 0, Math.PI * 2);
      if (fill) {
        context.fillStyle = paint;
        context.fill();
      } else {
        context.strokeStyle = paint;
        context.stroke();
      }
    };
    point(centerX, centerY, 5, '#172d35', true);
    point(...contact, 4, '#2f746d', true);
    point(...sixMinutes, 4, '#2f746d', false);
    point(...closest, 5, '#a15a16', false);
  });
</script>

<figure>
  <figcaption>Relative motion · north up</figcaption>
  <div
    class="plot"
    bind:clientWidth={width}
    bind:clientHeight={height}
    role="img"
    aria-label="Relative motion of the contact from own vessel, with closest approach and six-minute forecast"
  >
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
  </div>
  <ul aria-label="Relative motion legend">
    <li class="own">Own vessel</li>
    <li class="contact">Contact</li>
    <li class="closest">Closest approach</li>
    <li class="forecast">+6 min</li>
  </ul>
</figure>

<style>
  figure {
    display: grid;
    gap: 6px;
    margin: 12px 0;
  }
  figcaption {
    font-size: 0.82rem;
    font-weight: 700;
  }
  .plot {
    height: 108px;
    overflow: hidden;
    border: 1px solid #9ab2b7;
    border-radius: 6px;
    background: #e6efef;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 9px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.75rem;
  }
  li {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  li::before {
    content: '';
    width: 7px;
    height: 7px;
    border: 1px solid var(--mark);
    border-radius: 50%;
  }
  .own {
    --mark: #233b43;
  }
  .contact,
  .forecast {
    --mark: #2f746d;
  }
  .closest {
    --mark: #a15a16;
  }
  :is(.own, .contact)::before {
    background: var(--mark);
  }
  :global(.night) .own {
    --mark: #b0c5cc;
  }
  :global(.night) :is(.contact, .forecast) {
    --mark: #79c9bd;
  }
  :global(.night) .closest {
    --mark: #ffcc8e;
  }
  :global(.night) .plot {
    filter: brightness(0.58);
  }
</style>
