<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import Spark from '../Spark.svelte';
  import { bearing } from '../../../lib/units/format';
  import { speedValue, speedUnit } from '../../../lib/units/units.svelte';

  let { speed = null, angle = null, history = [] }: {
    speed?: number | null; angle?: number | null; history?: (number | null)[];
  } = $props();
</script>

<RailCard
  label="True wind"
  value={speedValue(speed) === null ? '—' : speedValue(speed)!.toFixed(1)}
  unit={speedUnit()}
  sub={bearing(angle)}
>
  <Spark values={history} height={16} />
</RailCard>
