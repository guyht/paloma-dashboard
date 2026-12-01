<script lang="ts">
  import { depthRange, formatSubDepth, type DepthReading, type DepthHour } from './depth';

  let { reading, history }: { reading: DepthReading; history: DepthHour[] } = $props();
  let chartWidth = $state(0);
  let chartHeight = $state(0);
  let width = $derived(chartWidth > 0 && chartHeight > 0 ? Math.max(140, Math.round(chartWidth * 56 / chartHeight)) : 240);
  let slot = $derived((width - 32) / 24);
  let range = $derived(depthRange(history));
  let depthClass = $derived(ageClass(reading.depthAge));
  function ageClass(age: number) { return age === 2 ? 'vstale' : age === 1 ? 'stale' : ''; }
  function decimal(value: number | null) { return value === null ? '—' : value.toFixed(1); }
</script>

<div class="lbl">DEPTH · BELOW KEEL</div>
<div class="fx ac jb mt8"><span class="bignum {depthClass}" id="depthTxt">{decimal(reading.belowKeel)}</span><span class="unit">m</span></div>
<div class="dsub">
  <span class="col"><span class="lbl">TRUE</span><span class="mono fw6 {depthClass}" id="dTrue">{formatSubDepth(reading.waterline)}</span></span>
  <span class="col"><span class="lbl">KEEL</span><span class="mono fw6 {depthClass}" class:drw={reading.keel !== null && reading.keel > 0 && reading.keel < 1} class:bad={reading.keel !== null && reading.keel <= 0} id="dKeel">{formatSubDepth(reading.keel)}</span></span>
  <span class="col"><span class="lbl">BOW</span><span class="mono fw6 {depthClass}" id="dBow">{formatSubDepth(reading.bow)}</span></span>
</div>
<div class="lbl" style="font-size:8px;margin-top:6px">DEPTH / HR · 24H</div>
<svg id="depthChart" bind:clientWidth={chartWidth} bind:clientHeight={chartHeight} viewBox="0 0 {width} 56" style="width:100%;height:46px;margin-top:2px">
  {#if range}
    <line x1="30" x2={width - 2} y1="4" y2="4" stroke="var(--grid)" stroke-dasharray="3 4"/>
    <line x1="30" x2={width - 2} y1="42" y2="42" stroke="var(--grid)"/>
    <text x="1" y="7" class="ctxt">{range.top}</text>
    <text x="1" y="16" class="ctxt">M</text>
    <text x="1" y="44" class="ctxt">{range.bottom}</text>
    {#each history as row, i (row.hour)}
      {@const x = 30 + i * slot}
      {@const hour = new Date(row.hour * 3_600_000).getHours()}
      {#if row.mean !== null}
        {@const height = Math.max(2, Math.min(38, (row.mean - range.bottom) / (range.top - range.bottom) * 38))}
        <rect x={(x + 1).toFixed(1)} y={(42 - height).toFixed(1)} width={(slot - 2).toFixed(1)} height={height.toFixed(1)} rx="1" fill="var(--cy)" opacity={i === 23 ? '1' : '.6'}/>
      {/if}
      {#if hour % 6 === 0}
        <text x={Math.min(x + slot / 2, width - 12).toFixed(1)} y="53" text-anchor="middle" class="ctxt">{hour % 12 || 12}{hour < 12 ? 'AM' : 'PM'}</text>
      {/if}
    {/each}
  {/if}
</svg>
<div class="grow" style="margin-top:auto"><span class="lbl">WATER TEMP</span><span class="midnum nowrap"><span class={ageClass(reading.temperatureAge)} id="wtempTxt">{decimal(reading.waterCelsius)}</span> <span class="unit">°C</span></span></div>
