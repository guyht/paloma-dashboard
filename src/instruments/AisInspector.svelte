<script lang="ts">
  import type { AisDetails } from './readings';
  let { reading }: { reading: AisDetails } = $props();
  function bearing(value: number | null) { return value === null ? '—' : Math.round(value) % 360 + '°'; }
</script>

<div class="ais-inspect-heading">
  <h2 id="aisInspectTitle">{reading.title}</h2>
  <button class="tbtn" type="button" id="aisInspectClose" aria-label="Close AIS details"><svg class="ic" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6.4 6.4 17.6 17.6M17.6 6.4 6.4 17.6"/></svg></button>
</div>
<div id="aisInspectMeta">{reading.meta}</div>
<dl>
  <div><dt>Range</dt><dd id="aisInspectRange">{reading.range ?? "—"}</dd></div>
  <div><dt>Bearing true</dt><dd id="aisInspectBearing">{bearing(reading.bearing)}</dd></div>
  <div><dt>SOG</dt><dd id="aisInspectSpeed">{reading.speedKn === null ? "—" : reading.speedKn.toFixed(1) + " kn"}</dd></div>
  <div><dt>COG true</dt><dd id="aisInspectCourse">{bearing(reading.course)}</dd></div>
</dl>
