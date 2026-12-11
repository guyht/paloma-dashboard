<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import InstrumentTrend from './InstrumentTrend.svelte';
  import AnchorScope from './AnchorScope.svelte';
  import AnchorForecast from './AnchorForecast.svelte';
  import ArmWatchButton from './ArmWatchButton.svelte';
  import { observeSwing, swingCoverage, type SwingHistory } from './anchor-swing';
  import { playWatchTone, type WatchTone } from './alarm-sound';
  import { BrowserAudio } from './browser-audio.svelte';
  import { requestAnchorDeviceAlerts, showAnchorDeviceAlert, type AnchorDeviceAlerts } from './anchor-device-alert';
  import { appendWatchFix, observedDrift, type WatchFix } from './anchor-motion';
  import { trendPath } from './instrument-trends';
  import type { Point } from './traffic';
  import { formatPosition, formatTrueBearing } from './navigation';
  import { Anchor, Bell } from '@lucide/svelte';
  import { commandWatch, readWatch, type Watch } from './anchor';
  import { formatReading, type Sample } from './telemetry';
  let {
    active,
    fix,
    lastFix,
    vessel,
    satellites,
    depth,
    trueWind,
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
    trueWind?: Sample;
    connected: boolean;
    now: number;
    onwatch: (watch: Watch | null, outsideBy: number | undefined, swing: SwingHistory, critical: boolean) => void;
  } = $props();
  let watch = $state<Watch | null>(null),
    available = $state(false),
    busy = $state(false),
    message = $state(''),
    radius = $state(45);
  let editing = $state(false),
    ack = $state(''),
    acknowledgedUntil = $state(0),
    confirmRaise = $state(false);
  let watchRegion = $state<HTMLElement>();
  const audio = new BrowserAudio();
  let deviceAlerts = $state.raw<AnchorDeviceAlerts>();
  let requestingAlerts = $state(false);
  let deviceAlertsUnavailable = $state(false);

  async function toggleDeviceAlerts() {
    if (deviceAlerts) {
      deviceAlerts = undefined;
      return;
    }
    requestingAlerts = true;
    try {
      const channels = await requestAnchorDeviceAlerts();
      if (controller.signal.aborted) return;
      deviceAlertsUnavailable = !channels.notifications && !channels.vibration;
      if (!deviceAlertsUnavailable) deviceAlerts = channels;
    } finally {
      requestingAlerts = false;
    }
  }

  export function focusWatch() {
    watchRegion?.focus();
  }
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
  const incident = $derived.by(() => {
    if (!watch) return '';
    const kind = blindReason ? 'blind: ' + blindReason : danger ? 'boundary' : watch.alertLevel;
    return kind ? watch.id + ' ' + kind : '';
  });
  $effect(() => {
    if (ack && ack !== incident) ack = '';
  });
  const acknowledged = $derived(!!incident && ack === incident && now < acknowledgedUntil);
  const tone = $derived.by((): WatchTone | undefined => {
    if (!watch || acknowledged) return;
    if (blindReason) return 'blind';
    if (danger) return 'dragging';
    if (nearBoundary || driftAdvisory) return 'advisory';
  });
  $effect(() => {
    const context = audio.context;
    const sound = tone;
    if (!context || !audio.running || !sound) return;
    const started = performance.now();
    let stop = playWatchTone(context, sound, 0);
    const interval = sound === 'advisory' ? undefined : setInterval(() => {
      stop();
      stop = playWatchTone(context, sound, (performance.now() - started) / 1000);
    }, 2000);
    return () => {
      clearInterval(interval);
      stop();
    };
  });
  $effect(() => {
    if (!deviceAlerts || !incident || (tone !== 'dragging' && tone !== 'blind')) return;
    return showAnchorDeviceAlert(deviceAlerts, untrack(() => status), tone === 'blind');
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
        peakWind = undefined;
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
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !audio.running) void audio.resume();
    }, { signal: controller.signal });
    return () => {
      audio.disable();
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
      if (action === 'dropAnchor' && !fix) {
        message = 'Current GPS fix required to arm';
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
    class:near-boundary={(nearBoundary || driftAdvisory || !!watch?.alertLevel) && !danger && !blindReason}
    class:alarm={danger || !!blindReason}
    class:blind={!!blindReason}
    class:missing-fix={available && connected && !!watch && !fix}
    aria-label="Anchor watch"
  >
    <div class="watch-title" role={blindReason || danger ? 'alert' : undefined}>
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
      {#key watch.id}
        <AnchorForecast longitude={watch.position[0]} latitude={watch.position[1]} {active} {now} />
      {/key}
      {#if active}
        <details class="watch-distance-history" name="anchor-options" bind:open={historyOpen}>
          <summary>Distance history</summary>
          <div class="watch-settings-panel watch-history-panel">
            <dl class="watch-summary">
              <div><dt>Dropped</dt><dd>{Number.isFinite(droppedAt)
                ? new Date(droppedAt).toISOString().slice(11, 16) + ' UTC'
                : '—'}</dd></div>
              <div><dt>Peak true wind seen here</dt><dd>{peakWind === undefined ? '—' : formatReading(peakWind, 'kn') + ' kn'}</dd></div>
              <div title="Combined coverage of observed 10-degree sectors"><dt>Swing coverage</dt><dd>{coveredSwing === undefined ? '—' : coveredSwing + '°'}</dd></div>
            </dl>
            {#if distanceLine}
              <InstrumentTrend line={distanceLine} label="Distance from anchor over the last two hours" />
              <small>THIS DASHBOARD · UP TO 2 H</small>
            {:else}
              <small>Waiting for distance readings</small>
            {/if}
          </div>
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
          disabled={acknowledged}
          onclick={() => {
            ack = incident;
            acknowledgedUntil = Date.now() + 600000;
          }}
        >
          <Bell size={16} />{acknowledged
            ? 'Acknowledged here'
            : 'Acknowledge here'}
        </button>{/if}
    {/if}
    {#if active}
      <details class="watch-alerts" name="anchor-options">
        <summary>Browser alerts</summary>
        <div class="watch-settings-panel">
          <p>The watch provider runs the boat’s alarm. Browser alerts depend on this tab and device support.</p>
          <div class="watch-sound">
            <button type="button" aria-pressed={!!audio.context} onclick={audio.toggle}>
              {audio.context ? 'Disable sound' : 'Enable sound'}
            </button>
            <small role="status">{audio.running
              ? 'Sound enabled'
              : audio.context ? 'Sound paused' : audio.unavailable ? 'Sound unavailable' : 'Sound off'}</small>
          </div>
          <div class="watch-device-alerts">
            <button type="button" aria-pressed={!!deviceAlerts} disabled={requestingAlerts} onclick={toggleDeviceAlerts}>
              {deviceAlerts ? 'Disable device alerts' : 'Enable device alerts'}
            </button>
            <small role="status">{deviceAlerts
              ? deviceAlerts.notifications && deviceAlerts.vibration ? 'Notifications and vibration enabled'
                : deviceAlerts.notifications ? 'Notifications enabled' : 'Vibration enabled'
              : deviceAlertsUnavailable ? 'Device alerts unavailable' : 'Notifications and vibration off'}</small>
          </div>
        </div>
      </details>
      <AnchorScope onradius={available && connected && (!watch || watch.radius !== undefined)
        ? (estimate) => {
          radius = estimate;
          if (watch) {
            editing = true;
            confirmRaise = false;
          }
        }
        : undefined} />
      <form
        onsubmit={(event) => {
          event.preventDefault();
          if (fix && watch && editing) command('setZone');
        }}
      >
        {#if !watch || editing}
          <label>
            Radius (m)<input
              type="number"
              inputmode="numeric"
              min="1"
              max="10000"
              required
              disabled={busy}
              bind:value={radius}
            />
          </label>
          {#if watch}
            <button disabled={busy || !available || !connected || !fix}>Save radius</button>
          {:else}
            <ArmWatchButton
              disabled={busy || !available || !connected || !fix || !Number.isInteger(radius) || radius < 1 || radius > 10000}
              onarm={() => void command('dropAnchor')}
            />
          {/if}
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
