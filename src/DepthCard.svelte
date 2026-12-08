<script lang="ts">
  // DEPTH — one line of label ("DEPTH", not "DEPTH · BELOW KEEL", which wrapped),
  // the sounding as the numeral, the hour's shallowest under it, and the 24 h line.
  //
  // The TRUE / KEEL / BOW trio and the water temperature are not in this card:
  // the design puts the sounding and its hour minimum here and nothing else, and
  // the sounder's own geometry lives on the vessel page.
  import { formatSubDepth, type DepthReading, type DepthHour } from './depth';
  import { ageText } from './instruments/readings';
  import Spark from './instruments/Spark.svelte';

  let { reading, history }: { reading: DepthReading; history: DepthHour[] } = $props();

  let depthClass = $derived(ageClass(reading.depthAge));
  function ageClass(value: number) { return value === 2 ? 'vstale' : value === 1 ? 'stale' : ''; }
  function decimal(value: number | null) { return value === null ? '—' : value.toFixed(1); }
  let values = $derived(history.map(row => row.mean));
</script>

<div class="rail-head">
  <span class="rail-label">Depth</span>
  <span class="rail-age {depthClass}">{ageText({ value: reading.belowKeel, age: reading.depthAge, seconds: reading.seconds })}</span>
</div>

<div class="rail-val">
  <span class="rail-num {depthClass}" id="depthTxt">{decimal(reading.belowKeel)}</span>
  <span class="rail-unit">m</span>
</div>

<div class="rail-line">
  <span class="rail-word">min 1 h</span>
  <span class="rail-secondary {depthClass}" id="depthMin1h">{formatSubDepth(reading.min1h ?? null)}</span>
</div>

<Spark {values} height={24} caption="24 h" />
