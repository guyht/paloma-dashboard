<script lang="ts">
  import { formatSubDepth, type DepthReading, type DepthHour } from './depth';
  import { freshness } from './instruments/readings';
  import Spark from './instruments/Spark.svelte';

  let { reading, history }: { reading: DepthReading; history: DepthHour[] } = $props();
  let depthClass = $derived(ageClass(reading.depthAge));
  function ageClass(value: number) { return value === 2 ? 'vstale' : value === 1 ? 'stale' : ''; }
  function decimal(value: number | null) { return value === null ? '—' : value.toFixed(1); }
  let values = $derived(history.map(row => row.mean));
</script>

<div class="r-head">
  <span class="r-lbl">DEPTH</span>
  <span class="r-age">{freshness({ value: reading.belowKeel, age: reading.depthAge })}</span>
</div>
<div class="r-val">
  <span class="r-num {depthClass}" id="depthTxt">{decimal(reading.belowKeel)}</span>
  <span class="r-unit">m</span>
</div>
<div class="r-line">
  <span class="r-lbl">min 1 h</span>
  <span class="r-mono {depthClass}" id="depthMin1h">{formatSubDepth(reading.min1h)}</span>
</div>
<Spark {values} height={26} />
