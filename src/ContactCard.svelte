<script lang="ts">
  import { Star, Maximize, X } from '@lucide/svelte';
  import { formatReading } from './telemetry';
  import { formatTrueBearing } from './navigation';
  import {
    formatTrafficDistance,
    minutesToApproach,
    rangeTrend,
    trafficAssessmentLabels,
    type TrafficContact,
  } from './traffic';
  let {
    contact,
    watching,
    toggleWatch,
    fit,
    close,
    inspect,
  }: {
    contact: TrafficContact;
    watching: boolean;
    toggleWatch: () => void;
    fit: (card: DOMRect) => void;
    close: () => void;
    inspect: () => void;
  } = $props();
  let card: HTMLDivElement;
  const target = $derived(contact.target);
  const metrics = $derived(contact.metrics);
  const stale = $derived(contact.motion === 'Stale fix');
  const bearing = $derived(metrics?.bearing);
  const course = $derived(
    target.course === undefined || stale
      ? undefined
      : (target.course * 180) / Math.PI,
  );
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && !e.defaultPrevented &&
      !document.querySelector('dialog[open], .helm-menu[data-state=open], .chart-popup[data-state=open]')) close();
  }}
/>
<div bind:this={card} role="dialog" aria-label="AIS vessel" class="contact">
  <div class="line">
    <div>
      <strong>{target.name}</strong>
      <small>
        {[
          target.shipType,
          target.mmsi,
          target.destination && 'To ' + target.destination,
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </div>
    <button aria-label="Close vessel" onclick={close}><X size={20} /></button>
  </div>
  <div class="line status">
    <b
      class:danger={contact.assessment === 'danger'}
      class:clear={contact.assessment === 'clear'}
    >
      {stale ? 'Stale fix' : trafficAssessmentLabels[contact.assessment]}
    </b>
    {#if metrics?.rangeRate !== undefined}
      <span>{rangeTrend(metrics.rangeRate)}</span>
    {/if}
  </div>
  <div class="readout">
    {#if bearing !== undefined}
      <svg
        viewBox="-50 -50 100 100"
        role="img"
        aria-label={'Contact bearing ' +
          formatTrueBearing(bearing) +
          ', north up'}
      >
        <circle r="41" fill="#0a181f" stroke="#607f86" />
        <path d="M-41 0h82M0 -30v71" stroke="#284750" />
        <text x="0" y="-30" text-anchor="middle" fill="#c4d6da" font-size="10">
          N
        </text>
        <g transform={'rotate(' + bearing + ')'}>
          <path
            d="M0 0V-26"
            stroke="#f3f9f8"
            stroke-width="1.5"
            stroke-dasharray="3 3"
          />
          {#if course !== undefined && contact.motion === 'Moving'}
            <path
              transform={'translate(0 -24) rotate(' + (course - bearing) + ')'}
              d="M0 -9L6 6L0 3L-6 6Z"
              fill="#ffca77"
              stroke="#071921"
              stroke-width="1.25"
            />
          {:else}
            <circle cy="-24" r="5" fill="#ffca77" />
          {/if}
        </g>
        <circle r="4" fill="#62d9ca" stroke="white" stroke-width="1.5" />
      </svg>
    {/if}
    <dl>
      <div>
        <dt>Range</dt>
        <dd>{formatTrafficDistance(metrics?.range)}</dd>
      </div>
      <div>
        <dt>Bearing</dt>
        <dd>{bearing === undefined ? '—' : formatTrueBearing(bearing)}</dd>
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
        <dt>CPA</dt>
        <dd>{formatTrafficDistance(metrics?.cpa)}</dd>
      </div>
      <div>
        <dt>TCPA</dt>
        <dd>{minutesToApproach(metrics?.seconds)}</dd>
      </div>
      <div>
        <dt>Course</dt>
        <dd>{course === undefined ? '—' : formatTrueBearing(course)}</dd>
      </div>
    </dl>
  </div>
  {#if metrics?.reason}<small>{metrics.reason}</small>{/if}
  <div class="actions">
    <button
      aria-label="Watch contact"
      aria-pressed={watching}
      onclick={toggleWatch}
    >
      <Star size={17} fill={watching ? 'currentColor' : 'none'} />
      {watching ? 'Watching' : 'Watch'}
    </button>
    {#if metrics && !stale}
      <button
        aria-label="Fit both vessels"
        title="Fit boat and contact on chart"
        onclick={() => fit(card.getBoundingClientRect())}
      >
        <Maximize size={16} />Fit both
      </button>
    {/if}
    <button onclick={inspect} aria-label="Open in Traffic">Details</button>
  </div>
</div>

<style>
  .contact {
    position: absolute;
    z-index: 6;
    bottom: 10px;
    left: 10px;
    width: min(374px, calc(100% - 20px));
    max-height: calc(100% - 20px);
    overflow: auto;
    border-radius: 14px;
    background: #0e2027;
    color: #f1ffff;
    padding: 12px;
    box-shadow: 0 6px 28px #00141e55;
    overflow-wrap: anywhere;
  }
  .line,
  .readout,
  .actions,
  button {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .line {
    justify-content: space-between;
  }
  .status {
    font-size: 13px;
    color: #d2e6e6;
    flex-wrap: wrap;
    margin-top: 4px;
  }
  .status span {
    font: 500 12px var(--font-mono);
  }
  small,
  dt {
    display: block;
    color: #b2c8cc;
    font-size: 12px;
  }
  button {
    color: inherit;
    justify-content: center;
    background: #213940;
    border: 1px solid #466068;
    border-radius: 8px;
    min-width: 44px;
    min-height: 44px;
    font-size: 13px;
    font-weight: 600;
  }
  button[aria-pressed='true'] {
    background: #86e1ce;
    color: #0d242a;
  }
  .actions {
    margin-top: 4px;
  }
  .actions button {
    flex: auto;
  }
  b {
    color: #f3cc88;
  }
  .danger {
    color: #ff957d;
  }
  .clear {
    color: #92decb;
  }
  .readout svg {
    width: 26%;
    max-width: 94px;
    flex: none;
  }
  dl {
    margin: 8px 0;
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px 4px;
  }
  dd {
    margin: 0;
    font: 600 13px var(--font-mono);
  }
  @container helm-chart (max-width:355px) {
    .readout svg {
      display: none;
    }
    .actions :global(svg) {
      display: none;
    }
    .actions button {
      font-size: 12px;
      padding: 2px 4px;
    }
  }
  @media (max-width: 850px) and (orientation: portrait) {
    :global(.workspace:not(.expanded):has(.readings)) .contact {
      top: 100%;
      bottom: auto;
      left: 0;
      width: 100%;
      /* Use the whole instrument slot without moving the chart on open. */
      height: calc(var(--workspace-height) - 100%);
      max-height: none;
      display: flex;
      flex-direction: column;
      justify-content: space-evenly;
      border-radius: 0;
      border-top: 2px solid #6ecbbb;
      padding: 8px 14px;
    }
    .contact > div {
      flex-shrink: 0;
    }
    :global(.workspace:not(.expanded):has(.contact) aside:has(.readings)) {
      visibility: hidden;
    }
  }
  @media(max-width:850px),(max-height:500px){
    .contact{display:flex;background:var(--ink);overflow-x:auto}
    .contact>.line:first-child>div{max-width:24vw}
    .line:first-child button{position:sticky;left:0;z-index:1}
    .contact .actions{display:contents!important}
    .actions button:last-child{order:1;background:var(--mint);color:var(--ink)}
    .actions button:not(:last-child){order:4}
    .contact>small{order:3}
    .readout dd{margin:0;font-size:13px}
  }
</style>
