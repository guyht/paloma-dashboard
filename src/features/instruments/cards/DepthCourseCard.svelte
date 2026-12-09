<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmtDeg } from '../../../lib/units/format';
  import { depthValue, depthUnit, speedValue, speedUnit } from '../../../lib/units/units.svelte';

  import { fmt } from '../../../lib/units/format';
  import Spark from '../Spark.svelte';

  let { depth = null, course = null, sog = null, bearingToWaypoint = null, history = [], minDepth = null, coverage = 0 }: {
    depth?: number | null; course?: number | null; sog?: number | null; bearingToWaypoint?: number | null;
    history?: number[]; minDepth?: number | null; coverage?: number;
  } = $props();

  /* Velocity made good towards the next waypoint: speed over ground projected
     onto the bearing to it. Null when there is no route, rather than zero -
     stopped and no waypoint are different things. */
  const vmg = $derived(
    sog === null || course === null || bearingToWaypoint === null
      ? null
      : speedValue(sog) === null
        ? null
        : speedValue(sog)! * Math.cos(course - bearingToWaypoint)
  );
</script>

<div class="grid grid-cols-2 gap-1">
  <RailCard
    label="Depth"
    value={depthValue(depth) === null ? '—' : depthValue(depth)!.toFixed(1)}
    unit={depthUnit()}
    sub={minDepth === null ? undefined : `${coverage >= 0.9 ? 'min 1 h' : 'min'} ${fmt(depthValue(minDepth), 1)}`}
  >
    {#if history.length > 1}<Spark values={history} height={14} />{/if}
  </RailCard>
  <RailCard
    label="Course"
    value={fmtDeg(course)}
    sub={`${speedValue(sog) === null ? '—' : speedValue(sog)!.toFixed(1)} ${speedUnit()}`}
  >
    <div class="font-mono text-[11px] tabular-nums text-ink-dim">
      vmg {vmg === null ? '—' : fmt(vmg, 1)}
    </div>
  </RailCard>
</div>
