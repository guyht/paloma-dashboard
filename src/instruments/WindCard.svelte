<script lang="ts">
  // TRUE WIND — the design's first rail card: the numeral is the reading, the
  // line under it says where it comes from, the sparkline says what the last
  // 24 hours did, and the footer carries the apparent reading.
  //
  // The compass dial and the gust-reset button are gone: the dial made the card
  // about the pointer rather than the wind, and the reset was a control the
  // helm never needed (the 24 h line already carries the peak).
  import { age, ageText, decimal, type Wind, type Hour, type Reading } from './readings';
  import Spark from './Spark.svelte';

  let { reading, history }: { reading: Wind; history: Hour[] } = $props();

  let gustValues = $derived(history.map(row => row.value));
  let gustPeak = $derived.by(() => {
    const values = gustValues.filter((v): v is number => v !== null && Number.isFinite(v));
    return values.length ? Math.round(Math.max(...values)) : null;
  });
  let trueDir = $derived(reading.trueDirection.value);
  // Port/starboard is the sign convention the rest of the app uses: + is
  // starboard. The mockup's "42° P" is a wind angle off the bow. Recorded
  // history does not carry an apparent angle, so the line degrades to "—".
  let appAngleReading = $derived(reading.apparentAngle ?? { value: null, age: 2, seconds: null } as Reading);
  let appAngle = $derived(appAngleReading.value);
  let appAngleTxt = $derived(appAngle === null ? '—'
    : Math.round(Math.abs(appAngle)) + '° ' + (appAngle >= 0 ? 'S' : 'P'));
</script>

<div class="rail-head">
  <span class="rail-label">True wind</span>
  <span class="rail-age {age(reading.trueSpeed)}">{ageText(reading.trueSpeed)}</span>
</div>

<div class="rail-val">
  <span class="rail-num {age(reading.trueSpeed)}" id="trueWindSpd">{decimal(reading.trueSpeed.value)}</span>
  <span class="rail-unit">kn</span>
</div>

<div class="rail-line" id="trueWindLine">
  <span class="rail-secondary {age(reading.trueDirection)}" id="trueDirTxt">{trueDir === null
    ? '—' : String(Math.round(((trueDir % 360) + 360) % 360)) + '°'}</span>
  <span class="rail-label">T</span>
  <span class="rail-word">gust</span>
  <span class="rail-secondary" id="gustTxt">{decimal(reading.gust, 0)}</span>
</div>

<Spark values={gustValues} height={34} caption="24 h" peak={gustPeak} />

<div class="rail-foot">
  <span class="rail-word">app</span>
  <span class="rail-secondary">
    <span class={age(reading.apparent)} id="windSpd">{decimal(reading.apparent.value)}</span>
    <span class="rail-unit">kn</span>
    <span class="rail-sep">·</span>
    <span class={age(appAngleReading)} id="windAngleTxt">{appAngleTxt}</span>
  </span>
</div>
