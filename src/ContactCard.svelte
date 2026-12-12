<script lang="ts">
  import { X } from '@lucide/svelte';
  import { formatReading } from './telemetry';
  import {
    formatTrafficDistance,
    trafficAssessmentLabels,
    type TrafficContact,
  } from './traffic';
  let {
    contact,
    close,
    inspect,
  }: { contact: TrafficContact; close: () => void; inspect: () => void } =
    $props();
  const target = $derived(contact.target);
  const metrics = $derived(contact.metrics);
  const stale = $derived(contact.motion === 'Stale fix');
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') close();
  }}
/>
<div role="dialog" aria-label="AIS vessel" class="contact">
  <div class="line">
    <div>
      <strong>{target.name}</strong>
      <small>
        {[target.shipType, target.mmsi].filter(Boolean).join(' · ')}
      </small>
    </div>
    <button aria-label="Close vessel" onclick={close}><X size={20} /></button>
  </div>
  <b class:danger={contact.assessment === 'danger'}>
    {stale ? 'Stale fix' : trafficAssessmentLabels[contact.assessment]}
  </b>
  <dl>
    <div>
      <dt>Range</dt>
      <dd>{formatTrafficDistance(metrics?.range)}</dd>
    </div>
    <div>
      <dt>Bearing</dt>
      <dd>
        {metrics?.bearing === undefined
          ? '—'
          : (Math.round(metrics.bearing) % 360) + '°T'}
      </dd>
    </div>
    <div>
      <dt>Speed</dt>
      <dd>
        {stale || target.speed === undefined
          ? '—'
          : formatReading(target.speed, 'kn') + ' kn'}
      </dd>
    </div>
    <div>
      <dt>Course</dt>
      <dd>
        {stale || target.course === undefined
          ? '—'
          : formatReading(target.course, '°T') + '°T'}
      </dd>
    </div>
    <div>
      <dt>CPA</dt>
      <dd>{formatTrafficDistance(metrics?.cpa)}</dd>
    </div>
    <div>
      <dt>TCPA</dt>
      <dd>
        {metrics?.seconds === undefined
          ? '—'
          : Math.round(metrics.seconds / 60) + ' min'}
      </dd>
    </div>
  </dl>
  {#if metrics?.reason}<small>{metrics.reason}</small>{/if}
  {#if target.destination}<small>To {target.destination}</small>{/if}
  <button onclick={inspect}>Open in Traffic</button>
</div>

<style>
  .contact {
    position: absolute;
    z-index: 6;
    bottom: 10px;
    left: 10px;
    width: min(320px, calc(100% - 20px));
    max-height: calc(100% - 20px);
    overflow: auto;
    border-radius: 14px;
    background: #0e2027;
    color: #f1ffff;
    padding: 12px;
    box-shadow: 0 6px 28px #00141e55;
    overflow-wrap: anywhere;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  small,
  dt {
    display: block;
    color: #b2c8cc;
    font-size: 12px;
  }
  button {
    color: inherit;
    background: #213940;
    border: 1px solid #466068;
    border-radius: 8px;
    min-width: 44px;
    min-height: 44px;
  }
  .contact > button {
    width: 100%;
    margin-top: 6px;
  }
  b {
    font-size: 13px;
    color: #f3cc88;
  }
  .danger {
    color: #ff957d;
  }
  dl {
    margin: 8px 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  dd {
    margin: 0;
    font: 600 14px monospace;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    :global(.workspace:not(.expanded):has(.readings)) .contact {
      top: 100%;
      bottom: auto;
      left: 0;
      width: 100%;
      max-height: min(34dvh, 255px);
      border-radius: 0 0 12px 12px;
      border-top: 2px solid #6ecbbb;
      padding: 8px 14px;
    }
  }
</style>
