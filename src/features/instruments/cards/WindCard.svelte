<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import Spark from '../Spark.svelte';
  import { bearing, fmt } from '../../../lib/units/format';
  import { speedValue, speedUnit } from '../../../lib/units/units.svelte';

  let {
    speed = null,
    angle = null,
    gust = null,
    apparent = null,
    apparentAngle = null,
    history = []
  }: {
    speed?: number | null; angle?: number | null; gust?: number | null;
    apparent?: number | null; apparentAngle?: number | null; history?: (number | null)[];
  } = $props();

  const show = (v: number | null) => (speedValue(v) === null ? '—' : fmt(speedValue(v), 1));
</script>

<RailCard
  label="True wind"
  value={speedValue(speed) === null ? '—' : speedValue(speed)!.toFixed(1)}
  unit={speedUnit()}
  sub={bearing(angle)}
>
  <div class="flex justify-between font-mono text-[11px] tabular-nums text-ink-dim">
    <span>gust {show(gust)}</span>
    <span>app {show(apparent)} · {bearing(apparentAngle)}</span>
  </div>
  <Spark values={history} height={16} />
</RailCard>
