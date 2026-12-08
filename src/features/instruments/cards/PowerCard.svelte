<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmt } from '../../../lib/units/format';

  let { soc = null, solar = null, volts = null, amps = null }: {
    soc?: number | null; solar?: number | null; volts?: number | null; amps?: number | null;
  } = $props();

  const pct = $derived(soc === null ? 0 : Math.max(0, Math.min(100, soc)));
</script>

<RailCard label="Power" value={soc === null ? '—' : fmt(soc, 0)} unit="%" sub="battery">
  <div class="h-1.5 w-full overflow-hidden rounded-full bg-rule">
    <div class="h-full rounded-full bg-accent transition-[width]" style="width:{pct}%"></div>
  </div>
  <div class="flex justify-between font-mono text-[11px] tabular-nums text-ink-dim">
    <span>{solar === null ? '—' : fmt(solar, 0)} W solar</span>
    <span>{volts === null ? '—' : fmt(volts, 1)} V</span>
    <span>{amps === null ? '—' : fmt(amps, 1)} A</span>
  </div>
</RailCard>
