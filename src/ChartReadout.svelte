<script lang="ts">
  import {
    ChevronRight,
    Flag,
    X,
    Crosshair,
    TriangleAlert,
    Waves,
    MapPin,
    ArrowLeft,
  } from '@lucide/svelte';
  import type { Map as Chart } from 'maplibre-gl';
  import { formatPosition, formatLegDistance } from './navigation';
  import { leg } from './routes.svelte';
  import type { ChartPick } from './chart-details';
  import type { RouteChoice } from './chart-session.svelte';
  let {
    map,
    route,
    pick,
    close,
    open,
    raster,
  }: {
    map: Chart;
    route?: RouteChoice;
    pick?: ChartPick;
    close: () => void;
    open: () => void;
    raster: boolean;
  } = $props();
  let expanded = $state(false);
  let x = $state(0),
    y = $state(0);
  $effect(() => {
    const chart = map,
      point = pick?.point;
    if (!point) return;
    function project() {
      if (!point) return;
      const p = chart.project([
        point[0] + 360 * Math.round((chart.getCenter().lng - point[0]) / 360),
        point[1],
      ]);
      x = p.x;
      y = p.y;
    }
    project();
    chart.on('move', project);
    return () => {
      chart.off('move', project);
    };
  });
  const first = $derived(pick?.items[0]);
  const depth = $derived(pick?.items.find((i) => i.depth));
  const length = $derived(
    route?.points.reduce(
      (total, p, i, points) => total + (i ? leg(points[i - 1], p).nm : 0),
      0,
    ) ?? 0,
  );
  const distance = (m: number) =>
    m < 1000 ? Math.max(1, Math.round(m)) + ' m' : formatLegDistance(m / 1852);
  function back() {
    if (expanded) expanded = false;
    else close();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) back();
  }}
/>
{#if pick}
  <div
    aria-hidden="true"
    class="locator"
    style:left={x + 'px'}
    style:top={y + 'px'}
    class:precise={pick.radius < 13}
    style:width={Math.max(20, 2 * pick.radius) + 'px'}
  >
    <Crosshair size={18} />
  </div>
{/if}
{#if pick && expanded}
  <section class="chart-report" aria-label="Chart details">
    <header>
      <button aria-label="Back to chart" onclick={back}>
        <ArrowLeft size={21} />
      </button>
      <div><b>Chart details</b><small>{formatPosition(pick.point)}</small></div>
      <button aria-label="Close chart details" onclick={close}>
        <X size={19} />
      </button>
    </header>
    <div class="results">
      <h3>
        {pick.items.length}
        {pick.items.length === 1 ? 'feature' : 'features'} within {distance(
          pick.metres,
        )}
      </h3>
      {#each pick.items as item}
        <article>
          {#if item.hazard}<TriangleAlert
              color="#d16a22"
              size={19}
            />{:else if item.depth}<Waves size={19} />{:else}<MapPin
              size={18}
            />{/if}
          <div>
            <strong>{item.title}</strong>
            {#if item.description}<p>{item.description}</p>{/if}
            <small>{item.source}</small>
          </div>
          <span>
            {item.distance === 0 ? 'At tap' : distance(item.distance)}
          </span>
        </article>
      {/each}
      {#if pick.loading}<p>Reading local chart…</p>{:else if pick.incomplete}<p>
          Some local chart details could not be loaded.
        </p>{/if}
      {#if !depth && !pick.loading}<p>
          No charted depth returned at this scale.
        </p>{/if}
      {#if raster}<p>
          Raster charts are images. Their printed depths and symbols cannot be
          queried. Enable a vector layer in Chart layers for more detail.
        </p>{/if}
      <p>
        Only loaded chart features are listed. Nearby soundings and contours are
        separate from depth at the tap. Chartforge is experimental. Not for
        navigation.
      </p>
    </div>
  </section>
{:else}
  <div
    class="pick-bar"
    data-loading={pick?.loading}
    role="group"
    aria-label={route ? 'Selected route' : 'Chart selection'}
  >
    <button
      class="summary"
      aria-label={route ? 'Open route ' + route.name : 'Show chart details'}
      onclick={() => (route ? open() : (expanded = true))}
    >
      {#if route}
        <Flag size={19} />
        <div>
          <b>{route.name}</b><small>
            {formatLegDistance(length)} · {route.points.length} points
          </small>
        </div>
      {:else if pick}
        {#if first?.hazard}<TriangleAlert
            size={20}
            color="#f8c363"
          />{:else}<Crosshair size={19} />{/if}
        <div>
          <b>
            {first?.hazard
              ? first.title
              : pick.loading
                ? 'Reading local chart…'
                : depth
                  ? depth.title
                  : (first?.title ?? 'No vector features')}
          </b>
          <small>
            {#if pick.incomplete}Local detail incomplete · Tap for details{:else if first}{pick
                .items.length} within {distance(pick.metres)}{#if first.hazard}
                · {first.distance === 0
                  ? 'At tap'
                  : distance(first.distance) +
                    ' away'}{:else if depth && depth.distance > 0}
                · {distance(depth.distance)} away{/if}
            {:else}{formatPosition(pick.point)}{/if}
          </small>
        </div>
      {/if}
      <ChevronRight size={17} />
    </button>
    <button
      class="dismiss"
      aria-label={route ? 'Hide route' : 'Dismiss chart selection'}
      onclick={close}
    >
      <X size={18} />
    </button>
  </div>
{/if}

<style>
  .locator {
    position: absolute;
    pointer-events: none;
    z-index: 3;
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    border: 2px solid #075da8;
    box-shadow:
      0 0 0 1.5px white,
      inset 0 0 0 1.5px white;
    color: #075da8;
    background: #7edbff21;
  }
  .locator :global(svg) {
    filter: drop-shadow(0 0 1px white);
  }
  .locator.precise {
    border: none;
    box-shadow: none;
    background: none;
  }
  .pick-bar,
  header {
    display: flex;
    align-items: center;
    background: var(--ink);
    color: white;
    gap: 3px;
  }
  .pick-bar {
    position: absolute;
    z-index: 6;
    bottom: 8px;
    left: 8px;
    width: min(358px, calc(100% - 70px));
    height: min(62px, 18dvh);
    border-radius: 12px;
    box-shadow: var(--lift);
    overflow: hidden;
  }
  button {
    background: transparent;
    color: inherit;
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    min-width: 44px;
    min-height: 44px;
  }
  .summary {
    flex: 1;
    min-width: 0;
    height: 100%;
    gap: 9px;
    text-align: left;
    padding: 0 6px 0 12px;
    color: #a5deff;
  }
  .summary div,
  header div {
    min-width: 0;
    flex: 1;
  }
  b,
  small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  b {
    color: white;
    font-size: 14px;
  }
  small {
    color: #bdd9ed;
    margin-top: 3px;
    font-size: 11px;
  }
  .dismiss {
    border-left: 1px solid #ffffff35;
  }
  .chart-report {
    position: absolute;
    inset: 0;
    z-index: 14;
    background: var(--deck);
    color: var(--text);
    display: flex;
    flex-direction: column;
  }
  header {
    padding: 5px;
  }
  .results {
    overflow: auto;
    overscroll-behavior: contain;
    padding: 12px;
    flex: 1;
  }
  h3 {
    font-size: 13px;
    margin: 3px 0 10px;
  }
  article {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: start;
    gap: 10px;
    background: var(--paper);
    padding: 13px 10px;
    border-bottom: 1px solid var(--line);
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  article small,
  article span,
  p {
    font-size: 12px;
    color: var(--muted);
    line-height: 1.5;
  }
  article p {
    margin: 3px 0;
  }
  @media (max-height: 340px) {
    .pick-bar small {
      margin: 0;
    }
    .pick-bar b {
      font-size: 12px;
    }
  }
</style>
