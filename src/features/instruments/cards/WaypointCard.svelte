<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmt, fmtDeg } from '../../../lib/units/format';

  let { name = null, distance = null, bearingTrue = null }: {
    name?: string | null; distance?: number | null; bearingTrue?: number | null;
  } = $props();

  const nm = $derived(distance === null ? '—' : fmt(distance / 1852, 1));
  const brg = $derived(bearingTrue === null ? '—' : fmtDeg(bearingTrue));
</script>

<RailCard label="Next waypoint" value={nm} unit="nm" sub={brg}>
  <div class="truncate text-[11px] text-ink-dim">{name ?? 'no active route'}</div>
</RailCard>
