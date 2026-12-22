<script lang="ts">
  import { RotateCcw, Navigation2 } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import { formatLeg } from './navigation';
  import { leg } from './routes.svelte';

  let {
    session,
    fresh,
    speed,
  }: {
    session: ChartSession;
    fresh: boolean;
    speed?: number;
  } = $props();
  const points = $derived(session.preview ?? session.measurement);
  const measured = $derived(
    points.length === 2 ? leg(points[0], points[1]) : undefined,
  );
  const minutes = $derived(
    measured && speed && speed > 0.2
      ? Math.round((measured.nm * 1852) / speed / 60)
      : undefined,
  );

  const detail = $derived.by(() => {
    if (!measured || session.movingEndpoint) return '';
    const parts: string[] = [];
    if (measured.nm >= 0.01 && measured.nm < 1)
      parts.push(Math.round(measured.nm * 1852) + ' m');
    if (minutes !== undefined && minutes > 0) {
      parts.push(
        minutes >= 60
          ? Math.floor(minutes / 60) +
              ' h ' +
              String(minutes % 60).padStart(2, '0')
          : minutes + ' min',
      );
    }
    return parts.join(' · ');
  });

  function edit(which: 'start' | 'end') {
    session.movingEndpoint =
      session.movingEndpoint === which ? undefined : which;
  }
</script>

<div class="measure-result">
  <div class="summary">
    <strong role="status">
      {session.movingEndpoint
        ? 'Tap new ' + session.movingEndpoint + ' point'
        : measured
          ? formatLeg(measured)
          : points.length
            ? 'Tap end point'
            : 'Tap start point'}
    </strong>
    {#if session.fromBoat && !fresh}
      <small>Last fix</small>
    {:else if detail}
      <small>{detail}</small>
    {/if}
  </div>
  <div class="actions">
    {#if fresh || session.fromBoat}
      <button
        class="boat"
        aria-label="From boat"
        title="Start at the boat's live position"
        aria-pressed={session.fromBoat}
        onclick={() => {
          session.fromBoat = !session.fromBoat;
          session.movingEndpoint = undefined;
        }}
      >
        <Navigation2 size={16} />Boat
      </button>
    {/if}
    {#if measured}
      <button
        aria-label="Move start"
        title="Move start"
        aria-pressed={session.movingEndpoint === 'start'}
        onclick={() => edit('start')}
      >
        A
      </button>
      <button
        aria-label="Move end"
        title="Move end"
        aria-pressed={session.movingEndpoint === 'end'}
        onclick={() => edit('end')}
      >
        B
      </button>
    {/if}
    {#if points.length}
      <button
        aria-label="Reset"
        title="Reset"
        onclick={() => session.resetMeasure(true)}
      >
        <RotateCcw size={18} />
      </button>
    {/if}
    <button class="done" onclick={() => session.resetMeasure()}>Done</button>
  </div>
</div>

<style>
  .measure-result {
    position: absolute;
    z-index: 2;
    top: 8px;
    left: 8px;
    background: var(--ink);
    color: white;
    border-radius: 10px;
    padding: 5px;
    box-shadow: 0 3px 12px #10242b33;
    width: min(310px, calc(100% - 70px));
    font-size: 13px;
    box-sizing: border-box;
  }
  .summary,
  .actions,
  button {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .summary {
    justify-content: space-between;
    padding: 3px 5px 7px;
    font-family: var(--font-mono);
  }
  small {
    color: #b9d7da;
    text-align: right;
  }
  button {
    flex: 1;
    justify-content: center;
    min-width: 44px;
    padding: 0 6px;
    min-height: 44px;
    background: #264762;
    color: white;
    border: 1px solid #54717a;
    border-radius: 6px;
    font-weight: 600;
  }
  button[aria-pressed='true'] {
    background: #6ee1cd;
    color: #092321;
  }
  .done {
    background: white;
    color: #14272c;
  }
  .boat,
  .done {
    flex-grow: 2;
  }
  @container helm-chart (max-width: 359px) {
    button {
      min-width: 0;
      padding: 0 3px;
    }
    .boat :global(svg) {
      display: none;
    }
    .summary {
      font-size: 12px;
    }
  }
  @media(max-height:500px){
    .measure-result{display:flex;width:calc(100% - 70px);gap:8px;overflow:auto;max-height:19dvh;align-items:center}
    .summary{flex:auto;gap:10px;white-space:nowrap;padding:2px}
    .actions{flex:none}
  }
</style>
