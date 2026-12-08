<script lang="ts">
  import { decimal, age, freshness, type Wind, type Hour } from './readings';
  import Spark from './Spark.svelte';
  let { reading, history }: { reading: Wind; history: Hour[] } = $props();

  let gustValues = $derived(history.map(row => row.value));
  let gustMax = $derived.by(() => {
    const values = gustValues.filter((v): v is number => v !== null);
    return values.length ? Math.round(Math.max(...values)) : null;
  });
  let trueDir = $derived(reading.trueDirection.value);
  // The mockup's rose is a small reference dial, not the reading: the number is
  // the reading. North-up, needle on the true wind direction.
  let needleTurn = $derived(trueDir === null ? null : trueDir.toFixed(0));
  let appAngle = $derived(reading.apparentAngle.value);
</script>

<div class="r-head">
  <span class="r-lbl">TRUE WIND</span>
  <span class="r-age">{freshness(reading.trueSpeed)}</span>
</div>
<div class="r-windrow">
  <div class="r-val">
    <span class="r-num {age(reading.trueSpeed)}" id="trueWindSpd">{decimal(reading.trueSpeed.value)}</span>
    <span class="r-unit">kn</span>
  </div>
  <svg class="r-dial" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="21" class="r-dial-ring"></circle>
    <text x="24" y="10" text-anchor="middle" class="r-dial-n">N</text>
    {#if needleTurn !== null}
      <g transform="rotate({needleTurn} 24 24)">
        <path d="M24 11 L27 24 L24 22 L21 24 Z" class="r-dial-needle"></path>
      </g>
    {/if}
    <circle cx="24" cy="24" r="1.6" class="r-dial-hub"></circle>
  </svg>
</div>
<div class="r-line" id="trueWindLine">
  <span class="r-mono {age(reading.trueDirection)}" id="trueDirTxt">{trueDir === null ? '—' : Math.round(trueDir) + '° T'}</span>
  <span class="r-lbl">gust</span>
  <span class="r-mono" id="gustTxt">{decimal(reading.gust, 0)}</span>
</div>
<div class="r-sparkhead">
  <span class="r-lbl">24 h</span>
  <span class="r-lbl">max {gustMax === null ? '—' : gustMax}</span>
</div>
<Spark values={gustValues} height={36} />
<div class="r-foot">
  <span class="r-lbl">app</span>
  <span class="r-mono">
    <span class={age(reading.apparent)} id="windSpd">{decimal(reading.apparent.value)}</span>
    <span class="r-unit">kn</span>
    <span class="r-sep">·</span>
    <span class={age(reading.apparentAngle)} id="windAngleTxt">{appAngle === null ? '—' : Math.round(Math.abs(appAngle)) + '° ' + (appAngle >= 0 ? 'S' : 'P')}</span>
  </span>
</div>
