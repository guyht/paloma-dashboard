<script lang="ts">
  // A small, axis-free sparkline for the instrument rail. The rail mockup has
  // no numbers on its sparklines — the axis text that used to live here is what
  // rendered at 5 px and spilled off the card. Callers state the window and the
  // maximum in 10 px labels beside it instead.
  let { values, height = 44, tone = 'var(--cy)' }: {
    values: (number | null)[]; height?: number; tone?: string;
  } = $props();

  let clientWidth = $state(0);
  let width = $derived(clientWidth > 0 ? Math.max(60, Math.round(clientWidth)) : 240);

  let shape = $derived.by(() => {
    const nums = values.filter((v): v is number => v !== null && Number.isFinite(v));
    if (nums.length < 2) return null;
    let lo = Math.min(...nums), hi = Math.max(...nums);
    const span = hi - lo;
    if (span < 0.5) { const mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
    const pad = 3, usable = Math.max(1, height - pad * 2);
    const step = values.length > 1 ? (width - 2) / (values.length - 1) : 0;
    const px = (i: number) => 1 + i * step;
    const py = (v: number) => height - pad - ((v - lo) / (hi - lo)) * usable;
    const segments: string[] = [];
    let current = '';
    values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) { if (current) { segments.push(current); current = ''; } return; }
      current += (current ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(v).toFixed(1);
    });
    if (current) segments.push(current);
    let area = '';
    if (segments.length === 1) {
      const first = values.findIndex(v => v !== null && Number.isFinite(v));
      const last = values.length - 1 - [...values].reverse().findIndex(v => v !== null && Number.isFinite(v));
      area = segments[0] + 'L' + px(last).toFixed(1) + ' ' + height + 'L' + px(first).toFixed(1) + ' ' + height + 'Z';
    }
    return { segments, area };
  });
</script>

<svg class="r-spark" bind:clientWidth viewBox="0 0 {width} {height}" style="height:{height}px"
  role="presentation" aria-hidden="true">
  {#if shape}
    {#if shape.area}<path d={shape.area} fill={tone} opacity=".10"></path>{/if}
    {#each shape.segments as d}<path {d} fill="none" stroke={tone} stroke-width="1.6"
      stroke-linejoin="round" stroke-linecap="round"></path>{/each}
  {/if}
</svg>
