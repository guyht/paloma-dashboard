<script lang="ts">
  import { formatReading } from './telemetry';
  let {
    speed,
    course,
    depth,
    wind,
    direction,
  }: {
    speed?: number;
    course?: number;
    depth?: number;
    wind?: number;
    direction?: number;
  } = $props();
</script>

<div class="underway" role="group" aria-label="Live navigation">
  {#each [['SOG', speed, 'kn'], ['COG', course, '°T'], ['Depth', depth, 'm'], ['True wind', wind, 'kn']] as const as [name, value, unit]}
    <div>
      <small>{name}</small>
      <b>{formatReading(value, unit)}</b><span>{unit}</span>
      {#if name === 'True wind' && direction !== undefined}
        <svg
          viewBox="0 0 24 24"
          role="img"
          aria-label={'Wind from ' +
            formatReading(direction, '°T') +
            ' degrees true'}
        >
          <circle
            cx="12"
            cy="12"
            r="11"
            stroke="currentColor"
            fill="none"
            opacity=".5"
          />
          <path
            d="M12 2L16 16L12 13L8 16Z"
            transform={'rotate(' + (direction * 180) / Math.PI + ' 12 12)'}
            fill="currentColor"
          />
        </svg>
        <span>{formatReading(direction, '°T')}°T</span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .underway {
    display: flex;
    flex: 1;
    max-width: 640px;
  }
  .underway div {
    flex: 1;
    white-space: nowrap;
    border-left: 1px solid #ffffff21;
    padding-inline: clamp(6px, 1vw, 18px);
  }
  b {
    font-size: clamp(16px, 1.65vw, 24px);
  }
  span {
    font: 11px var(--font-mono);
    color: #b9cccc;
    margin-left: 2px;
  }
  svg {
    width: 23px;
    vertical-align: middle;
    color: #73decf;
    margin-left: 5px;
  }
  @media (max-width: 1000px) {
    .underway {
      order: -1;
      flex-basis: 100%;
      max-width: none;
    }
    .underway div:first-child {
      border: 0;
    }
    .underway div {
      padding-inline: 4px;
    }
    span {
      font-size: 10px;
    }
    svg {
      width: 18px;
      margin-left: 2px;
    }
  }
</style>
