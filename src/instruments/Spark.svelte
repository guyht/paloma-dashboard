<script lang="ts">
  // A 24 h sparkline for the instrument rail: one hairline, no in-chart text.
  //
  // The chart it replaces scaled its axis labels with the SVG, so they rendered
  // at about 5 px at the helm. Nothing is drawn as text here; the window and the
  // peak are stated in rail role type above the line by the card instead.
  //
  // The plot is measured in real pixels (viewBox = the rendered box) rather than
  // scaled from a fixed viewBox, so a taller card gets a taller line instead of
  // a stretched stroke, and `height` is the minimum band the line gets.
  let { values, height = 34, caption = '', peak = null }: {
    values: (number | null)[]; height?: number; caption?: string; peak?: number | null;
  } = $props();

  let clientWidth = $state(0);
  let clientHeight = $state(0);
  let width = $derived(clientWidth > 0 ? Math.max(60, Math.round(clientWidth)) : 240);
  let box = $derived(clientHeight > 0 ? Math.max(height, Math.round(clientHeight)) : height);

  let shape = $derived.by(() => {
    const nums = values.filter((v): v is number => v !== null && Number.isFinite(v));
    if (nums.length < 2) return null;
    let lo = Math.min(...nums), hi = Math.max(...nums);
    if (hi - lo < 0.5) { const mid = (lo + hi) / 2; lo = mid - 0.5; hi = mid + 0.5; }
    const pad = 3, usable = Math.max(1, box - pad * 2);
    const step = values.length > 1 ? (width - 2) / (values.length - 1) : 0;
    const px = (i: number) => 1 + i * step;
    const py = (v: number) => box - pad - ((v - lo) / (hi - lo)) * usable;
    const base = box - 1;
    const lines: string[] = [], areas: string[] = [];
    let line = '', run: { x: number; y: number }[] = [];
    const flush = () => {
      if (line) lines.push(line);
      // An area only under a run with width; a single point has no body.
      if (run.length > 1) {
        areas.push('M' + run.map(p => p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join('L') +
          'L' + run[run.length - 1].x.toFixed(1) + ' ' + base.toFixed(1) +
          'L' + run[0].x.toFixed(1) + ' ' + base.toFixed(1) + 'Z');
      }
      line = ''; run = [];
    };
    values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) { flush(); return; }
      const x = px(i), y = py(v);
      line += (line ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      run.push({ x, y });
    });
    flush();
    return { lines, areas };
  });
</script>

{#if caption || peak !== null}
  <div class="rail-spark-head">
    <span class="rail-word">{caption}</span>
    {#if peak !== null}<span class="rail-word">max {peak}</span>{/if}
  </div>
{/if}
<div class="rail-spark-box" style="height:{height}px">
  <svg class="rail-spark" bind:clientWidth bind:clientHeight viewBox="0 0 {width} {box}"
    preserveAspectRatio="none" role="presentation" aria-hidden="true">
    {#if shape}
      {#each shape.areas as d}<path {d} fill="currentColor" opacity="0.12"></path>{/each}
      {#each shape.lines as d}<path {d} fill="none" stroke="currentColor" stroke-width="1.6"
        stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></path>{/each}
    {/if}
  </svg>
</div>
