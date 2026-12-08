<script lang="ts">
  import { age, decimal, signed, freshness, type Battery, type Solar } from './readings';
  let { reading, solar }: { reading: Battery; solar: Solar } = $props();
  let soc = $derived(reading.soc.value);
  let amps = $derived(reading.amps.value);
  let barClass = $derived(soc !== null && soc < 0.2 ? 'red' : soc !== null && soc < 0.4 ? 'amb' : '');
  // The solar card is folded into this card's footer: one controller per array,
  // short state only. The long "ARRAY 3 NOT CHARGING" strings never fitted.
  let short = (state: string) => state.replace(/^ARRAY\s*(\d+)\s*/i, 'A$1 ').replace(/NOT CHARGING/i, 'OFF').replace(/EXTERNAL/i, 'EXT').replace(/BULK/i, 'BULK');
  let states = $derived(solar.states.map(short).join(' · '));
</script>

<div class="r-head">
  <span class="r-lbl">POWER</span>
  <span class="r-age">{freshness(reading.soc)}</span>
</div>
<div class="r-pair">
  <div class="r-paircol">
    <span class="r-lbl">BATTERY</span>
    <div class="r-val">
      <span class="r-num {age(reading.soc)}" id="socTxt">{soc === null ? '—' : String(Math.round(soc * 100))}<span class="r-unit-in">%</span></span>
    </div>
  </div>
  <div class="r-paircol r-pairend">
    <span class="r-lbl">SOLAR</span>
    <div class="r-val">
      <span class="r-num {age(solar.watts)}" id="totW">{solar.watts.value === null ? '—' : String(Math.round(solar.watts.value))}</span>
      <span class="r-unit">W</span>
    </div>
  </div>
</div>
<div class="r-bar"><div class="r-barfill {barClass}" id="socBar" style:width={(soc === null ? 0 : Math.round(Math.max(0, Math.min(1, soc)) * 100)) + '%'}></div></div>
<div class="r-line r-linejb">
  <span class="r-mono">
    <span class={age(reading.volts)} id="voltTxt">{decimal(reading.volts.value, 2)}</span> <span class="r-unit">V</span>
    <span class="r-sep">·</span>
    <span class="{age(reading.amps)}" id="ampsTxt">{signed(amps, 1)}</span> <span class="r-unit">A</span>
    <span class="r-lbl" id="ampLbl">{amps === null ? '' : amps >= 0 ? 'CHARGING' : 'DRAWING'}</span>
  </span>
  <span class="r-mono"><span class={age(reading.power)} id="housePowerTxt">{signed(reading.power.value, 0)} W</span></span>
</div>
<div class="r-foot r-footcol">
  <span class="r-lbl r-trunc" id="mpptSt" title={solar.states.join(' · ')}>{states || 'solar idle'}</span>
  <span class="r-mono"><span class="r-lbl">yield</span> {decimal(solar.yieldWh === null ? null : solar.yieldWh / 1000, 2)} <span class="r-unit">kWh</span></span>
</div>
