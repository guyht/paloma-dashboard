<script lang="ts">
  import { age, type Solar } from './readings';
  let { reading }: { reading: Solar } = $props();
  let yieldWh = $derived(reading.yieldWh);
  function watts(v: number | null) { return v === null ? '—' : Math.round(v); }
  function amps(v: number | null, unit: string) { return v === null ? '' : ' (' + v.toFixed(1) + unit + ')'; }
</script>

<!-- wraps rather than clipping: "397 W (30.3 A)" does not fit beside the
     label and charge state on a narrow card -->
<div class="fx ac jb gap8" style="flex-wrap:wrap"><span class="lbl">SOLAR</span><span class="midnum nowrap"><span id="totW" class={age(reading.watts)}>{watts(reading.watts.value)}</span> <span class="unit">W</span><span class="{age(reading.amps)} unit" id="totA" style="font-size:12px">{amps(reading.amps.value, " A")}</span></span></div>
<div class="lbl" id="mpptSt" style="line-height:1.5;margin-top:6px">{reading.states.join(" · ")}</div>
<div class="grow mt8"><span class="lbl">TODAY</span><span class="mono fs14 fw6" id="ydayTxt">{yieldWh === null ? "—" : yieldWh >= 1000 ? (yieldWh / 1000).toFixed(2) + " kWh" : Math.round(yieldWh) + " Wh"}</span></div>
<div class="col gap8" style="margin-top:auto">
  {#each reading.arrays as array, index}
    <div class="grow"><span class="lbl" style="min-width:64px;white-space:nowrap">ARRAY {index + 1}</span><span class="mono fs14 fw6 nowrap"><span id="s{index + 1}w" class={age(array.watts)}>{watts(array.watts.value)}</span> W<span class="sub {age(array.amps)}" id="s{index + 1}a">{amps(array.amps.value, 'A')}</span></span></div>
  {/each}
</div>
