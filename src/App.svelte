<script lang="ts">
  import { signalK } from './signal-k';
  import PanelHeading, { sheet } from './PanelHeading.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import ChartDock from './ChartDock.svelte';
  import { animatedField } from './wind-interpolation';
  import { forecastTip } from './forecast-schedule';
  import { initialForecast, warmForecast } from './forecast-warm';
  import { PanelRightClose, PanelRightOpen, Sailboat } from '@lucide/svelte';
  import LegStrip from './LegStrip.svelte';
  import { apparentAnglePath, crossTrackPaths } from './telemetry';
  import { appendTrends, appendSounding, minimumObservedDepth, type Sounding, type Trends } from './instrument-trends';
  import InstrumentRail from './InstrumentRail.svelte';
  import AnchorWatch from './AnchorWatch.svelte';
  import type { Watch } from './anchor';
  import type { SwingHistory } from './anchor-swing';
  import { RouteEditor, type RouteSnapMark } from './routes.svelte';
  import TimeAxis from './TimeAxis.svelte';
  import LightningOverlay from './LightningOverlay.svelte';
  import type { ObservationLayer } from './observations';
  import RadarAxis from './RadarAxis.svelte';
  import WeatherPanel from './WeatherPanel.svelte';
  import type { TideStation } from './tides';
  import TidePanel from './TidePanel.svelte';
  import PassagePanel from './PassagePanel.svelte';
  import { loadManifest, weatherDisplay, type Field, type Overlay } from './weather';
  import type { WeatherCoast } from './weather-coast';
  import HelmPages from './HelmPages.svelte';
  import { dockPages, type Destination, type PageName } from './helm-pages';
  import { Radar, History } from '@lucide/svelte';
  import BoatDashboard from './BoatDashboard.svelte';
  import HistoryPanel from './HistoryPanel.svelte';
  import { writeRecord, type RecordPoint } from './records';
  import { readCourse, type Course } from './course';
  import { ChartNotes } from './chart-notes.svelte';
  import type { ChartAction } from './ChartActions.svelte';
  import NotesPanel from './NotesPanel.svelte';
  import WaypointPanel from './WaypointPanel.svelte';
  import PlanPanel from './PlanPanel.svelte';
  import TrafficPanel from './TrafficPanel.svelte';
  import TrafficAlarm from './TrafficAlarm.svelte';
  import { applyTrafficLogEvent, loadTrafficLog, saveTrafficLogEvents, type TrafficLogEntry, type TrafficLogEvent } from './traffic-log';
  import WatchedTrafficAlarm from './WatchedTrafficAlarm.svelte';
  import { BrowserAudio } from './browser-audio.svelte';
  import { aisPositionState } from './ais-lifetime';
  import { readWatchedContacts, toggleWatchedContact, type WatchedContact } from './watched-traffic';
  import { defaultTrafficFilters, readTrafficFilters, type TrafficFilterSettings } from './traffic-filters';
  import { assessTrafficContacts, sortTrafficContacts, targetsFrom, TrafficMotion, TrafficAlertStability, trafficPresetNames, usesAnchoredRange, type Point, type TrafficContact, type TrafficOrder, type TrafficPreset } from './traffic';
  import SeaMap from './SeaMap.svelte';
  import {
    connect,
    coordinates,
    depthPath,
    positionPath,
    trackEstimate,
    type Samples,
  } from './telemetry';

  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  let vessel = $state(''),
    storageError = $state(false),
    replay = $state.raw<RecordPoint[]>([]),
    cursor = $state(-1);
  let lastFix = $state.raw<{ position: Point; time: number }>();
  let lastBin = '',
    recording = false;
  let night = $state(false);
  let tideSite = $state.raw<TideStation>();
  let weatherCoast = $state.raw<WeatherCoast>();
  let tideStation = $state<string>();
  let planningSpeed = $state(6);
  let page = $state<PageName>('Chart'),
    menu = $state(false),
    strikes = $state.raw<Point[]>([]),
    overlay = $state.raw<Overlay | null>(null),
    picked = $state<Point>();
  import { ChartSession } from './chart-session.svelte';
  const session = new ChartSession();
  const maps = $state<ReturnType<typeof SeaMap>[]>([]);
  const seaMap = $derived(maps[0]);
  let routing = $state(false);
  let routeOnChart = $state(false);
  let expanded = $state(false);
  const instruments = $derived(page === 'Boat');
  const phone = new MediaQuery('(max-width: 600px), (max-height: 500px) and (max-width: 960px)');
  const compactNav = new MediaQuery('(max-width: 880px)');
  let dashboard = $state(false);
  let restoreView: (()=>void) | undefined;
  let restoreSplit = false;
  let restoreExpanded = false;
  function rememberChart() {
    if (destination !== 'Chart' || restoreView) return;
    restoreView = seaMap?.saveView();
    restoreSplit = comparison;
    restoreExpanded = expanded;
  }
  function returnToChart() {
    const restore = restoreView;
    restoreView = undefined;
    if (!restore) return;
    expanded = restoreExpanded;
    session.split = restoreSplit;
    void tick().then(restore);
  }
  function togglePanel() {
    session.split = false;
    expanded = !expanded;
  }
  let splitRatio = $state(50);
  let forecastOpen = $state(false);

  const comparison = $derived(session.split && expanded && page === 'Chart' && !routing);
  let notePanel = $state<ReturnType<typeof NotesPanel>>();
  let waypointPanel = $state<ReturnType<typeof WaypointPanel>>();
  async function actAt(action: ChartAction, point: Point) {
    if (action === 'Start route') return planRoute('New route', [point]);
    if (action === 'Append to route') {
      if (editor.busy) return;
      editor.operation = 'append';
      editor.place(point);
      openRouting();
      routeOnChart = true;
    } else if (action === 'Weather here') {
      picked = point;
      if (page !== 'Weather') openPage('Weather');
    } else {
      openPage(action === 'Add note' ? 'Chart notes' : 'Waypoints');
      await tick();
      if (action === 'Add note') notePanel?.createAt(point);
      else waypointPanel?.createAt(point);
    }
  }
  let weatherPanel = $state<ReturnType<typeof WeatherPanel>>();
  let historyLightning = $state.raw<ObservationLayer>();
  let historyField = $state<Field>();
  let historyPanel = $state<ReturnType<typeof HistoryPanel>>();
  const notes = new ChartNotes();
  let selectedNote = $state(''),
    noteFocus = $state<Point>(),
    noteEditorOpen = $state(false);
  let passagePoints = $state.raw<Point[]>([]);
  let inspectedRadius = $state<number>();
  let inspectedMark = $state<Point>();
  let pickWaypoint = $state<(p: Point) => void>();
  let course = $state.raw<Course | null>(null);
  let offset = $state(0);
  let timelineOrigin = $state<number>();
  let timelinePlaying = $state(false);
  // Reports have their own observation clock. Keep the forecast cursor parked.
  let report = $state('');
  let forecastHours = $state(48);
  const selectedInstant = $derived(
    timelineOrigin === undefined ? undefined : timelineOrigin + offset * 3600000,
  );

  function changeDisplay() {
    night = !night;
    try { localStorage.setItem('paloma-night', night ? '1' : '0'); } catch {}
  }
  // Reselecting the visible page reveals its panel without resetting the cursor or edits.
  function selectPage(destination: Destination) {
    if (destination === 'Traffic' || destination === 'Routes') {
      if (destination === 'Traffic' ? showTraffic : routing) {
        expanded = false;
        if (routeOnChart) backToRoutes();
        menu = false;
      } else if (destination === 'Traffic') openTraffic();
      else openRouting();
      return;
    }
    if (page !== destination || showTraffic || routing) return openPage(destination);
    if (expanded && !comparison) togglePanel();
    menu = false;
  }
  function openPage(destination: PageName, restore = true) {
    if (destination !== 'Chart') rememberChart();
    dashboard = false;
    if (destination === 'History' && page !== 'History') {
      historyLightning = weatherPanel?.lightningLayer() ?? initialForecast()?.lightning;
      historyField = weatherPanel?.activeField() ?? weatherView.field;
    }
    session.resetMeasure();
    session.inspection = undefined;
    offset = 0;
    timelineOrigin = undefined;
    timelinePlaying = false;
    report = '';
    forecastHours = 48;
    reviewRoute = undefined;
    forecastOpen = false;
    page = destination;
    menu = false;
    showTraffic = false;
    trafficMapSelection = undefined;
    expanded = false;
    routing = false;
    routeOnChart = false;
    if (destination === 'Chart' && restore) returnToChart();
  }
  $effect(() => {
    if (page !== 'History') return;
    const cancel = new AbortController();
    // History can open directly from Chart, before the background read finishes.
    void loadManifest(AbortSignal.any([cancel.signal, AbortSignal.timeout(8000)]))
      .then(feed => { if (!cancel.signal.aborted) historyLightning = feed.lightning; })
      .catch(() => {});
    return () => cancel.abort();
  });
  function scrub(hours: number) {
    offset = hours;
    timelineOrigin = hours === 0 ? undefined : (timelineOrigin ?? Date.now());
    // A Weather cursor selects a frame, not a navigation destination. Recorded
    // track browsing/replay starts only from the explicit History page.

  }
  // Keep the chart usable when Signal K resources are unavailable.
  // The editor reports catalogue errors and offers a retry.
  onMount(() => { void session.refreshRoutes().catch(() => {}); });
  function openRouting() {
    rememberChart();
    openPage('Chart', false);
    routing = true;
  }
  async function editOnChart(fit = true) {
    session.resetMeasure();
    routeOnChart = true;
    await tick();
    if (fit) seaMap?.fitRoute();
  }
  function backToRoutes() {
    session.resetMeasure();
    routeOnChart = false;
  }
  async function pickRoute(id: string) {
    const resource = session.catalogue[id];
    if (!resource || editor.busy) return;
    if (!routing) {
      openRouting();
      await tick();
    }
    planPanel?.openRoute(id, resource);
  }
  function leaveRoute() {
    if (editor.busy) return;
    session.resetMeasure();
    editor.operation = 'append';
    editor.selected = -1;
    if (!editor.dirty) editor.load();
    reviewRoute = undefined;
    routing = false;
    routeOnChart = false;
    returnToChart();
  }
  function routeKey(event: KeyboardEvent) {
    if (session.measuring && event.key === 'Escape' && !menu && !event.defaultPrevented &&
        !session.preview && !document.querySelector('dialog[open], .helm-menu[data-state=open], .chart-popup[data-state=open]')) {
      event.preventDefault();
      if (session.movingEndpoint) session.movingEndpoint = undefined;
      else session.resetMeasure();
      return;
    }
    if (page === 'Weather' && event.key === 'Escape' && !menu && !session.measuring &&
        !document.querySelector('dialog[open], .helm-menu[data-state=open], .chart-popup[data-state=open]') && !event.defaultPrevented) {
      if (document.querySelector('[data-popover-content]')) return;
      if (forecastOpen) forecastOpen = false;
      else if (report) report = '';
      else picked = undefined;
      return;
    }
    if (
      !routing ||
      event.defaultPrevented ||
      event.isComposing ||
      editor.busy ||
      menu ||
      document.querySelector('dialog[open], .helm-menu[data-state=open], .chart-popup[data-state=open]')
    )
      return;
    if (event.key === 'Escape') {
      if (session.measuring || session.routePreview) return;
      if (editor.operation !== 'append') editor.operation = 'append';
      else if (routeOnChart) backToRoutes();
      else leaveRoute();
      return;
    }
    if (
      reviewRoute ||
      session.measuring ||
      session.routePreview ||
      (event.target instanceof HTMLElement &&
        event.target.closest('input,textarea,select,[contenteditable]'))
    )
      return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (!event.repeat) editor.removePoint();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) editor.redo();
      else editor.undo();
    }
  }
  const editor = new RouteEditor();
  let planPanel = $state<ReturnType<typeof PlanPanel>>();
  async function planRoute(name: string, points: Point[]) {
    openRouting();
    await tick();
    planPanel?.startRouteDraft(name, points);
  }
  let snapMarks = $state.raw<RouteSnapMark[]>([]);
  const draftKey =
    'paloma-route-draft-v1:' + (signalK.readOnly ? 'openplotter:' : '') + location.pathname.replace(/\/$/, '');
  editor.restoreDraft(draftKey);
  $effect(() => editor.persistDraft(draftKey));
  let reviewRoute = $state<string>();
  let weatherView = $state(weatherDisplay('wind'));
  let watch = $state<Watch | null>(null);
  let outsideBy = $state<number>();
  let anchorCritical = $state(false);
  let swingHistory = $state.raw<SwingHistory>(new Map());
  let traffic = $state<Record<string, Samples>>({}),
    showTraffic = $state(false),
    selected = $state(''),
    vectorMinutes = $state(6),
    trafficOrder = $state<TrafficOrder>('priority'),
    trafficPreset = $state<TrafficPreset>('coastal');
  let trafficFilters = $state<TrafficFilterSettings>({ ...defaultTrafficFilters });
  let watchedContacts = $state.raw<WatchedContact[]>([]);
  function toggleTrafficWatch(contact: WatchedContact) {
    watchedContacts = toggleWatchedContact(watchedContacts, { id: contact.id, name: contact.name });
    try { localStorage.setItem('paloma-watched-contacts', JSON.stringify(watchedContacts)); } catch {}
  }
  function openTraffic() {
    rememberChart();
    openPage('Chart', false);
    showTraffic = true;
  }
  let inspectContact: ((id: string) => Promise<void>) | undefined;
  let trafficMapSelection = $state<string>();
  function selectTarget(id: string) {
    if (!showTraffic) openTraffic();
    selected = id;
    void inspectContact?.(id);
  }
  async function locateContact(point: Point) {
    restoreView = undefined;
    openPage('Chart');
    trafficMapSelection = selected;
    await tick();
    seaMap?.centerOnPoint(point);
  }
  async function locatePassage(point: Point) {
    await editOnChart(false);
    seaMap?.centerOnPoint(point);
  }
  let soundings = $state.raw<Sounding[]>([]);
  let trends = $state.raw<Trends>({});
  let samples = $state.raw<Samples>({});
  let status = $state('Connecting');
  let now = $state(Date.now());
  const targets = $derived(targetsFrom(traffic, now));
  let lostTrafficClearedAt = $state(0);
  const activeTargets = $derived(targets.filter(target => aisPositionState(target.time, now) !== 'lost'));
  const lostTargets = $derived(targets.filter(target =>
    aisPositionState(target.time, now) === 'lost',
  ).sort((a, b) => b.time - a.time));

  const fresh = (path: string) =>
    status === 'Connected' && now - (samples[path]?.time ?? 0) < 10000;
  function currentNumber(path: string) {
    const value = samples[path]?.value;
    return fresh(path) && typeof value === 'number' && Number.isFinite(value)
      ? value
      : undefined;
  }
  const outsideClimate = $derived.by(() => {
    const air = currentNumber('environment.outside.temperature');
    const humidity = currentNumber('environment.outside.relativeHumidity') ?? currentNumber('environment.outside.humidity');
    const dew = currentNumber('environment.outside.dewPointTemperature');
    return [
      air !== undefined && `Air ${(air - 273.15).toFixed(1)} °C`,
      humidity !== undefined && `RH ${Math.round(humidity * 100)}%`,
      dew !== undefined && `Dew ${(dew - 273.15).toFixed(1)} °C`,
    ].filter(Boolean).join(' · ');
  });
  const speed = $derived(currentNumber('navigation.speedOverGround'));
  const courseRadians = $derived(
    currentNumber('navigation.courseOverGroundTrue'),
  );
  const position = $derived(coordinates(samples[positionPath]?.value));
  let trafficFrame = $state.raw<{ contacts: TrafficContact[]; position?: Point; speed?: number }>({ contacts: [] });
  const stationaryTraffic = $derived(trafficPreset !== 'anchor' && usesAnchoredRange(trafficFrame.speed));
  const trafficUsesRange = $derived(trafficPreset === 'anchor' || usesAnchoredRange(trafficFrame.speed));
  const trafficMotion = new TrafficMotion();
  const trafficAlertStability = new TrafficAlertStability();
  const alarmKey = 'paloma-ais-pause';
  let pauseUntil = $state(0);
  try { pauseUntil = Number(localStorage.getItem(alarmKey)) || 0; } catch {}
  const alarmsOff = $derived(pauseUntil === -1 || pauseUntil > now);
  function setAlarms(minutes: number) {
    pauseUntil = minutes > 0 ? Date.now()+minutes*60000 : minutes;
    try { localStorage.setItem(alarmKey,String(pauseUntil)); } catch {}
  }
  const trafficAudio = new BrowserAudio();
  let trafficLog = $state.raw<TrafficLogEntry[]>([]);
  let trafficLogUnavailable = $state(false);
  let pendingTrafficEvents: TrafficLogEvent[] = [];
  let trafficLogTask = Promise.resolve();
  function recordTrafficEvent(event: TrafficLogEvent) {
    trafficLogTask = trafficLogTask.then(async () => {
      pendingTrafficEvents = [...pendingTrafficEvents, event].slice(-40);
      try {
        trafficLog = await saveTrafficLogEvents(pendingTrafficEvents);
        pendingTrafficEvents = [];
        trafficLogUnavailable = false;
      } catch {
        trafficLog = applyTrafficLogEvent(trafficLog, event);
        trafficLogUnavailable = true;
      }
    });
  }
  $effect(() => {
    const contacts = activeTargets;
    const at = now;
    const ownVessel = vessel;
    const preset = trafficPreset;
    const connected = status === 'Connected';
    // Sample own motion with the contact frame, not on every instrument delta.
    const own = untrack(() => ({
      position: connected && fresh(positionPath) ? position : undefined,
      speed: trafficMotion.sample(ownVessel, connected && fresh(positionPath) ? speed : undefined,
        samples['navigation.speedOverGround']?.time ?? at),
      course: connected ? courseRadians : undefined,
    }));
    const assessed = assessTrafficContacts(contacts, at, own.position, own.speed, own.course, preset);
    trafficFrame = { position: own.position, speed: own.speed,
      contacts: trafficAlertStability.update(assessed, at, ownVessel, preset, own.speed) };
  });
  const assessedContacts = $derived(trafficFrame.contacts);
  const trafficContacts = $derived(sortTrafficContacts(assessedContacts, trafficOrder));
  const trafficById = $derived(new Map(trafficContacts.map(contact => [contact.target.id, contact])));
  const trafficCounts = $derived(trafficContacts.reduce((counts, { assessment }) => {
    if (assessment === 'danger' || assessment === 'caution') counts[assessment]++;
    return counts;
  }, { danger: 0, caution: 0 }));
  const alertCount = $derived(trafficCounts.danger + trafficCounts.caution);
  const trafficLabel = $derived(alertCount
    ? `Traffic ${alertCount} · ${trafficCounts.danger} danger, ${trafficCounts.caution} caution`
    : `Traffic · ${activeTargets.length} reported`);
  const destination = $derived(routing ? 'Routes' : showTraffic ? 'Traffic' : page);
  const fullWorkspace = $derived(showTraffic || (routing && !routeOnChart));
  const sailing = $derived(destination === 'Chart');
  const focused = $derived(sailing && (phone.current || comparison));
  const crossTrack = $derived(crossTrackPaths.map(([,path]) => currentNumber(path)).find(value => value !== undefined));
  const secondaryMap = $derived(['Waypoints','Chart notes','Tides','History'].includes(page));
  const canTogglePanel = $derived((sailing && !phone.current && !comparison) || secondaryMap);
  onMount(() => notes.connect());
  let forecastEta = $state<number>();
  const forecastNote = $derived(forecastTip(forecastEta, now));
  onMount(() => warmForecast(
    () => session.viewport,
    eta => forecastEta = eta,
    feed => weatherPanel?.adoptRun(feed),
  ));
  onMount(() => {
    trafficLogTask = loadTrafficLog().then(entries => { trafficLog = entries; }).catch(() => { trafficLogUnavailable = true; });
    try {
      night = localStorage.getItem('paloma-night') === '1';
      const savedTrafficPreset = localStorage.getItem('paloma-traffic-preset');
      if (savedTrafficPreset && Object.hasOwn(trafficPresetNames, savedTrafficPreset))
        trafficPreset = savedTrafficPreset as TrafficPreset;
      trafficFilters = readTrafficFilters(localStorage.getItem('paloma-traffic-filters'));
      watchedContacts = readWatchedContacts(localStorage.getItem('paloma-watched-contacts'));
    } catch {}
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function pollCourse() {
      try {
        const value = await readCourse(
          AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        );
        if (!controller.signal.aborted) course = value;
      } catch {
        course = null;
      }
      if (!controller.signal.aborted) timer = setTimeout(pollCourse, 5000);
    }
    pollCourse();
    const stream = connect(
      (values, id) => {
        trends = appendTrends(vessel === id ? trends : {}, values, Date.now());
        if (vessel !== id) soundings = [];
        const sample = values[positionPath];
        if (vessel !== id) {
          lastFix = undefined;
          lostTrafficClearedAt = 0;
        }
        if (sample && (vessel !== id || sample !== samples[positionPath])) {
          const point = coordinates(sample.value);
          if (point) lastFix = { position: point, time: sample.time };
        }
        samples = values;
        vessel = id;
        const bin =
          id + ':' + Math.floor((values[positionPath]?.time ?? 0) / 10000);
        if (
          recording ||
          lastBin === bin ||
          !coordinates(values[positionPath]?.value)
        )
          return;
        recording = true;
        writeRecord(id, values)
          .then(() => {
            lastBin = bin;
            storageError = false;
          })
          .catch(() => (storageError = true))
          .finally(() => (recording = false));
      },
      (value) => (status = value),
      (values) => (traffic = values),
      sample => (soundings = appendSounding(soundings, sample, Date.now())),
    );
    inspectContact = stream.inspectContact;
    const clock = setInterval(() => (now = Date.now()), 1000);
    return () => {
      controller.abort();
      clearTimeout(timer);
      stream.stop();
      inspectContact = undefined;
      clearInterval(clock);
    };
  });
</script>

<svelte:window onkeydown={routeKey}/>
<main class:night class="helm" data-screen={destination} class:weatherMode={page==='Weather'} class:focused>
  <div class="helm-safety" class:iosStandalone>
    <header class="status-bar">
      <span class="brand"><Sailboat size={17} strokeWidth={2.2}/>Paloma</span>
      <span class="signal" title={signalK.readOnly ? 'OpenPlotter · Read-only' : 'Signal K'} class:live={status==='Connected' && fresh(positionPath) && !!position}>
        <span class="sr-only">Signal K · {status} GPS FIX </span>
        {status!=='Connected' ? status : fresh(positionPath) && position ? 'GPS fix' : position ? 'GPS stale' : 'No GPS'}
      </span>
      <time>{new Date(now).toISOString().slice(11,16)} UTC</time>
    </header>
    {#if status!=='Connected' || !position || !fresh(positionPath)}
      <div role="status" class="fix-warning">{status!=='Connected' ? (signalK.readOnly ? 'OpenPlotter · ' : 'Signal K · ')+status : position ? 'Stale GPS fix' : 'Waiting for GPS'}</div>
    {/if}
    <AnchorWatch
      fix={!!position && fresh(positionPath)}
      {lastFix}
      {vessel}
      depth={currentNumber(depthPath)}
      trueWind={samples['environment.wind.speedTrue']}
      connected={status === 'Connected'}
      {now}
      onwatch={(value, excess, history, critical) => {
        watch = value;
        outsideBy = excess;
        swingHistory = history;
        anchorCritical = critical;
      }}
    />
     {#if alarmsOff}
      <div class="alarm-muted" role="status">AIS alarms off{pauseUntil > 0 ? ' · '+ Math.ceil((pauseUntil-now)/60000)+' min' : ''}
        <button onclick={() => setAlarms(0)}>Resume AIS alarms</button>
      </div>
    {/if}
    <TrafficAlarm muted={alarmsOff} contacts={assessedContacts} {vessel} {now} {anchorCritical} audio={trafficAudio}
      basis={trafficUsesRange ? 'range' : 'approach'}
      oninspect={selectTarget} onlog={recordTrafficEvent} />
    <WatchedTrafficAlarm watched={watchedContacts} {targets} {vessel} {now} anchorCritical={anchorCritical || alarmsOff} />
    {#if ((focused || page === 'Weather' || fullWorkspace) && trafficCounts.caution && !stationaryTraffic) || (trafficCounts.danger && (alarmsOff || anchorCritical))}
      <button class="flex w-full min-h-11 items-center justify-center gap-2 border-0! text-sm! font-semibold! {trafficCounts.danger ? 'bg-red-900! text-white!' : 'bg-amber-200! text-amber-950!'}"
        aria-label={trafficLabel} onclick={() => { if (!showTraffic) openTraffic(); }}>
        <Radar size={18}/> AIS · {#if trafficCounts.danger}{trafficCounts.danger} danger{/if}
        {#if trafficCounts.caution}{trafficCounts.caution} caution{/if} →
      </button>
    {/if}
    {#if sailing && course?.next && (focused || expanded)}
      <LegStrip {course} position={fresh(positionPath)?position:undefined} {speed} cog={courseRadians} xte={crossTrack} {now} open={openRouting}/>
    {/if}
  </div>
  {#if instruments}
    <div role="group" class="screen-boat" aria-label="Boat">
      <div class="boat-tabs">
        <button aria-pressed={!dashboard} onclick={()=>dashboard=false}>Underway</button>
        <button aria-pressed={dashboard} onclick={()=>dashboard=true}>House</button>
      </div>
      {#if dashboard}<BoatDashboard {now} {vessel} />{:else}{@render readings()}{/if}
    </div>
  {/if}
  <div role="group" inert={instruments} class:invisible={instruments} class:study={page==='Weather' && forecastOpen}
    class="workspace" class:secondary={secondaryMap} class:measuring={session.measuring} class:routing={routing}
    class:workspace-page={fullWorkspace} class:timed={page === "Weather" || page === "History"}
    class:expanded={expanded || focused || routeOnChart || fullWorkspace}>
    <div class={['map-deck [&.comparison]:overflow-clip deck:[.workspace:not(.expanded):has(.readings)_&:has(.contact)]:overflow-visible!',
      page === 'History' && !expanded && 'deck:[@container_helm-chart_(max-height:119px)]:[&_:is(.map-caption,.measure,.center,.maplibregl-ctrl-bottom-right)]:hidden!']} class:comparison inert={fullWorkspace} style:--ratio={splitRatio+'%'}>
    {#each comparison ? [0,1] : [0] as pane (pane)}
    <SeaMap
      bind:this={maps[pane]}
      panelControl={compactNav.current && canTogglePanel ? panelToggle : undefined}
      {session} {comparison} secondary={pane===1}
      onsplit={(enabled)=>{session.split=enabled; expanded=enabled}}
      oncontextaction={(page === 'Chart' && !routing) || (page === 'Weather' && !report) ? actAt : undefined}
      onmarkpick={page === 'Waypoints' || page === 'Chart notes'
        ? pickWaypoint
        : undefined}
      annotations={(page === 'Chart' && !routing) || page === 'Chart notes'
        ? notes.entries
        : []}
      noteFocus={page === 'Chart notes' ? noteFocus : undefined}
      onnoteselect={(id) => {
        if (page === 'Chart notes' && noteEditorOpen) return;
        rememberChart();
        selectedNote = id;
        page = 'Chart notes';
        expanded = false;
      }}
      mark={page === 'Waypoints' ? inspectedMark : undefined}
      markRadius={inspectedRadius}
      reviewPoints={routing && routeOnChart && reviewRoute ? passagePoints : undefined}
      {snapMarks}
      onroutepick={pickRoute}
      routeLayer={page === 'Chart' && !routing && !showTraffic}
      planning={routing && routeOnChart && !reviewRoute}
      browseTracks={page === 'History' && selectedInstant === undefined}
      onrecordpick={(index) => historyPanel?.seek(index)}
      tideSite={page === 'Tides' ? tideSite : undefined}
      {replay}
      {cursor}
      satellite={page==='Weather' ? weatherPanel?.satelliteFrame() : undefined}
      satelliteOpacity={weatherView.satelliteOpacity}
      strikes={(page === 'Weather' && !report) || (page === 'History' && selectedInstant !== undefined) ? strikes : []}
      overlay={(page === 'Weather' && !report) || (page === 'History' && selectedInstant)
        ? overlay
        : null}
      weather={page === 'Weather'}
      forecastNote={!comparison && (sailing || (page === 'Weather' && !report && !session.publicWeather)) ? forecastNote : ''}
      forecastSummaryVisible={page === 'Weather' && !expanded && !report}
      fieldMenu={expanded && page === 'Weather' ? weatherPanel?.fieldMenu() : undefined}
      onfield={(field) => weatherView = { ...weatherView, field }}
      showObservations={page === 'Chart' || (page === 'Weather' && (report === 'Radar' || (!report && offset === 0)))}
      oncoast={coast => (weatherCoast = coast)}
      weatherPoint={page === 'Weather' && !report ? picked : undefined}
      onpick={(p) => { if (!report || report === 'Stations') picked = p; }}
      {course}
      {editor}
      {vectorMinutes}
      selectedContactId={showTraffic ? selected : trafficMapSelection}
      targets={page === 'Weather' && !weatherView.traffic ? [] : activeTargets}
      {trafficById}
      watched={watchedContacts}
      ontogglewatch={toggleTrafficWatch}
      {trafficUsesRange}
      showRoute={page !== 'Weather' || weatherView.route}
      showWaypoints={page !== 'Weather' || weatherView.waypoints}
      {now}
      onselect={selectTarget}
      {watch}
      {outsideBy}
      swingHistory={page === 'Chart' ? swingHistory : undefined}
      {lastFix}
      {position}
      fresh={!!position && fresh(positionPath)}
      {speed}
      sailChart={page === 'Chart' && !routing}
      windFrom={currentNumber('environment.wind.directionTrue')}
      {courseRadians}
      heading={fresh('navigation.headingTrue')
        ? (Number(samples['navigation.headingTrue'].value) * 180) / Math.PI
        : undefined}
    />
    {/each}
    {#if comparison}
      <input type="range" class="divider" aria-label="Chart split" min="30" max="70" bind:value={splitRatio} />
    {/if}
    {#if routing && reviewRoute && routeOnChart}
      <button class="absolute bottom-2 left-1/2 z-10 min-h-11 -translate-x-1/2 rounded-xl border-0 bg-(--ink) px-3 font-semibold text-white shadow-(--lift)" onclick={backToRoutes}>Back to passage</button>
    {/if}
    </div>
    <div class="panel-slot" hidden={focused || (expanded && !routing && page !== "Weather" && page !== "History")}>
      {#if page === 'History' || page === 'Weather'}
        <aside
          class="plan-panel weather-panel"
          aria-label={page === 'History'
            ? 'Recorded tracks'
            : 'Weather forecast'}
        >
          {#if page === 'Weather' && report}
            {#if (report==='Radar' && session.radar && now<session.radar.expires) || report==='Lightning'}
              {#key report}<RadarAxis {session} {now} lightning={report==='Lightning'} close={() => {report = '';forecastOpen=false}}/>{/key}
            {:else}
              <section class="time-axis report-bar h-[52px]! py-1! text-xs!" aria-label="Observations">
                <span>{report==='Stations'?'Station reports':report==='Radar'&&session.radarPending?'Loading radar…':'No scan to play'}</span>
                <button aria-label="Forecast" class="min-h-11!" onclick={() => {report = '';forecastOpen=false}}>Forecast{offset ? ' · ' + (offset > 0 ? '+' : '') + Number(offset.toFixed(2)) + ' h' : ''}</button>
              </section>
            {/if}
          {:else}
          <TimeAxis buffering={page === 'Weather' && !report && weatherPanel?.buffering()} continuous={page === 'Weather' && !report && animatedField(weatherPanel?.activeField() ?? weatherView.field)} {now} {offset} forecastHours={page==='History'?0:forecastHours} instant={selectedInstant} bind:playing={timelinePlaying} onchange={scrub} />
          {/if}
          <div
            class:forecast={page === 'Weather'}
            class={page === 'History' ? [sheet, 'time-inspector plan-panel deck:col-start-1! deck:row-start-2! p-3! overflow-auto! deck:max-h-[clamp(120px,calc(var(--workspace-height)-246px),40dvh)]!'] : 'time-inspector plan-panel'}
            hidden={expanded}>
          {#if page === 'History'}
            <PanelHeading title="Recorded tracks" icon={History}>
              <button class="primary" onclick={() => { openPage('Chart'); seaMap.recenter(); }}>Back to live</button>
            </PanelHeading>
            <span class="history-banner inline-block rounded-lg bg-amber-950 text-amber-100 px-2 py-1 text-xs">Viewing history</span>
          {:else}
            <h1 class="sr-only!">Weather</h1>
          {/if}
          {#if page === 'History'}
            {#if selectedInstant !== undefined && historyLightning}
              <LightningOverlay
                layer={historyLightning}
                enabled={weatherView.lightning}
                onchange={(lightning) => weatherView = { ...weatherView, lightning }}
                {now}
                instant={selectedInstant}
                onpoints={(points) => strikes = points}
              />
            {/if}
            <HistoryPanel
              bind:this={historyPanel}
              coast={weatherCoast}
              field={historyField ?? weatherView.field}
              onoverlay={(o) => (overlay = o)}
              instant={selectedInstant}
              onbrowse={() => openPage('History')}
              {vessel}
              {storageError}
              onplan={planRoute}
              ontrack={(rows, index) => {
                replay = rows;
                cursor = index;
              }}
            />
          {:else}<WeatherPanel
              bind:this={weatherPanel} bind:forecastOpen bind:report onreport={() => {timelinePlaying = false; expanded = false;}}
              {session} onhour={h=>{timelinePlaying=false;scrub(h)}} measuredWind={currentNumber('environment.wind.speedTrue')}
              climate={outsideClimate}
              coast={weatherCoast}
              boat={fresh(positionPath) ? position : undefined}
              onpoints={(points) => strikes = points}
              satelliteUnavailable={seaMap?.satelliteUnavailable()}
              display={weatherView}
              onchange={(patch) => {
                weatherView = { ...weatherView, ...patch };
              }}
              {now}
              instant={selectedInstant}
              timelineReference={timelineOrigin ?? now}
              onhorizon={hours => (forecastHours = hours)}
              point={picked ?? (fresh(positionPath) ? position : undefined)}
              onresetpoint={picked ? () => (picked = undefined) : undefined}
              onoverlay={(o) => (overlay = o)}
            />
          {/if}
          </div>
        </aside>
      {:else if page === 'Chart notes'}<NotesPanel bind:this={notePanel}
          {notes}
          bind:selected={selectedNote}
          bind:editing={noteEditorOpen}
          onpickrequest={(handler) => (pickWaypoint = handler)}
          onfocus={(p) => (noteFocus = p)}
        />
      {:else if page === 'Waypoints'}<WaypointPanel bind:this={waypointPanel}
          {course}
          {planningSpeed}
          {now}
          own={fresh(positionPath) ? position : undefined}
          onpickrequest={(handler) => (pickWaypoint = handler)}
          onfitradius={() => seaMap.fitWaypointRadius()}
          onmark={(p, radius) => { inspectedMark = p; inspectedRadius = radius; }}
          onplan={planRoute}
          onappend={(p) => {
            editor.operation = 'append';
            editor.place(p);
            openRouting();
          }}
        />
      {:else if page === 'Tides'}<TidePanel
          bind:preferred={tideStation}
          onstation={(site) => tideSite = site}
          onlocate={() => seaMap.locateTideStation()}
          position={fresh(positionPath) ? position : undefined}
          {now}
          depth={currentNumber('environment.depth.belowKeel')}
        />
      {:else if routing && reviewRoute}<div class="passage-view" hidden={routeOnChart} inert={routeOnChart}><PassagePanel {session} onexit={leaveRoute} activeRouteHref={course?.id} {now} bind:speed={planningSpeed}
          onroute={(points) => (passagePoints = points)}
          onlocate={locatePassage}
          onchart={() => editOnChart()}
          preferredRoute={reviewRoute}
          draftChanged={editor.dirty && editor.id===reviewRoute}
          editorBusy={editor.busy}
          onedit={async (id, route) => {
            reviewRoute = undefined;
            await tick();
            planPanel?.openRoute(id, route);
          }}
        /></div>
      {:else if routing}<PlanPanel
          onexit={leaveRoute}
          bind:this={planPanel}
          compact={routeOnChart}
          onchart={() => editOnChart()}
          onworkspace={backToRoutes}
          onreview={id => { routeOnChart = false; reviewRoute = id; }}
          {session} activeRoute={course?.id}
          {editor}
          onsnapmarks={(marks) => snapMarks = marks}
          onfit={() => editOnChart(true)}
          bind:speed={planningSpeed}
        />{:else if showTraffic}<TrafficPanel
          bind:order={trafficOrder}
          preset={trafficPreset}
          onpreset={next => {
            trafficPreset = next;
            try { localStorage.setItem('paloma-traffic-preset', next); } catch {}
          }}
          bind:vectorMinutes
          contacts={trafficContacts}
          {alarmsOff} setAlarms={setAlarms} audio={trafficAudio}
          log={trafficLog}
          logUnavailable={trafficLogUnavailable}
          lost={lostTargets}
          {lostTrafficClearedAt}
          onclearlost={() => (lostTrafficClearedAt = now)}
          watched={watchedContacts}
          ontogglewatch={toggleTrafficWatch}
          filters={trafficFilters}
          onfilters={filters => {
            trafficFilters = filters;
            try { localStorage.setItem('paloma-traffic-filters', JSON.stringify(filters)); } catch {}
          }}
          {now}
          {selected}
          own={trafficFrame.position}
          ownSpeed={trafficFrame.speed}
          onselect={selectTarget}
          onlocate={locateContact}
          onclose={() => openPage('Chart')}
        />{:else if !instruments}{@render readings()}{/if}
    </div>
  </div>
  <footer class="helm-footer">
    {#if sailing && (focused || expanded)}
      <ChartDock {speed} estimatedSpeed={speed !== undefined && samples['navigation.speedOverGround']?.source === trackEstimate}
        estimatedCourse={courseRadians !== undefined && samples['navigation.courseOverGroundTrue']?.source === trackEstimate} course={courseRadians} depth={currentNumber(depthPath)}
        angle={currentNumber(apparentAnglePath)} apparent={currentNumber('environment.wind.speedApparent')} open={()=>openPage('Boat')}/>
    {/if}
    <div class="navigation-bar">
      <nav aria-label="Helm">
        {#each dockPages as [name, Icon]}
          {@const ais = name === 'Traffic'}
          <button class="nav-item" aria-current={destination === name ? 'page' : undefined}
            aria-label={ais ? 'AIS '+(alertCount || '')+' · '+trafficLabel : 'Open '+name}
            onclick={() => selectPage(name)}>
            <Icon size={22}/>{ais ? 'AIS' : name}
            {#if ais && alertCount}
              <span class="ais-count" class:danger={trafficCounts.danger>0}>{alertCount}</span>
            {/if}
          </button>
        {/each}
        <HelmPages bind:menu current={destination} {night} select={selectPage} {changeDisplay}/>
      </nav>
      {#if canTogglePanel && !compactNav.current}{@render panelToggle()}{/if}
    </div>
  </footer>
</main>
{#snippet panelToggle()}
  <button class="panel-toggle" aria-expanded={!expanded} onclick={togglePanel}>
    {#if expanded}<PanelRightOpen size={19}/>{sailing ? 'Instruments' : 'Details'}
    {:else}<PanelRightClose size={19}/>Full chart{/if}
  </button>
{/snippet}
{#snippet readings()}
  <InstrumentRail {vessel}
          {speed}
          {courseRadians}
          {course}
          position={fresh(positionPath) ? position : undefined}
          {samples}
          {fresh}
          {trends}
          depthMinimum={minimumObservedDepth(soundings, now)}
          {now}
        />
{/snippet}
