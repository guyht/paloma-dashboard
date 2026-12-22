import type { Grid, Layer } from './weather';

// Local gradients in the tropics often sit entirely between 4 hPa contours.
export function drawIsobars(layer: Layer, grid: Grid) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.max(
    128,
    Math.min(1024, Math.round((1024 * layer.height) / layer.width)),
  );
  const ctx = canvas.getContext('2d')!;
  const dx = canvas.width / (layer.width - 1),
    dy = canvas.height / (layer.height - 1);
  const labels = new Map<number, [number, number]>();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#213643';
  ctx.beginPath();
  for (let y = 0; y < layer.height - 1; y++) {
    for (let x = 0; x < layer.width - 1; x++) {
      const i = y * layer.width + x;
      const values = [
        grid.values[i],
        grid.values[i + 1],
        grid.values[i + layer.width + 1],
        grid.values[i + layer.width],
      ];
      if (
        !values.every((v): v is number => v !== null && v >= 800 && v <= 1100)
      )
        continue;
      const corners = [
        [x, y],
        [x + 1, y],
        [x + 1, y + 1],
        [x, y + 1],
      ];
      for (
        let level = Math.ceil(Math.min(...values));
        level <= Math.max(...values);
        level++
      ) {
        const cuts: [number, number][] = [];
        for (let a = 0; a < 4; a++) {
          const b = (a + 1) % 4;
          if (values[a] < level === values[b] < level) continue;
          const f = (level - values[a]) / (values[b] - values[a]);
          cuts.push([
            (corners[a][0] + f * (corners[b][0] - corners[a][0])) * dx,
            (corners[a][1] + f * (corners[b][1] - corners[a][1])) * dy,
          ]);
        }
        if (
          cuts.length === 4 &&
          (values[0] - level) * (values[2] - level) <
            (values[1] - level) * (values[3] - level)
        )
          cuts.push(cuts.shift()!);
        for (let n = 0; n + 1 < cuts.length; n += 2) {
          ctx.moveTo(...cuts[n]);
          ctx.lineTo(...cuts[n + 1]);
          const [cx, cy] = cuts[n];
          if (
            cx > 40 &&
            cx < canvas.width - 40 &&
            cy > 24 &&
            cy < canvas.height - 24 &&
            !labels.has(level) && ![...labels.values()].some(([x,y])=>Math.abs(cx-x)<63 && Math.abs(cy-y)<28)
          )
            labels.set(level, cuts[n]);
        }
      }
    }
  }
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.84)'; ctx.stroke();
  ctx.lineWidth = 1.8; ctx.strokeStyle = '#102c40'; ctx.stroke();
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  for (const [level, [x, y]] of labels) {
    ctx.fillStyle = '#f3f7f6';
    ctx.fillRect(x - 23, y - 14, 46, 17);
    ctx.fillStyle = '#213643';
    ctx.fillText(String(level), x, y);
  }
  return canvas.toDataURL();
}
