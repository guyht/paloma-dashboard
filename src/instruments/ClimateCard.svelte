<script lang="ts">
  /* CLIMATE — the design's card: `25.1°C air · 29.8°C water · 78% humid`, with
     the age of its own reading in the header's right-hand slot. Three ambient
     values, one row, unit beside each numeral and the label beneath it.
     Replaces the old AIR card (INSIDE/OUTSIDE plus a clipped "Sensors live"
     header). All type comes from the rail roles; the card sets no font. */
  import { age, ageText, decimal, type Climate } from './readings';

  let { reading }: { reading: Climate } = $props();

  /* Humidity arrives as a 0…1 ratio. */
  function humidity(v: number | null) { return v === null ? '—' : String(Math.round(v * 100)); }
  /* The header slot ages the card as a whole: air is the reading this card is
     an instrument for, and with no reading there is no age to print. */
  let slot = $derived(ageText(reading.air));
  let note = $derived(reading.status === 'Sensors live' ? 'Readings live' : reading.status);
</script>

<div class="r-head">
  <span class="rail-label">CLIMATE</span>
  <span class="r-age {age(reading.air)}" title={note} id="climateAgeTxt">{slot}</span>
</div>
<div class="r-trio">
  <div class="r-trio-col">
    <div class="r-val">
      <span class="rail-num rail-num-sm {age(reading.air)}" id="itempTxt">{decimal(reading.air.value)}</span>
      <span class="rail-unit">°C</span>
    </div>
    <span class="rail-label">AIR</span>
  </div>
  <div class="r-trio-col">
    <div class="r-val">
      <span class="rail-num rail-num-sm {age(reading.water)}" id="cWaterTxt">{decimal(reading.water.value)}</span>
      <span class="rail-unit">°C</span>
    </div>
    <span class="rail-label">WATER</span>
  </div>
  <div class="r-trio-col">
    <div class="r-val">
      <span class="rail-num rail-num-sm {age(reading.humidity)}" id="humTxt">{humidity(reading.humidity.value)}</span>
      <span class="rail-unit">%</span>
    </div>
    <span class="rail-label">HUMID</span>
  </div>
</div>
