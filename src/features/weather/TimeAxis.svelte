<script lang="ts">
  /**
   * Scrub the baked weather window. Pure maths lives in timeaxis.ts; this is the
   * control and the label.
   */
  import { fractionFor, labelFor, snapToStep, timeFor, windowAt, NOW_FRACTION } from './timeaxis';

  let {
    now = Date.now(),
    onchange
  }: { now?: number; onchange?: (time: number) => void } = $props();

  const window = $derived(windowAt(now));
  let fraction = $state(NOW_FRACTION);
  let time = $derived(timeFor(fraction, window));

  function commit(next: number) {
    const snapped = snapToStep(timeFor(next, window), 3, window, now);
    fraction = fractionFor(snapped, window);
    onchange?.(snapped);
  }
</script>

<div class="pointer-events-auto flex items-center gap-3 rounded-xl border border-rule bg-panel/95 px-3 py-2 shadow-sm">
  <span class="w-14 shrink-0 font-mono text-[12px] font-medium tabular-nums">{labelFor(time, now)}</span>
  <div class="relative flex-1">
    <input
      type="range"
      min="0"
      max="1000"
      step="1"
      value={Math.round(fraction * 1000)}
      oninput={(e) => commit(Number((e.currentTarget as HTMLInputElement).value) / 1000)}
      class="h-9 w-full cursor-pointer accent-accent"
      aria-label="Weather time"
    />
    <!-- now marker: fixed at 33 %, because 24 of 72 hours are behind us -->
    <span
      class="pointer-events-none absolute top-0 h-9 w-px bg-ink/40"
      style="left:{NOW_FRACTION * 100}%"
      aria-hidden="true"></span>
  </div>
  <button
    type="button"
    class="h-9 shrink-0 rounded-lg border border-rule px-3 text-[12px] font-medium text-ink-dim hover:text-ink"
    onclick={() => commit(NOW_FRACTION)}>Now</button
  >
</div>
