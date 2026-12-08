<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import Spark from '../Spark.svelte';
  import { fmtKn, bearing } from '../../../lib/units/format';

  let { speed = null, angle = null, history = [] }: {
    speed?: number | null; angle?: number | null; history?: (number | null)[];
  } = $props();
</script>

<RailCard label="True wind" value={fmtKn(speed)} unit="kn" sub={bearing(angle)}>
  <Spark values={history} height={16} />
</RailCard>
