<script lang="ts">
  import { age, decimal, direction, type Wind, type Hour } from './readings';
  import HourlyBars from './HourlyBars.svelte';
  let { reading, history }: { reading: Wind; history: Hour[] } = $props();
  function rotate(degrees: number | null) { return degrees === null ? undefined : 'rotate(' + degrees.toFixed(0) + ' 100 100)'; }
</script>

<div class="fx ac jb"><div class="lbl">WIND</div><button class="tbtn" id="gustBtn">RST GUST</button></div>
<div class="fx ac gap16 f1" style="min-height:0">
  <div class="posrel noshrink" style="height:100%;max-height:190px;aspect-ratio:1">
    <svg viewBox="0 0 200 200" style="width:100%;height:100%">
      <circle class="wring" cx="100" cy="100" r="88"></circle>
      <g id="ticksG">{#each Array(24) as _, i}<line class={i % 6 ? "tick" : "tickM"} x1="100" y1="14" x2="100" y2={i % 6 ? 22 : 28} transform="rotate({i * 15} 100 100)"/>{/each}</g>
      <text class="card4" x="100" y="10" text-anchor="middle">N</text>
      <text class="card4" x="196" y="104" text-anchor="middle">E</text>
      <text class="card4" x="100" y="200" text-anchor="middle">S</text>
      <text class="card4" x="4" y="104" text-anchor="middle">W</text>
      <g id="trueNeedle" class={age(reading.trueDirection)} display={reading.trueDirection.value === null ? "none" : undefined} transform={rotate(reading.trueDirection.value)}><path class="true-needle" d="M100 34 L106 52 L100 47 L94 52 Z"></path></g>
      <g id="needle" class={age(reading.direction)} display={reading.direction.value === null ? "none" : undefined} transform={rotate(reading.direction.value)}><path class="needle" d="M100 16 L108 46 L100 40 L92 46 Z"></path></g>
    </svg>
    <div class="ov wind-readings">
      <div class="{age(reading.apparent)} mono fw6 wind-apparent" id="windSpd">{decimal(reading.apparent.value)}</div><div class="lbl wind-apparent">KN APPARENT</div>
      <div class="{age(reading.trueSpeed)} mono fw6 wind-true" id="trueWindSpd">{decimal(reading.trueSpeed.value)}</div><div class="lbl wind-true">KN TRUE</div>
    </div>
  </div>
  <div class="col gap8 f1" style="min-height:0;height:100%">
    <div class="grow wind-apparent"><span class="lbl">APP DIR</span><span class="{age(reading.direction)} midnum" id="dirTxt">{direction(reading.direction.value)}</span></div>
    <div class="grow wind-true"><span class="lbl">TRUE DIR</span><span class="{age(reading.trueDirection)} midnum" id="trueDirTxt">{direction(reading.trueDirection.value)}</span></div>
    <div class="grow"><span class="lbl">MAX GUST</span><span class="midnum" style="color:var(--am)"><span id="gustTxt">{decimal(reading.gust)}</span> <span class="unit">kn</span></span></div>
    <div class="col" style="margin-top:auto;gap:2px">
      <div class="lbl" style="font-size:8px">MAX GUST / HR · 12H · DIR ↑</div>
      <HourlyBars kind="gust" {history}/>
    </div>
  </div>
</div>
