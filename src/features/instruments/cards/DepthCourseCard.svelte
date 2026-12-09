<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmtDeg } from '../../../lib/units/format';
  import { depthValue, depthUnit, speedValue, speedUnit } from '../../../lib/units/units.svelte';

  let { depth = null, course = null, sog = null }: {
    depth?: number | null; course?: number | null; sog?: number | null;
  } = $props();
</script>

<div class="grid grid-cols-2 gap-1">
  <RailCard label="Depth" value={depthValue(depth) === null ? '—' : depthValue(depth)!.toFixed(1)} unit={depthUnit()} />
  <RailCard label="Course" value={fmtDeg(course)} sub={`${speedValue(sog) === null ? '—' : speedValue(sog)!.toFixed(1)} ${speedUnit()}`} />
</div>
