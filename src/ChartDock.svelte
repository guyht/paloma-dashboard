<script lang="ts">
  import { ChevronRight } from '@lucide/svelte';
  import { formatReading } from './telemetry';
  let {
    speed,
    estimatedSpeed,
    estimatedCourse,
    course,
    depth,
    angle,
    apparent,
    open,
  }: {
    speed?: number;
    estimatedSpeed?: boolean;
    estimatedCourse?: boolean;
    course?: number;
    depth?: number;
    angle?: number;
    apparent?: number;
    open: () => void;
  } = $props();
  const side = $derived(
    angle === undefined || Math.abs(angle) > Math.PI
      ? undefined
      : (angle * 180) / Math.PI,
  );
</script>

<button class="chart-dock" onclick={open}>
  <span class="sr-only">Live instruments</span>
  <span><small title={estimatedSpeed?'Estimated from GPS track':undefined}>{estimatedSpeed?'~SOG':'SOG'}</small><b>{formatReading(speed, 'kn')}</b> kn</span>
  <span>
    <small title={estimatedCourse?'Estimated from GPS track':undefined}>{estimatedCourse?'~COG':'COG'}</small><b>
      {course === undefined
        ? '—'
        : formatReading(course, '°T').padStart(3, '0')}
    </b> °T
  </span>
  <span><small>Below keel</small><b>{formatReading(depth, 'm')}</b> m</span>
  <span class="wind">
    <svg viewBox="-26 -26 52 52" aria-hidden="true">
      <path d="M-5 -21 A22 22 0 0 0 -5 21" stroke="#f88175" />
      <path d="M5 -21 A22 22 0 0 1 5 21" stroke="#43d6ad" />
      <path
        d="M0 -13 Q10 -6 6 12 H-6 Q-10 -6 0 -13Z"
        stroke="#90aaba"
        stroke-width="1.4"
      />
      {#if side !== undefined}<path
          transform={'rotate(' + side + ')'}
          d="M0 -10L-5 -24L0 -21L5 -24Z"
          fill="white"
          stroke="none"
        />{/if}
    </svg>
    <span>
      <small>Apparent wind</small><b>{formatReading(apparent, 'kn')}</b> kn
      <strong>{formatReading(angle, '° relative')}</strong>
    </span>
  </span>
  <ChevronRight size={16} />
</button>

<style>
  .chart-dock {
    overflow-x:auto;
    display: flex;
    align-items: center;
    justify-content: space-evenly;
    padding: 8px 3px;
    border: none;
    color: #cfdeea;
    background: var(--ink);
    width: 100%;
    text-align: left;
    font-size: 12px;
    white-space: nowrap;
    min-height: 50px;
  }
  .chart-dock > span:not(.sr-only) {
    padding: 0 1.7vw;
    border-right: 1px solid #ffffff29;
    line-height: 1.25;
  }
  .chart-dock .wind {
    display: flex;
    align-items: center;
    gap: 5px;
    border: none;
    padding-right: 0;
  }
  small {
    display: block;
    color: #bad2e4;
    font-size: 12px;
    font-weight: 500;
  }
  b {
    color: white;
    font-size: clamp(18px, 5vw, 25px);
    letter-spacing: -0.035em;
    font-weight: 650;
  }
  strong {
    color: white;
    font-size: 15px;
  }
  .wind svg {
    width: 40px;
    fill: none;
    stroke-width: 3;
  }
  @media (max-width: 410px) {
    .chart-dock > span:not(.sr-only) {
      padding-inline: 3px !important;
    }
    .wind svg {
      width: 32px;
    }
    b {
      font-size: 18px;
    }
    strong {
      font-size: 14px;
    }
  }
  @media (max-width: 430px) {
    .chart-dock > span:not(.sr-only) {
      padding: 0 1.2vw;
    }
    .wind svg {
      width: 36px;
    }
  }
  @media (max-width: 379px) {
    .wind svg {
      display: none;
    }
  }
  @media (max-width: 360px) {
    .chart-dock > span:not(.sr-only) {
      padding: 0 4px;
    }
    small,
    .chart-dock {
      font-size: 11px;
    }
    strong {
      font-size: 13px;
    }
  }
  @media (max-height: 500px) {
    .chart-dock {
      padding: 3px;
      min-height: 44px;
    }
    .chart-dock > span:not(.sr-only) {
      font-size: 11px;
      display: flex;
      align-items: baseline;
      gap: 4px;
    }
    b {
      font-size: 18px;
    }
    small {
      display: inline;
    }
    .wind svg {
      width: 32px;
    }
  }
</style>
