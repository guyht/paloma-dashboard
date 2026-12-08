<script lang="ts">
  import { age, decimal, freshness, type Climate } from './readings';
  let { reading }: { reading: Climate } = $props();
  function humidity(v: number | null) { return v === null ? '—' : String(Math.round(v * 100)); }
  let note = $derived(reading.status === 'Sensors live' ? '' : reading.status);
</script>

<div class="r-head">
  <span class="r-lbl">CLIMATE</span>
  <span class="r-age" title={note}>{freshness(reading.inside)}</span>
</div>
<div class="r-trio">
  <div class="r-triocol">
    <div class="r-val r-valsm">
      <span class="r-num r-numsm {age(reading.inside)}" id="itempTxt">{decimal(reading.inside.value)}</span>
      <span class="r-unit">°C</span>
    </div>
    <span class="r-lbl">AIR</span>
  </div>
  <div class="r-triocol">
    <div class="r-val r-valsm">
      <span class="r-num r-numsm {age(reading.water)}" id="wtempTxt">{decimal(reading.water.value)}</span>
      <span class="r-unit">°C</span>
    </div>
    <span class="r-lbl">WATER</span>
  </div>
  <div class="r-triocol">
    <div class="r-val r-valsm">
      <span class="r-num r-numsm {age(reading.humidity)}" id="humTxt">{humidity(reading.humidity.value)}</span>
      <span class="r-unit">%</span>
    </div>
    <span class="r-lbl">HUMID</span>
  </div>
</div>
