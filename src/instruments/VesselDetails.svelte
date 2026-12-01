<script lang="ts">
  import type { Vessel } from './readings';
  let { reading }: { reading: Vessel } = $props();
  function metres(value: number | null) {
    return value !== null && Number.isFinite(value) && value >= 0 ? value.toFixed(2) + ' m' : '—';
  }
</script>

<div class="card">
  <div class="lbl">VESSEL</div>
  <svg id="vesselSketch" viewBox="0 0 800 370" role="img" aria-label="Illustrative sailing yacht profile and deck plan; dimensions reported by SignalK">
    <defs><pattern id="deckHatch" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 0V7" stroke="currentColor" opacity=".08"/></pattern></defs>
    <g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
      <path d="M78 190 Q170 205 688 180 L730 164 Q702 210 650 215 L145 215 Q101 211 78 190Z" fill="var(--panel)" stroke-width="3"/>
      <path d="M180 190 L218 166 L296 164 L320 176 L436 177 L454 190M215 166L222 155L276 155L294 164"/>
      <path d="M365 192 L365 24 M365 44 L190 171 L355 171Z M375 48 L680 171 L379 171Z" fill="var(--cy)" fill-opacity=".07"/>
      <path d="M376 49L690 167 M365 24L138 191 M351 215L368 249L422 249L443 215 M173 215L166 244L178 244L191 215"/>
      <path d="M90 188L95 177L706 158 M95 177V190 M150 179V194 M213 180V192 M275 179V188 M447 174V187 M512 169V185 M578 166V181 M644 163V178 M706 158V172" opacity=".5"/>
      <path d="M80 222H731" stroke="var(--cy)" stroke-dasharray="8 5"/>
      <path d="M80 261V278M730 222V278M80 272H730M80 272L89 268M80 272L89 276M730 272L721 268M730 272L721 276" stroke="var(--sub)"/>
      <path d="M254 322 C330 286 536 286 704 322 C536 358 330 358 254 322Z" fill="url(#deckHatch)"/>
      <path d="M319 304L319 339L425 339L425 304Z M442 305L442 338L522 336L522 308Z M548 312L548 331L577 330L577 314Z M605 316L605 327L629 325L629 318Z"/>
      <circle cx="354" cy="322" r="12"/><path d="M373 303V341 M742 290V353 M736 290H748 M736 353H748" stroke="var(--sub)"/>
    </g>
    <g data-instrument="geometry" class="vessel-dimension" fill="var(--sub)"><text x="405" y="291" text-anchor="middle" id="sketchLength">LOA {metres(reading.length)}</text><text x="758" y="326" id="sketchBeam">{metres(reading.beam)}</text><text x="78" y="321">DECK</text><text x="78" y="345" style="font-size:10px">ILLUSTRATIVE</text></g>
  </svg>
  <div class="sensor-note">Illustrative sailing profile · dimensions from SignalK. Exact make/model is owner-supplied below.</div>
  <form id="vesselProfile" class="vessel-profile">
    <label>Make<input id="vesselMake" autocomplete="off" maxlength="80" placeholder="Not supplied"></label>
    <label>Model<input id="vesselModel" autocomplete="off" maxlength="80" placeholder="Not supplied"></label>
    <label>Year<input id="vesselYear" type="number" min="1850" max="2100" placeholder="—"></label>
    <button id="vesselProfileSave" class="tbtn" type="submit">SAVE DETAILS</button>
    <span id="vesselProfileNote" class="sensor-note">Owner details are saved on this device.</span>
  </form>
  <div class="vessel-facts"><div class="rowline mt8"><span class="lbl">NAME</span><span class="mono fs14 fw6" id="boatIdentity">{reading.name || "—"}</span></div>
  <div class="rowline"><span class="lbl">MMSI</span><span class="mono fs14 fw6" id="boatMmsi">{reading.mmsi || "—"}</span></div>
  <div data-instrument="geometry" class="rowline"><span class="lbl">LENGTH OVERALL</span><span class="mono fs14 fw6" id="boatLength">{metres(reading.length)}</span></div>
  <div data-instrument="geometry" class="rowline"><span class="lbl">BEAM</span><span class="mono fs14 fw6" id="boatBeam">{metres(reading.beam)}</span></div>
  <div data-instrument="geometry" class="rowline"><span class="lbl">DRAFT</span><span class="mono fs14 fw6" id="boatDraft">{metres(reading.draft)}</span></div>
  <div data-instrument="geometry" class="rowline"><span class="lbl">AIR DRAFT</span><span class="mono fs14 fw6" id="boatAirDraft">{metres(reading.airDraft)}</span></div>
  <div data-instrument="geometry" class="rowline"><span class="lbl">WATERLINE LENGTH</span><span class="mono fs14 fw6" id="boatWaterline">{metres(reading.waterline)}</span></div>
  <div class="rowline"><span class="lbl">VESSEL TYPE</span><span class="mono fs14 fw6" id="boatType">{reading.type || "—"}</span></div>
  <div class="rowline"><span class="lbl">CALL SIGN</span><span class="mono fs14 fw6" id="boatCallsign">{reading.callsign || "—"}</span></div>
  </div><div class="note">Dimensions and identity from SignalK. Missing details remain unavailable.</div>
</div>
<div data-instrument="geometry" class="card">
  <div class="lbl">DEPTH &amp; ANCHOR GEOMETRY</div>
  <div class="rowline mt8"><span class="lbl">BOW ROLLER ABOVE WATER</span><span class="mono fs14 fw6" id="boatBow">{metres(reading.bow)}</span></div>
  <div class="rowline"><span class="lbl">CHAIN LENGTH</span><span class="mono fs14 fw6" id="boatChain">{metres(reading.chain)}</span></div>
  <div class="note">Main depth is <b>below keel</b>. TRUE adds the reported draft; BOW also adds the reported bow roller height. Missing geometry suppresses the derived reading. Depth and anchor-watch output are advisory.</div>
</div>
