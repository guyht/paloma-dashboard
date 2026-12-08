<script lang="ts">
  // COURSE — the card the rail was missing. Course over ground as the numeral,
  // then the speeds that qualify it: SOG and VMG toward the active target.
  // The sparkline is the last 24 hours of SOG, so the card shows whether the
  // boat is actually getting anywhere rather than what it is pointing at.
  import { age, ageText, decimal, type Course, type Hour } from './readings';
  import Spark from './Spark.svelte';

  let { reading, history }: { reading: Course; history: Hour[] } = $props();

  let values = $derived(history.map(row => row.value));
  let cog = $derived(reading.cog.value);
  function degrees(v: number | null) {
    return v === null ? '—' : String(Math.round(((v % 360) + 360) % 360));
  }
</script>

<div class="rail-head">
  <span class="rail-label">Course</span>
  <span class="rail-age {age(reading.cog)}">{ageText(reading.cog)}</span>
</div>

<div class="rail-val">
  <span class="rail-num {age(reading.cog)}" id="cogTxt">{degrees(cog)}</span>
  <span class="rail-unit">°</span>
</div>

<div class="rail-line">
  <span class="rail-word">sog</span>
  <span class="rail-secondary {age(reading.sog)}" id="sogTxt">{decimal(reading.sog.value)}</span>
  <span class="rail-sep">·</span>
  <span class="rail-word">vmg</span>
  <span class="rail-secondary {age(reading.vmg)}" id="vmgTxt">{decimal(reading.vmg.value)}</span>
</div>

<Spark {values} height={24} caption="24 h" />
