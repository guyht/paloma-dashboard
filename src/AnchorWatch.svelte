<script lang="ts">
  import { onMount } from 'svelte';
  import InstrumentTrend from './InstrumentTrend.svelte';
  import { observeSwing, type SwingHistory } from './anchor-swing';
  import { appendWatchFix, observedDrift, type WatchFix } from './anchor-motion';
  import { trendPath } from './instrument-trends';
  import type { Point } from './traffic';
  import { formatPosition, formatTrueBearing } from './navigation';
  import { Anchor, Bell } from '@lucide/svelte';
  import { commandWatch, readWatch, type Watch } from './anchor';
  let {
    active,
    fix,
    lastFix,
    vessel,
    satellites,
    depth,
    connected,
    now,
    onwatch,
  }: {
    active: boolean;
    fix: boolean;
    lastFix?: { position: Point; time: number };
    vessel: string;
    satellites?: number;
    depth?: number;
    connected: boolean;
    now: number;
    onwatch: (watch: Watch | null, outsideBy: number | undefined, swing: SwingHistory) => void;
  } = $props();
  let watch = $state<Watch | null>(null),
    available = $state(false),
    busy = $state(false),
    message = $state(''),
    radius = $state(45);
  let editing = $state(false),
    ack = $state(''),
    confirmRaise = $state(false);
  let watchRegion = $state<HTMLElement>();
  export function focusWatch() {
    watchRegion?.focus();
  }
  const historyWindow = 2 * 60 * 60 * 1000;
  let observedPeak = $state<number>();
  let driftFixes = $state.raw<WatchFix[]>([]);
  let watchVessel = $state('');
  let swingHistory = $state.raw<SwingHistory>(new Map());
  const drift = $derived(
    available && connected && fix && vessel === watchVessel ? observedDrift(driftFixes, now) : undefined,
  );
  let historyOpen = $state(false);
  let distanceSamples = $state.raw<{ time: number; value: number | null }[]>([]);
  const distanceLine = $derived.by(() => {
    if (!active || !historyOpen || !distanceSamples.length) return '';
    const duration = Math.min(historyWindow, Math.max(1, now - distanceSamples[0].time));
    return trendPath('navigation.anchor.currentRadius', distanceSamples, now, duration);
  });

  function recordDistance(time: number, value: number | null) {
    const last = distanceSamples.at(-1);
    if (last && (time <= last.time || (last.value === null && value === null))) return;
    distanceSamples = [...distanceSamples.filter(sample => time - sample.time <= historyWindow), { time, value }];
  }
  let revision = 0;
  const controller = new AbortController();
  function currentReading(time: number, now: number) {
    const age = now - time;
    return age >= -2000 && age < 10000;
  }
  const knownDistance = $derived(
    available && connected && fix && watch && currentReading(watch.distanceTime, now)
      ? watch.distance
      : undefined,
  );
  const bearing = $derived(watch?.bearingToAnchor);
  const trueBearing = $derived(
    available && connected && fix && bearing && currentReading(bearing.time, now)
      ? formatTrueBearing(bearing.degrees)
      : '—',
  );
  const ageMinutes = $derived(
    available && connected && watch ? Math.floor((now - Date.parse(watch.droppedAt)) / 60000) : NaN,
  );
  const boundaryMargin = $derived(
    knownDistance !== undefined && watch?.radius !== undefined
      ? watch.radius - knownDistance
      : undefined,
  );
  const outside = $derived(boundaryMargin !== undefined && boundaryMargin < 0);
  const nearBoundary = $derived(
    !outside && knownDistance !== undefined && watch?.radius !== undefined &&
      knownDistance >= watch.radius * 0.8,
  );
  const blindDelay = 45000;
  let positionLostSince = $state<number>();
  let watchDataLostSince = $state<number>();
  $effect(() => {
    if (!watch || fix) positionLostSince = undefined;
    else positionLostSince ??= now;
    if (!watch || (available && (!fix || knownDistance !== undefined))) watchDataLostSince = undefined;
    else watchDataLostSince ??= now;
  });
  const blindReason = $derived.by(() => {
    if (!watch) return;
    if (!connected) return 'Signal K disconnected';
    if (!fix && now - (lastFix?.time ?? positionLostSince ?? now) >= blindDelay) return 'No position';
    if (watchDataLostSince !== undefined && now - watchDataLostSince >= blindDelay)
      return 'Watch data unavailable';
  });
  const status = $derived.by(() => {
    if (blindReason) return 'Watch blind · ' + blindReason;
    if (!available || !connected) return 'Watch status unavailable';
    if (!watch) return 'Anchor watch off';
    if (!fix) return 'No position';
    if (watch.alert) return watch.alert;
    if (outside) return 'Outside watch radius';
    if (nearBoundary) return 'Near watch boundary';
    return knownDistance === undefined ? 'Watch armed · distance unavailable' : 'Watch armed';
  });
  $effect(() => {
    onwatch(
      watch,
      boundaryMargin !== undefined && boundaryMargin < 0 ? -boundaryMargin : undefined,
      swingHistory,
    );
  });
  const incident = $derived(
    watch && (blindReason || watch.alert || outside)
      ? watch.id + (blindReason ? ' blind: ' + blindReason : watch.alert ? ' alarm' : ' outside')
      : '',
  );
  $effect(() => {
    if (ack && ack !== incident) ack = '';
  });
  function sameAnchor(a: Watch | null, b: Watch | null) {
    return a?.id === b?.id && a?.droppedAt === b?.droppedAt &&
      a?.position[0] === b?.position[0] && a?.position[1] === b?.position[1];
  }
  async function refresh() {
    const current = ++revision;
    try {
      const next = await readWatch(
        AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]),
      );
      if (current !== revision || controller.signal.aborted) return;
      const anchorChanged = !sameAnchor(next, watch);
      if (anchorChanged || next?.radius !== watch?.radius) {
        const pending = editing || confirmRaise;
        editing = false;
        confirmRaise = false;
        radius = next?.radius ?? watch?.radius ?? 45;
        message = pending && !busy ? 'Watch changed · review the current watch' : '';
      }
      if (anchorChanged) {
        observedPeak = undefined;
        distanceSamples = [];
        positionLostSince = undefined;
        watchDataLostSince = undefined;
      }
      const receivedAt = Date.now();
      if (anchorChanged || vessel !== watchVessel) {
        driftFixes = [];
        watchVessel = vessel;
        swingHistory = new Map();
      }
      if (next && connected && fix && lastFix && currentReading(lastFix.time, receivedAt)) {
        driftFixes = appendWatchFix(driftFixes, lastFix);
        const droppedAt = Date.parse(next.droppedAt);
        if (!Number.isFinite(droppedAt) || lastFix.time >= droppedAt) {
          swingHistory = observeSwing(swingHistory, next.position, lastFix.position);
        }
      } else {
        driftFixes = [];
      }
      if (connected && fix && next?.distance !== undefined && currentReading(next.distanceTime, receivedAt)) {
        observedPeak = Math.max(observedPeak ?? 0, next.distance);
        recordDistance(next.distanceTime, next.distance);
      } else {
        recordDistance(receivedAt, null);
      }
      watch = next;
      available = true;
    } catch {
      if (current === revision && !controller.signal.aborted) {
        available = false;
        driftFixes = [];
        recordDistance(Date.now(), null);
      }
    }
  }
  onMount(() => {
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refresh();
      if (!controller.signal.aborted) timer = setTimeout(poll, 2000);
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
  async function command(action: Parameters<typeof commandWatch>[0]) {
    if (busy || !available || !connected) return;
    const expected = watch;
    const requestedRadius = radius;
    busy = true;
    message = '';
    try {
      const current = await readWatch(AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]));
      if (controller.signal.aborted) return;
      if (!sameAnchor(expected, current) || current?.radius !== expected?.radius) {
        await refresh();
        editing = false;
        confirmRaise = false;
        message = 'Watch changed · review the current watch';
        return;
      }
      await commandWatch(action, requestedRadius);
      await refresh();
      const confirmed =
        available &&
        (action === 'raiseAnchor' ? !watch : watch?.radius === requestedRadius);
      message = confirmed
        ? 'Watch updated'
        : 'Command received · check watch status';
      editing = false;
      confirmRaise = false;
    } catch (error) {
      message =
        error instanceof Error ? error.message : 'Command result unknown';
      await refresh();
    } finally {
      busy = false;
    }
  }
</script>

{#if active || watch}
  <section
    bind:this={watchRegion}
    tabindex="-1"
    class="watch-band"
    class:near-boundary={nearBoundary && !incident}
    class:alarm={!!incident}
    class:blind={!!blindReason}
    class:missing-fix={available && connected && !!watch && !fix}
    aria-label="Anchor watch"
  >
    <div class="watch-title" role={blindReason ? 'alert' : undefined}>
      <Anchor size={20} /><strong>{status}</strong>
    </div>
    {#if watch}
      <div>
        <small>WATCH AGE</small>
        <b>{Number.isFinite(ageMinutes) && ageMinutes >= 0
          ? Math.floor(ageMinutes / 60) + ' h ' + (ageMinutes % 60) + ' min'
          : '—'}</b>
      </div>
      <div>
        <small>FROM ANCHOR</small><b>{knownDistance?.toFixed(1) ?? '—'} m</b>
      </div>
      <div>
        <small>PEAK SEEN HERE</small><b>{observedPeak?.toFixed(1) ?? '—'} m</b>
      </div>
      <div>
        <small>BEARING TO ANCHOR</small><b>{trueBearing}</b>
      </div>
      <div title="Net GPS movement over ten minutes">
        <small>DRIFT · 10 MIN</small><b>{drift === undefined ? '—' : drift.toFixed(1) + ' kn'}</b>
      </div>
      <div>
        <small>{watch.radius !== undefined ? 'WATCH RADIUS' : 'WATCH ZONE'}</small><b>
          {watch.radius ?? watch.customBoundary?.name ?? 'Custom zone'}{watch.radius ? ' m' : ''}
        </b>
      </div>
      {#if watch.radius !== undefined}
        <div>
          <small>{outside ? 'OUTSIDE BY' : 'TO BOUNDARY'}</small>
          <b>{boundaryMargin === undefined ? '—' : Math.abs(boundaryMargin).toFixed(1)} m</b>
        </div>
        <div>
          <small>SWING USED</small>
          <b>{knownDistance === undefined ? '—' : Math.round((knownDistance / watch.radius) * 100) + '%'}</b>
        </div>
      {/if}
      <div>
        <small>DEPTH BELOW KEEL</small><b>{depth === undefined ? '—' : depth.toFixed(1) + ' m'}</b>
      </div>
      {#if active}
        <details class="watch-distance-history" bind:open={historyOpen}>
          <summary>Distance history</summary>
          {#if distanceLine}
            <InstrumentTrend line={distanceLine} label="Distance from anchor over the last two hours" />
            <small>THIS DASHBOARD · UP TO 2 H</small>
          {:else}
            <small>Waiting for distance readings</small>
          {/if}
        </details>
      {/if}
      {#if !fix}
        <details class="watch-gps">
          <summary>Check GPS</summary>
          <p>Signal K · {connected ? 'Connected' : 'Disconnected'}</p>
          <p>Last valid position · {lastFix ? formatPosition(lastFix.position) : 'Unavailable'}</p>
          {#if lastFix}<p>Fix age · {Math.max(0, Math.floor((now - lastFix.time) / 1000))} s</p>{/if}
          <p>Satellites · {satellites ?? 'Unavailable'}</p>
        </details>
      {/if}
      {#if incident}<button
          disabled={ack === incident}
          onclick={() => (ack = incident)}
        >
          <Bell size={16} />{ack === incident
            ? 'Acknowledged here'
            : 'Acknowledge here'}
        </button>{/if}
    {/if}
    {#if active}
      <form
        onsubmit={(event) => {
          event.preventDefault();
          if (fix && (!watch || editing)) command(watch ? 'setZone' : 'dropAnchor');
        }}
      >
        {#if !watch || editing}
          <label>
            Radius (m)<input
              type="number"
              min="1"
              max="10000"
              required
              disabled={busy}
              bind:value={radius}
            />
          </label>
          <button disabled={busy || !available || !connected || !fix}>
            {watch ? 'Save radius' : 'Arm watch'}
          </button>
        {:else if !confirmRaise}
          {#if watch.radius}<button
              type="button"
              disabled={busy || !available || !connected}
              onclick={() => (editing = true)}
            >
              Edit radius
            </button>{/if}
          <button
            type="button"
            disabled={busy || !available || !connected}
            onclick={() => (confirmRaise = true)}
          >
            Disarm
          </button>
        {/if}
        {#if confirmRaise}<button
            type="button"
            disabled={busy || !available || !connected}
            onclick={() => command('raiseAnchor')}
          >
            Confirm disarm
          </button>{/if}
        {#if editing || confirmRaise}<button
            type="button"
            disabled={busy}
            onclick={() => {
              if (editing && watch?.radius) radius = watch.radius;
              editing = false;
              confirmRaise = false;
            }}
          >
            Cancel
          </button>{/if}
      </form>
      {#if message}<span role="status">{message}</span>{/if}
    {/if}
  </section>
{/if}
