<script lang="ts">
  import { decimal, age, freshness, type Course, type Hour } from './readings';
  import Spark from './Spark.svelte';
  let { reading, history }: { reading: Course; history: Hour[] } = $props();
  let values = $derived(history.map(row => row.value));
</script>

<div class="r-head">
  <span class="r-lbl">COURSE</span>
  <span class="r-age">{freshness(reading.cog)}</span>
</div>
<div class="r-val">
  <span class="r-num {age(reading.cog)}" id="cogTxt">{reading.cog.value === null ? '—' : String(Math.round(reading.cog.value))}</span>
  <span class="r-unit">°</span>
</div>
<div class="r-line">
  <span class="r-lbl">SOG</span>
  <span class="r-mono {age(reading.sog)}" id="sogTxt">{decimal(reading.sog.value)}</span>
  <span class="r-sep">·</span>
  <span class="r-lbl">VMG</span>
  <span class="r-mono {age(reading.vmg)}" id="vmgTxt">{decimal(reading.vmg.value)}</span>
</div>
<Spark {values} height={26} />
