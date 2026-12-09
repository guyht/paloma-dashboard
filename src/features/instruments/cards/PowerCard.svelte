<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmt } from '../../../lib/units/format';

  let { soc = null, solar = null, volts = null, amps = null, ahTonight = null }: {
    soc?: number | null; solar?: number | null; volts?: number | null; amps?: number | null; ahTonight?: number | null;
  } = $props();

  /* Signal K publishes state of charge as a ratio (0..1), not a percentage;
     showing it raw put '1 %' on a full battery. */
  const pct = $derived(soc === null ? 0 : Math.max(0, Math.min(100, soc <= 1 ? soc * 100 : soc)));
</script>

<RailCard label="Power" value={soc === null ? '—' : fmt(soc <= 1 ? soc * 100 : soc, 0)} unit="%" sub="battery">
  <div class="h-1.5 w-full overflow-hidden rounded-full bg-rule">
    <div class="h-full rounded-full bg-accent transition-[width]" style="width:{pct}%"></div>
  </div>
  <div class="flex justify-between font-mono text-[11px] tabular-nums text-ink-dim">
    <span>{solar === null ? '—' : fmt(solar, 0)} W solar</span>
    <span>{volts === null ? '—' : fmt(volts, 1)} V</span>
    <span>{amps === null ? '—' : fmt(amps, 1)} A</span>
  </div>
  {#if ahTonight !== null}
    <div class="font-mono text-[11px] tabular-nums text-ink-dim">{fmt(ahTonight, 0)} Ah tonight</div>
  {/if}
</RailCard>
