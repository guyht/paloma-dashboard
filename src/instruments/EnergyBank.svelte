<script lang="ts">
  import { age, signed, decimal, percent, type Battery } from './readings';
  let { reading }: { reading: Battery } = $props();
  let soc = $derived(reading.soc.value);
</script>

<div class="fx ac jb"><span class="lbl">HOUSE · BANK</span><span class="chip" id="bankChip">{soc === null ? "SHUNT UNAVAILABLE" : "PRIMARY SOC"}</span></div>
<div class="energy-house-values">
  <div class="energy-soc"><div class="energy-battery"><div class="vbarfill" id="bankBar" style:height={percent(soc ?? 0)} class:red={soc !== null && soc < .2} class:amb={soc !== null && soc >= .2 && soc < .4}></div></div><span id="bankSocTxt" class="{age(reading.soc)} dnum" class:bad={soc !== null && soc < .2} class:warn={soc !== null && soc >= .2 && soc < .4} class:ok={soc !== null && soc >= .4}>{soc === null ? "—" : (soc * 100).toFixed(1) + "%"}</span></div>
  <div class="energy-electrical"><span id="bankVoltTxt" class={age(reading.volts)}>{reading.volts.value === null ? "—" : decimal(reading.volts.value, 2) + " V"}</span><span id="bankAmpTxt" class={age(reading.amps)}>{reading.amps.value === null ? "—" : signed(reading.amps.value, 1) + " A"}</span><strong id="bankPowerTxt" class={age(reading.power)}>{reading.power.value === null ? "—" : signed(reading.power.value, 0) + " W"}</strong></div>
</div>
<div class="soc-reference"><span>SECONDARY SOC <b id="bankEpochSocTxt" class={age(reading.secondary)}>{reading.secondary.value === null ? "—" : (reading.secondary.value * 100).toFixed(1) + "%"}</b></span><span>Bank voltage, current and power</span></div>
<div class="sensor-note">Signed net battery power; + charging / − draw</div>
