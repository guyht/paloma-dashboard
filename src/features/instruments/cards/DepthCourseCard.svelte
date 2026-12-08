<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmtMetres, fmtDeg, fmtKn } from '../../../lib/units/format';

  let { depth = null, course = null, sog = null }: {
    depth?: number | null; course?: number | null; sog?: number | null;
  } = $props();
</script>

<div class="grid grid-cols-2 gap-1">
  <RailCard label="Depth" value={fmtMetres(depth)} unit="m" />
  <RailCard label="Course" value={fmtDeg(course)} sub={`${fmtKn(sog)} kn`} />
</div>
