<script lang="ts">
  import { age, decimal, type Climate } from './readings';
  let { reading }: { reading: Climate } = $props();
  function humidity(v: number | null) { return v === null ? '—' : Math.round(v * 100); }
</script>

<div class="fx ac jb"><span class="lbl">AIR</span><span class="sensor-note" id="goveeStatus">{reading.status}</span></div>
<div class="air-reading"><span class="lbl">INSIDE</span><span><b id="itempTxt" class={age(reading.inside)}>{decimal(reading.inside.value)}</b> °C <span class="sub">/</span> <b id="humTxt" class={age(reading.humidity)}>{humidity(reading.humidity.value)}</b>%</span></div>
<div class="air-reading"><span class="lbl">OUTSIDE</span><span><b id="otempTxt" class={age(reading.outside)}>{decimal(reading.outside.value)}</b> °C <span class="sub">/</span> <b id="ohumTxt" class={age(reading.outsideHumidity)}>{humidity(reading.outsideHumidity.value)}</b>%</span></div>
<div class="barbg" hidden><div class="barfill" id="humBar" style:width={Math.round(Math.max(0, Math.min(1, reading.humidity.value ?? 0)) * 100) + "%"}></div></div>
