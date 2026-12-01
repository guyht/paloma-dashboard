<script lang="ts">
  import { age, decimal, signed, percent, type Battery, type Hour } from './readings';
  import HourlyBars from './HourlyBars.svelte';
  let { reading, history }: { reading: Battery; history: Hour[] } = $props();
  let soc = $derived(reading.soc.value), amps = $derived(reading.amps.value);
</script>

<div class="lbl">HOUSE BATTERY</div>
<div class="fx gap16 f1 mt8" style="min-height:0">
  <div class="batt noshrink">
    <div class="battnub"></div>
    <div class="fx f1" style="gap:5px;min-height:36px">
      <div class="battbody">
        <div class="vbarfill" class:red={soc !== null && soc < .2} class:amb={soc !== null && soc >= .2 && soc < .4} id="socBar" style:height={percent(soc ?? 0)}></div>
        <div class="batttick" style="bottom:25%"></div>
        <div class="batttick" style="bottom:50%"></div>
        <div class="batttick" style="bottom:75%"></div>
      </div>
      <div class="battscale"><span style="top:0">100</span><span style="top:50%">50</span><span style="top:100%">0</span></div>
    </div>
    <div class="{age(reading.soc)} mono fw6 fs16" id="socTxt" style="width:32px;text-align:center;margin-top:6px">{percent(soc)}</div>
    <div class="lbl" style="font-size:8px;width:32px;text-align:center">SOC</div>
  </div>
  <div class="col gap8 f1" style="border-left:1px solid var(--line);padding-left:14px;justify-content:center">
    <div class="grow"><span class="lbl">VOLTS</span><span class="{age(reading.volts)} midnum nowrap" id="voltTxt">{decimal(reading.volts.value, 2)}</span></div>
    <div class="grow"><span class="lbl">AMPS</span><span class="{age(reading.amps)} midnum nowrap" id="ampsTxt" class:chg={amps !== null && amps >= 0} class:drw={amps !== null && amps < 0}>{signed(amps, 1)}</span></div>
    <div class="lbl" id="ampLbl" style="text-align:right">{amps === null ? "" : amps >= 0 ? "CHARGING" : "DRAWING"}</div>
  </div>
</div>
<div class="lbl" style="font-size:8px;margin-top:4px">SHUNT SOC / HR · 24H</div>
<HourlyBars kind="soc" {history}/>
<div class="grow soc-reference"><span class="lbl">SECONDARY SOC</span><span class="{age(reading.secondary)} mono" id="epochSocTxt">{reading.secondary.value === null ? "—" : (reading.secondary.value * 100).toFixed(1) + "%"}</span></div>
<div class="grow" style="margin-top:5px"><span class="lbl">NET POWER</span><span class="{age(reading.power)} mono fs14 fw6" id="housePowerTxt">{reading.power.value === null ? "—" : signed(reading.power.value, 0) + " W"}</span></div>
