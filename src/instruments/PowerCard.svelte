<script lang="ts">
  import { age, ageText, decimal, signed, type Battery, type Overnight, type Solar } from './readings';
  // One card for the whole electrical picture, as 12-r4 draws it: state of
  // charge as the numeral, solar production beside it, a bar, the bank's
  // volts/amps, tonight's expected draw, and the sunrise/fridge footer. The old
  // HOUSE BATTERY and SOLAR cards are gone; what survives of the solar card is
  // the wattage here plus the controller states in this value's tooltip.
  let { reading, solar, overnight }: { reading: Battery; solar: Solar; overnight: Overnight } = $props();

  let soc = $derived(reading.soc.value);
  let charge = $derived(soc === null ? null : Math.round(Math.max(0, Math.min(1, soc)) * 100));
  let bar = $derived(soc === null ? '' : soc < 0.2 ? 'red' : soc < 0.4 ? 'amb' : '');
  let watts = $derived(solar.watts.value === null ? null : Math.round(solar.watts.value));
  let controllers = $derived(solar.states.join(' · '));
</script>

<!-- All type comes from the rail tokens (.rail-num/.rail-label/.rail-unit/
     .rail-secondary); this component declares no font family and no size
     below the rail's 10 px floor. -->
<div class="pw">
  <div class="pw-top">
    <span class="rail-label">Power</span>
    <span class="rail-unit pw-age" class:stale={reading.soc.age === 1} class:vstale={reading.soc.age === 2}>{ageText(reading.soc)}</span>
  </div>

  <div class="pw-pair">
    <div class="pw-side">
      <span class="rail-label">Battery</span>
      <span class="pw-value">
        <span class="rail-num" id="socTxt" class:stale={reading.soc.age === 1} class:vstale={reading.soc.age === 2}>{charge === null ? '—' : charge}</span>
        <span class="rail-unit pw-unit">%</span>
      </span>
    </div>
    <div class="pw-side pw-right">
      <span class="rail-label">Solar</span>
      <span class="pw-value" title={controllers || 'no solar controller state'}>
        <span class="rail-num rail-num-md" id="totW" class:stale={solar.watts.age === 1} class:vstale={solar.watts.age === 2}>{watts === null ? '—' : watts}</span>
        <span class="rail-unit pw-unit">W</span>
      </span>
    </div>
  </div>

  <div class="pw-track" role="progressbar" aria-label="House battery state of charge"
    aria-valuemin="0" aria-valuemax="100" aria-valuenow={charge ?? undefined}
    aria-valuetext={charge === null ? 'no reading' : charge + ' percent'}>
    <span class="pw-fill" id="socBar" class:amb={bar === 'amb'} class:red={bar === 'red'} style:width={(charge ?? 0) + '%'}></span>
  </div>

  <div class="pw-line">
    <span class="pw-elec">
      <span class={age(reading.volts)} id="voltTxt">{decimal(reading.volts.value, 1)}</span><span class="pw-u">{' '}V</span><span class="pw-dot">{' · '}</span><span class={age(reading.amps)} id="ampsTxt">{signed(reading.amps.value, 1)}</span><span class="pw-u">{' '}A</span>
    </span>
    <span class="pw-tonight">{overnight.ah === null ? '—' : Math.round(overnight.ah)} <span class="pw-u">Ah tonight</span></span>
  </div>

  <div class="pw-foot">
    <span>est. sunrise {overnight.sunrise === null ? '—' : Math.round(overnight.sunrise * 100)} <span class="pw-u">%</span></span>
    <span>fridge {overnight.fridge === null ? '—' : overnight.fridge.toFixed(1)} <span class="pw-u">A</span></span>
  </div>
</div>

<style>
  .pw { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .pw-top { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
  .pw-pair { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; min-width: 0; }
  .pw-side { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .pw-right { align-items: flex-end; text-align: right; }
  .pw-value { display: flex; align-items: baseline; gap: 3px; white-space: nowrap; }
  .pw-unit { padding-bottom: 2px; }
  /* The design's bar: full width, one rounded fill, no ticks. */
  .pw-track { height: 8px; border-radius: 99px; background: var(--grid); overflow: hidden; margin: 2px 0 1px; }
  .pw-fill { display: block; height: 100%; border-radius: 99px; background: var(--accent); transition: width .6s; }
  .pw-fill.amb { background: var(--warn); }
  .pw-fill.red { background: var(--danger); }
  .pw-line { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; row-gap: 2px; }
  .pw-elec, .pw-tonight, .pw-foot { font-family: var(--rail-font-mono); font-size: max(var(--rail-min-size), var(--rail-secondary-size)); line-height: 1.35; font-variant-numeric: tabular-nums; }
  .pw-elec, .pw-tonight { color: var(--ink); }
  .pw-u, .pw-dot { color: var(--sub); }
  .pw-dot { padding: 0 3px; }
  /* The footer sits under the design's hairline rule and carries the secondary
     ink: it annotates the card, it is not another reading. */
  .pw-foot { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; row-gap: 2px; color: var(--ink-dim);
    border-top: 1px solid var(--line); padding-top: 6px; margin-top: 1px; }
  .pw-age, .pw-elec, .pw-tonight, .pw-foot { white-space: nowrap; }
</style>
