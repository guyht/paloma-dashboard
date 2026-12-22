<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Anchor } from '@lucide/svelte';
  import InstrumentTrend from './InstrumentTrend.svelte';
  import { observeSwing, swingCoverage, type SwingHistory } from './anchor-swing';
  import { appendWatchFix, observedDrift, type WatchFix } from './anchor-motion';
  import { trendPath } from './instrument-trends';
  import type { Point } from './traffic';
  import { formatPosition, formatTrueBearing } from './navigation';
  import { readWatch, type Watch } from './anchor';
  import { formatReading, type Sample } from './telemetry';

  let {
    fix,
    lastFix,
    vessel,
    depth,
    trueWind,
    connected,
    now,
    onwatch,
  }: {
    fix: boolean;
    lastFix?: { position: Point; time: number };
    vessel: string;
    depth?: number;
    trueWind?: Sample;
    connected: boolean;
    now: number;
    onwatch: (watch: Watch | null, outsideBy: number | undefined, swing: SwingHistory, critical: boolean) => void;
  } = $props();
  let watch = $state<Watch | null>(null);
  let available = $state(false);

  const historyWindow = 2 * 60 * 60 * 1000;
  let observedPeak = $state<number>();
  let peakWind = $state<number>();
  let driftFixes = $state.raw<WatchFix[]>([]);
  let watchVessel = $state('');
  let swingHistory = $state.raw<SwingHistory>(new Map());
  const drift = $derived(
    available && connected && fix && vessel === watchVessel ? observedDrift(driftFixes, now) : undefined,
  );
  let historyOpen = $state(false);
  let distanceSamples = $state.raw<{ time: number; value: number | null }[]>([]);
  const distanceLine = $derived.by(() => {
    if (!historyOpen || !distanceSamples.length) return '';
    const duration = Math.min(historyWindow, Math.max(1, now - distanceSamples[0].time));
    return trendPath('navigation.anchor.currentRadius', distanceSamples, now, duration);
  });

  function recordDistance(time: number, value: number | null) {
    const last = distanceSamples.at(-1);
    if (last && (time <= last.time || (last.value === null && value === null))) return;
    distanceSamples = [...distanceSamples.filter(sample => time - sample.time <= historyWindow), { time, value }];
  }
  function currentReading(time: number, now: number) {
    const age = now - time;
    return age >= -2000 && age < 10000;
  }
  const knownDistance = $derived(
    available && connected && fix && watch && currentReading(watch.distanceTime, now)
      ? watch.distance
      : undefined,
  );
  const droppedAt = $derived(watch ? Date.parse(watch.droppedAt) : NaN);
  $effect(() => {
    const value = trueWind?.value;
    if (!Number.isFinite(droppedAt) || !connected || vessel !== watchVessel || !trueWind ||
      !currentReading(trueWind.time, now) || trueWind.time < droppedAt ||
      typeof value !== 'number' || !Number.isFinite(value) || value < 0) return;
    peakWind = Math.max(untrack(() => peakWind ?? 0), value);
  });
  const coveredSwing = $derived(swingCoverage(swingHistory));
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
  const danger = $derived(outside || watch?.alertLevel === 'alarm' || watch?.alertLevel === 'emergency');
  const nearBoundary = $derived(
    !outside && knownDistance !== undefined && watch?.radius !== undefined &&
      knownDistance >= watch.radius * 0.8,
  );
  const driftAdvisory = $derived(drift !== undefined && drift > 0.3);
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
    if (danger) return 'Anchor alarm';
    if (watch.alertLevel) return 'Anchor advisory';
    if (nearBoundary) return 'Near watch boundary';
    if (driftAdvisory) return 'Drift above 0.3 kn';
    return knownDistance === undefined ? 'Watch armed · distance unavailable' : 'Watch armed';
  });
  $effect(() => {
    onwatch(
      watch,
      boundaryMargin !== undefined && boundaryMargin < 0 ? -boundaryMargin : undefined,
      swingHistory,
      danger || Boolean(blindReason),
    );
  });

  function sameAnchor(a: Watch | null, b: Watch | null) {
    return a?.id === b?.id && a?.droppedAt === b?.droppedAt &&
      a?.position[0] === b?.position[0] && a?.position[1] === b?.position[1];
  }
  async function refresh(signal: AbortSignal) {
    try {
      const next = await readWatch(AbortSignal.any([signal, AbortSignal.timeout(4500)]));
      if (signal.aborted) return;
      const anchorChanged = !sameAnchor(next, watch);
      if (anchorChanged) {
        positionLostSince = undefined;
        watchDataLostSince = undefined;
      }
      if (anchorChanged || vessel !== watchVessel) {
        observedPeak = undefined;
        distanceSamples = [];
        driftFixes = [];
        peakWind = undefined;
        watchVessel = vessel;
        swingHistory = new Map();
      }
      if (!next) historyOpen = false;
      const receivedAt = Date.now();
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
      } else if (next) {
        recordDistance(receivedAt, null);
      }
      watch = next;
      available = true;
    } catch {
      // Only a successful poll can clear a watch. A failed read may become a blind watch.
      if (signal.aborted) return;
      available = false;
      driftFixes = [];
      if (watch) recordDistance(Date.now(), null);
    }
  }
  onMount(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refresh(controller.signal);
      if (!controller.signal.aborted) timer = setTimeout(poll, 2000);
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
</script>

<section
  class="watch-band {watch ? '' : 'watch-idle py-1! text-xs!'}"
  class:near-boundary={(nearBoundary || driftAdvisory || !!watch?.alertLevel) && !danger && !blindReason}
  class:alarm={danger || !!blindReason}
  class:blind={!!blindReason}
  class:missing-fix={available && connected && !!watch && !fix}
  aria-label="Anchor watch"
>
  <div class="watch-title" role={blindReason || danger ? 'alert' : undefined}>
    <Anchor size={watch ? 20 : 16} /><strong aria-label={status}>{status==='Anchor watch off' ? 'Watch off' : status==='Watch status unavailable' ? 'Watch unknown' : status}</strong>
  </div>
  {#if watch}
    <div>
      <small>FROM ANCHOR</small><b>{knownDistance?.toFixed(1) ?? '—'} m</b>
    </div>
    {#if watch.radius !== undefined}
      <div>
        <small>WATCH RADIUS</small><b>{watch.radius} m</b>
      </div>
      <div>
        <small>{outside ? 'OUTSIDE BY' : 'TO BOUNDARY'}</small>
        <b>{boundaryMargin === undefined ? '—' : Math.abs(boundaryMargin).toFixed(1)} m</b>
      </div>
    {:else}
      <div>
        <small>WATCH ZONE</small><b>{watch.customBoundary?.name ?? 'Custom zone'}</b>
      </div>
    {/if}
    <details class="watch-distance-history" name="anchor-details" bind:open={historyOpen}>
      <summary>Distance history</summary>
      <div class="watch-settings-panel watch-history-panel">
        <dl class="watch-summary">
          <div><dt>WATCH AGE</dt><dd>{Number.isFinite(ageMinutes) && ageMinutes >= 0
            ? Math.floor(ageMinutes / 60) + ' h ' + (ageMinutes % 60) + ' min'
            : '—'}</dd></div>
          <div><dt>Dropped</dt><dd>{Number.isFinite(droppedAt)
            ? new Date(droppedAt).toISOString().slice(11, 16) + ' UTC'
            : '—'}</dd></div>
          <div><dt>PEAK SEEN HERE</dt><dd>{observedPeak?.toFixed(1) ?? '—'} m</dd></div>
          <div><dt>BEARING TO ANCHOR</dt><dd>{trueBearing}</dd></div>
          <div title="Net GPS movement over ten minutes"><dt>DRIFT · 10 MIN</dt><dd><b>{drift === undefined ? '—' : drift.toFixed(1) + ' kn'}</b></dd></div>
          <div><dt>DEPTH BELOW KEEL</dt><dd>{depth === undefined ? '—' : depth.toFixed(1) + ' m'}</dd></div>
          {#if watch.radius !== undefined}
            <div><dt>SWING USED</dt><dd>{knownDistance === undefined ? '—' : Math.round((knownDistance / watch.radius) * 100) + '%'}</dd></div>
          {/if}
          <div title="Combined coverage of observed 10-degree sectors"><dt>Swing coverage</dt><dd>{coveredSwing === undefined ? '—' : coveredSwing + '°'}</dd></div>
          <div><dt>Peak true wind seen here</dt><dd>{peakWind === undefined ? '—' : formatReading(peakWind, 'kn') + ' kn'}</dd></div>
        </dl>
        {#if distanceLine}
          <InstrumentTrend line={distanceLine} label="Distance from anchor over the last two hours" />
          <small>THIS DASHBOARD · UP TO 2 H</small>
        {:else}
          <small>Waiting for distance readings</small>
        {/if}
      </div>
    </details>
    {#if !fix}
      <details class="watch-gps" name="anchor-details">
        <summary>Check GPS</summary>
        <div class="watch-settings-panel">
          <p>Signal K · {connected ? 'Connected' : 'Disconnected'}</p>
          <p>Last valid position · {lastFix ? formatPosition(lastFix.position) : 'Unavailable'}</p>
          {#if lastFix}<p>Fix age · {Math.max(0, Math.floor((now - lastFix.time) / 1000))} s</p>{/if}
        </div>
      </details>
    {/if}
  {/if}
</section>
