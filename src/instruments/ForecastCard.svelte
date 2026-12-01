<script lang="ts">
  import { age, type Reading } from './readings';
  import { energyNumber, type Energy } from './energy';
  let { reading }: { reading: Energy } = $props();
  let analysis = $derived(reading.analysis), forecast = $derived(analysis?.forecast), today = $derived(analysis?.today);
  let production = $derived(today?.productionKWh ?? today?.recordedProductionKWh);
  let ratio = $derived(forecast && forecast.baselineKWh > 0 ? Math.max(0, Math.min(2, forecast.productionKWh / forecast.baselineKWh)) : null);
  function watts(r: Reading) { return r.value === null ? '—' : Math.round(r.value) + ' W'; }
</script>

<div class="fx ac jb"><span class="lbl">ESTIMATED EOD BALANCE</span><span class="energy-balance" id="eodBalance" class:chg={forecast && forecast.balanceKWh >= 0} class:drw={forecast && forecast.balanceKWh < 0}>{forecast ? (forecast.balanceKWh >= 0 ? '+' : '−') + Math.abs(forecast.balanceKWh).toFixed(1) + ' kWh' : '—'}</span></div>
<div class="balance-track"><span class="balance-mid"></span><span class="balance-marker" id="balanceMarker" hidden={ratio === null} style:left={(ratio ?? 1) * 50 + '%'}></span></div>
<div class="balance-labels"><span>Behind</span><span>Meets typical use</span><span>Ahead</span></div>
<div class="forecast-description" id="eodReason">
  {#if analysis && forecast}Solar forecast {forecast.productionKWh.toFixed(1)} / typical use {forecast.baselineKWh.toFixed(1)} kWh ({analysis.averages.seven.days} load days) · {forecast.sampleDays} solar days{:else}{reading.busy ? 'Loading energy history…' : 'Needs complete solar and consumption history (90% coverage).'}{/if}
</div>
<div class="energy-current">
  <span>Solar now <b class="chg {age(reading.solar)}" id="energySolarW">{watts(reading.solar)}</b></span>
  <span>Consumption <b class="drw {age(reading.load)}" id="energyLoadW">{watts(reading.load)}</b></span>
  <span id="energyToday">{energyNumber(production)} kWh solar today{today?.productionSource === 'counter' ? ' · controllers' : today?.productionKWh === null && production != null ? ' · recorded ' + Math.round(today.productionCoverage * 100) + '%' : ''}</span>
</div>
