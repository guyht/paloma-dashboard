<script lang="ts">
  import RailCard from '../RailCard.svelte';
  import { fmt, fmtDeg } from '../../../lib/units/format';

  let { name = null, distance = null, bearingTrue = null, sog = null, now = Date.now() }: {
    name?: string | null; distance?: number | null; bearingTrue?: number | null;
    sog?: number | null; now?: number;
  } = $props();

  /* ETA from distance and speed over ground. Null when stopped: an ETA that
     creeps to "never" is worse than none, and a boat doing 0.1 kn has no ETA
     worth quoting. */
  const eta = $derived.by(() => {
    if (distance === null || sog === null || sog < 0.26) return null; // < 0.5 kn
    const at = new Date(now + (distance / sog) * 1000);
    return at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  });

  const nm = $derived(distance === null ? '—' : fmt(distance / 1852, 1));
  const brg = $derived(bearingTrue === null ? '—' : fmtDeg(bearingTrue));
</script>

<RailCard label="Next waypoint" value={nm} unit="nm" sub={brg}>
  <div class="flex justify-between font-mono text-[11px] text-ink-dim">
    <span class="truncate">{name ?? 'no active route'}</span>
    {#if eta}<span class="shrink-0">eta {eta}</span>{/if}
  </div>
</RailCard>
