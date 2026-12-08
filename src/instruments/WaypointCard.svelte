<script lang="ts">
  /* NEXT WAYPOINT — the design's card: the remaining distance as the big
     numeral, `BRG 208° · ETA 17:04` in mono under it, and the following leg on
     a ruled footer line. With no active route there is no leg: the card keeps
     its height and says so in the same three slots rather than vanishing. */
  import { age, ageText, type Waypoint } from './readings';

  let { reading }: { reading: Waypoint } = $props();

  /* Metres to the mark, printed in nautical miles as the design does. */
  function nm(v: number | null) { return v === null ? '—' : (v / 1852).toFixed(2); }
  /* The "then" leg is already a leg length in metres. */
  function legNm(m: number | null) { return m === null ? '—' : (m / 1852).toFixed(1); }
  function bearing(v: number | null) {
    return v === null ? '—' : String(Math.round(((v % 360) + 360) % 360) % 360) + '°';
  }
  function clock(ms: number | null) {
    if (ms === null) return '—';
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  let have = $derived(reading.distance !== null);
  let slot = $derived(ageText({ value: reading.distance, age: reading.age, seconds: reading.seconds }));
</script>

<div class="r-head">
  <span class="rail-label">NEXT WAYPOINT</span>
  <span class="r-age {age({ value: reading.distance, age: reading.age })}" id="wpAgeTxt">{slot}</span>
</div>
<div class="r-val">
  <span class="rail-num" id="wpDistTxt">{nm(reading.distance)}</span>
  <span class="rail-unit">nm</span>
</div>
<div class="r-line">
  <span class="rail-label">BRG</span>
  <span class="r-mono" id="wpBrgTxt">{bearing(reading.bearing)}</span>
  <span class="r-dot">·</span>
  <span class="rail-label">ETA</span>
  <span class="r-mono" id="wpEtaTxt">{clock(reading.eta)}</span>
</div>
<div class="r-foot">
  <span class="rail-label">then</span>
  <span class="r-mono" id="wpThenTxt">{reading.following === null
    ? (have ? '—' : 'no active route')
    : reading.following.name + ' ' + legNm(reading.following.distance) + ' nm'}</span>
</div>
