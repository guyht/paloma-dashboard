<script lang="ts">
  import { age, freshness, decimal, type Waypoint } from './readings';
  let { reading }: { reading: Waypoint } = $props();
  function nm(v: number | null) { return v === null ? '—' : v.toFixed(2); }
  function clock(ms: number | null) {
    if (ms === null) return '—';
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
</script>

<div class="r-head">
  <span class="r-lbl">NEXT WAYPOINT</span>
  <span class="r-age">{freshness({ value: reading.distance, age: reading.age })}</span>
</div>
<div class="r-val">
  <span class="r-num" id="wpDistTxt">{nm(reading.distance === null ? null : reading.distance / 1852)}</span>
  <span class="r-unit">nm</span>
</div>
<div class="r-line">
  <span class="r-lbl">BRG</span>
  <span class="r-mono" id="wpBrgTxt">{reading.bearing === null ? '—' : Math.round(reading.bearing) + '°'}</span>
  <span class="r-sep">·</span>
  <span class="r-lbl">ETA</span>
  <span class="r-mono" id="wpEtaTxt">{clock(reading.eta)}</span>
</div>
<div class="r-foot">
  <span class="r-lbl">then</span>
  <span class="r-mono" id="wpThenTxt">{reading.following === null ? '—' : reading.following.name + ' ' + nm(reading.following.distance / 1852) + ' nm'}</span>
</div>
