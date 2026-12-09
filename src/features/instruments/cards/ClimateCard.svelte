<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmtCelsius, fmt } from '../../../lib/units/format';

  let { air = null, water = null, humidity = null }: {
    air?: number | null; water?: number | null; humidity?: number | null;
  } = $props();
</script>

<RailCard label="Climate" sub="air · water · hum">
  <div class="grid grid-cols-3 gap-2 font-mono tabular-nums">
    <div><div class="text-[22px] leading-none text-ink">{fmtCelsius(air)}</div><div class="text-[10px] uppercase text-ink-dim">air °c</div></div>
    <div><div class="text-[22px] leading-none text-ink">{fmtCelsius(water)}</div><div class="text-[10px] uppercase text-ink-dim">sea °c</div></div>
    <div><div class="text-[22px] leading-none text-ink">{humidity === null ? '—' : fmt(humidity <= 1 ? humidity * 100 : humidity, 0)}</div><div class="text-[10px] uppercase text-ink-dim">hum %</div></div>
  </div>
</RailCard>
