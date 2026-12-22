<script lang="ts">
  import PanelHeading, { sheet } from './PanelHeading.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import ChartDock from './ChartDock.svelte';
  import { warmForecast } from './forecast-warm';
  import { PanelRightClose, PanelRightOpen } from '@lucide/svelte';
  import { appendTrends, appendSounding, minimumObservedDepth, type Sounding, type Trends } from './instrument-trends';
  import UnderwayStrip from './UnderwayStrip.svelte';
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
  import { weatherDisplay, type Field, type Overlay } from './weather';
  import type { WeatherCoast } from './weather-coast';
  import HelmPages from './HelmPages.svelte';
  import { dockPages, pageIcons, type Destination, type PageName, type Picker } from './helm-pages';
  import { Radar, History } from '@lucide/svelte';
  import SystemsPanel from './SystemsPanel.svelte';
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
  import { assessTrafficContacts, sortTrafficContacts, targetsFrom, TrafficAlertStability, trafficPresetNames, usesAnchoredRange, type Point, type TrafficContact, type TrafficOrder, type TrafficPreset } from './traffic';
  import SeaMap from './SeaMap.svelte';
  import {
    connect,
    coordinates,
    depthPath,
    positionPath,
    type Samples,
  } from './telemetry';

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
    menu = $state<Picker | null>(null),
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
  const instruments = $derived(page === 'Boat' || page === 'Energy' || page === 'Vessel');
  const phone = new MediaQuery('(max-width: 600px), (max-height: 500px) and (max-width: 960px)');
  let controlsOpen = $state(false);
  function togglePanel() {
    if (phoneChart && !session.measuring && !expanded) {
      menu = null;
      controlsOpen = false;
      return;
    }
    session.split = false;
    expanded = !expanded;
  }
  let splitRatio = $state(50);
  let forecastOpen = $state(false);

  let workspaceHeight = $state(0);
  let viewportHeight = $state(0);
  // Leave room for chart controls and the timeline. Only grow beyond the docked 40dvh cap.
  const sheetHeight = $derived(Math.min(viewportHeight * 0.66, workspaceHeight - 186));
  const growable = $derived(!expanded && sheetHeight > viewportHeight * 0.4);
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
      openPage('Weather');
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
        menu = null;
      } else if (destination === 'Traffic') openTraffic();
      else openRouting();
      return;
    }
    if (page !== destination || showTraffic || routing) return openPage(destination);
    if (expanded) togglePanel();
    menu = null;
  }
  /* Screens you flip between with a horizontal swipe. The chart is the working
     screen; Boat is the full-screen boat information dashboard. A swipe is
     ignored when it starts on the chart canvas (that is a map pan) or inside a
     control, so only deliberate gestures on the rail, the footer or the
     dashboard itself page the deck. */
  const deck = ['Chart', 'Boat'] as const;
  let swipe: { x: number; y: number; moved: boolean } | null = null;
  function deckDown(event: PointerEvent) {
    const target = event.target as Element | null;
    if (!target || event.button !== 0) return;
    const readings = target.closest('.readings');
    if (
      (readings && readings.scrollWidth > readings.clientWidth + 1) ||
      target.closest(
        '.chart-dock, .maplibregl-canvas, canvas, input, select, textarea, .time-inspector, .plot, .bd-bars, .bd-bar, .quick-pages, .time-axis',
      )
    ) {
      swipe = null;
      return;
    }
    swipe = { x: event.clientX, y: event.clientY, moved: false };
  }
  function deckUp(event: PointerEvent) {
    const start = swipe;
    swipe = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx)) return;
    const index = deck.indexOf(page as (typeof deck)[number]);
    if (index < 0) return;
    const next = index + (dx < 0 ? 1 : -1);
    if (next < 0 || next >= deck.length) return;
    openPage(deck[next]);
  }

  function openPage(destination: PageName) {
    controlsOpen = false;
    if (destination === 'History' && page !== 'History') {
      historyLightning = weatherPanel?.lightningLayer();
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
    menu = null;
    showTraffic = false;
    trafficMapSelection = undefined;
    expanded = false;
    routing = false;
    routeOnChart = false;
  }
  function scrub(hours: number) {
    offset = hours;
    timelineOrigin = hours === 0 ? undefined : (timelineOrigin ?? Date.now());
    // A Weather cursor selects a frame, not a navigation destination. Recorded
    // track browsing/replay starts only from the explicit History page.
    if (page === 'History' && hours >= 0) { page = 'Weather'; expanded = false; }
  }
  // Keep the chart usable when Signal K resources are unavailable.
  // The editor reports catalogue errors and offers a retry.
  onMount(() => { void session.refreshRoutes().catch(() => {}); });
  function openRouting() {
    openPage('Chart');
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
    'paloma-route-draft-v1:' + location.pathname.replace(/\/$/, '');
  editor.restoreDraft(draftKey);
  $effect(() => editor.persistDraft(draftKey));
  let reviewRoute = $state<string>();
  let weatherView = $state(weatherDisplay('wind'));
  const quickLinks = dockPages.filter(name => name !== 'Traffic').map(name => [name, pageIcons[name]] as const);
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
    openPage('Chart');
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
  const trafficUsesRange = $derived(trafficPreset === 'anchor' || usesAnchoredRange(trafficFrame.speed));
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
      speed: connected ? speed : undefined,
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
  const trafficLabel = $derived(trafficCounts.danger || trafficCounts.caution
    ? `Traffic ${trafficCounts.danger + trafficCounts.caution} · ${trafficCounts.danger} danger, ${trafficCounts.caution} caution`
    : `Traffic · ${activeTargets.length} reported`);
  const destination = $derived(routing ? 'Routes' : showTraffic ? 'Traffic' : page);
  const fullWorkspace = $derived(showTraffic || (routing && !routeOnChart));
  const phoneChart = $derived(phone.current && page === 'Chart' && !routing && !showTraffic && !comparison);
  const focused = $derived(phoneChart && !controlsOpen && !menu && !session.measuring);
  onMount(() => notes.connect());
  onMount(() => warmForecast());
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
<main class:night class="relative isolate overflow-clip grid-cols-[minmax(0,1fr)] [--rail:clamp(304px,26vw,376px)] [--ink:#0a222c] [--mint:#79ebd2] [--lift:0_4px_16px_#041d3038,0_1px_3px_#001c3030]"
  bind:clientHeight={viewportHeight} class:weatherMode={page==='Weather'} class:focused class:boat={instruments}>
  <div class="helm-safety relative z-20 px-[max(env(safe-area-inset-left),env(safe-area-inset-right))]">
    <header class={['absolute! top-[calc(100%+max(6px,env(safe-area-inset-top)))] right-[max(8px,env(safe-area-inset-right))] w-auto! deck:left-2 deck:right-auto! flex! bg-(--ink)! text-white! p-1! pl-2.5! gap-2! rounded-2xl shadow-(--lift) ring-1 ring-white/15 [&_button]:min-h-11! [&_button]:min-w-11!', (focused || fullWorkspace || page==='Weather') && 'hidden!']}>
      <div class="ml-auto min-w-0 text-[11px] max-[360px]:text-[10px] leading-tight tabular-nums">
        <span class="connection block min-w-0 text-[10px]! [&:before]:mr-1!" class:live={status === 'Connected'}>
          Signal K · {status}
        </span>
        <b class={!fresh(positionPath) ? 'text-amber-300' : 'text-[#b4d5d8]'}><span class="sr-only">GPS FIX</span><span aria-hidden="true">GPS · </span>{position && fresh(positionPath) ? 'Current' : position ? 'Stale' : 'Waiting'}</b>
      </div>
      {#if page!=='Weather'}{@render pagePicker()}{/if}
    </header>
    {#if status!=='Connected' || !position || !fresh(positionPath)}
      <div role="status" class:menu-status-only={page !== 'Weather' && !fullWorkspace} class="bg-amber-950 text-amber-200 text-center text-sm py-1">{status!=='Connected' ? `Signal K · ${status}` : position ? 'Stale GPS fix' : 'Waiting for GPS'}</div>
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
    {#if ((focused || page === 'Weather' || fullWorkspace) && trafficCounts.caution) || (trafficCounts.danger && (alarmsOff || anchorCritical))}
      <button class="flex w-full min-h-11 items-center justify-center gap-2 border-0! text-sm! font-semibold! {trafficCounts.danger ? 'bg-red-900! text-white!' : 'bg-amber-200! text-amber-950!'}"
        aria-label={trafficLabel} onclick={() => { if (!showTraffic) openTraffic(); }}>
        <Radar size={18}/> AIS · {#if trafficCounts.danger}{trafficCounts.danger} danger{/if}
        {#if trafficCounts.caution}{trafficCounts.caution} caution{/if} →
      </button>
    {/if}
  </div>
  {#if instruments}
  <div role="group" class="screen-boat min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] motion-safe:transition-opacity starting:opacity-0 relative z-10 col-start-1 row-start-2 mt-[max(66px,calc(60px+env(safe-area-inset-top)))] min-[851px]:mt-[max(6px,env(safe-area-inset-top))] mb-2 mx-2 rounded-2xl" onpointerdown={deckDown} onpointerup={deckUp} onpointercancel={() => (swipe = null)}>
    {#if page === 'Boat'}
      <BoatDashboard {now} {vessel} />
    {:else}
      {#key page}
        <SystemsPanel energy={page === 'Energy'} ondashboard={() => openPage('Boat')}
          position={fresh(positionPath) ? position : undefined} {vessel} {now}/>
      {/key}
    {/if}
  </div>
  {/if}
  <div role="group" inert={instruments} class:invisible={instruments} class:study={page==='Weather' && forecastOpen}
    class="workspace
      deck:shallow:[&:has(.sheet-body)_.maplibregl-ctrl-bottom-right_.maplibregl-ctrl-group]:flex!
      deck:shallow:[&:has(.sheet-body)_.center]:right-[106px]! deck:shallow:[&:has(.sheet-body)_.center]:bottom-2.5!
      deck:shallow:[&:has(.sheet-body)_.measure]:right-[158px]! deck:shallow:[&:has(.sheet-body)_.measure]:bottom-2.5!
      deck:shallow:[&:has(.sheet-body)_.map-caption_.source-description]:sr-only!
      deck:shallow:[&:has(.sheet-body)_.map-caption_.chart-source]:min-w-11!
      deck:shallow:[&:has(.sheet-body)_.map-caption_.chart-switch]:hidden!
      deck:short:[&:not(.expanded,.timed):has(.sheet-body)]:grid-rows-[minmax(120px,1fr)_minmax(0,auto)]!
      deck:[&.routing.growable:has([data-tall=true])]:grid-rows-[minmax(132px,1fr)_auto]!
      [&.routing.expanded_.panel-slot>.sheet-body]:m-0! max-[1340px]:[&.routing.expanded_.panel-slot:has(.sheet-body)]:bottom-16!
      [&_.panel-slot>aside]:overscroll-contain [&_.panel-slot>aside:not(.weather-panel)]:motion-safe:transition-opacity [&_.panel-slot>aside:not(.weather-panel)]:starting:opacity-0 [&_.time-inspector]:motion-safe:transition-opacity [&_.time-inspector]:starting:opacity-0 row-start-2 col-start-1 min-w-0 [--gap:8px] short:[--gap:4px] [&:not(.expanded)]:grid-cols-[minmax(0,1fr)_var(--rail)]! short:landscape:[&:not(.expanded)]:grid-cols-[minmax(0,1fr)_min(280px,47vw)]! [&_.panel-slot>aside:not(.weather-panel)]:relative [&_.panel-slot>aside:not(.weather-panel)]:z-[4] [&_.panel-slot>aside:not(.weather-panel)]:rounded-2xl [&_.panel-slot>aside:not(.weather-panel)]:shadow-(--lift) [&_.panel-slot>aside:not(.weather-panel)]:border-0! [&_.panel-slot>aside:not(.weather-panel)]:m-(--gap) [&_.time-inspector]:relative [&_.time-inspector]:z-[4] [&_.time-inspector]:rounded-2xl [&_.time-inspector]:shadow-(--lift) [&_.time-inspector]:isolate [&_.panel-slot>aside:not(.weather-panel)]:isolate [&_.time-inspector]:m-(--gap) [&_.time-axis]:relative [&_.time-axis]:z-[4] [&_.time-axis]:mx-2 [&_.time-axis]:rounded-2xl [&_.time-axis]:shadow-(--lift) deck:[&:not(.expanded)]:grid-cols-[minmax(0,1fr)]!  deck:grid-cols-[minmax(0,1fr)]! deck:[&.timed:not(.expanded)]:grid-rows-[minmax(0,1fr)_auto_auto]! deck:[&.timed:not(.expanded)_.time-axis]:row-start-3!" bind:clientHeight={workspaceHeight}
    class:growable={growable && !fullWorkspace && !routeOnChart} style:--sheet={sheetHeight + 'px'}
    style:--workspace-height={workspaceHeight + 'px'} class:measuring={session.measuring} class:routing={routing} class:workspace-page={fullWorkspace} class:timed={page === "Weather" || page === "History"} class:expanded={expanded || focused || routeOnChart || fullWorkspace} onpointerdown={deckDown} onpointerup={deckUp} onpointercancel={() => (swipe = null)}>
    <!-- In portrait the open AIS inspector takes the instrument slot below the map. -->
    <div class={['map-deck [&.comparison]:overflow-clip deck:[.workspace:not(.expanded):has(.readings)_&:has(.contact)]:overflow-visible!',
      page === 'History' && !expanded && 'deck:[@container_helm-chart_(max-height:119px)]:[&_:is(.map-caption,.measure,.center,.maplibregl-ctrl-bottom-right)]:hidden!']} class:comparison inert={fullWorkspace} style:--ratio={splitRatio+'%'}>
    {#each comparison ? [0,1] : [0] as pane (pane)}
    <SeaMap
      bind:this={maps[pane]}
      {session} {comparison} secondary={pane===1}
      onsplit={(enabled)=>{session.split=enabled; expanded=true}}
      oncontextaction={page === 'Chart' && !routing ? actAt : undefined}
      onmarkpick={page === 'Waypoints' || page === 'Chart notes'
        ? pickWaypoint
        : undefined}
      annotations={(page === 'Chart' && !routing) || page === 'Chart notes'
        ? notes.entries
        : []}
      noteFocus={page === 'Chart notes' ? noteFocus : undefined}
      onnoteselect={(id) => {
        if (page === 'Chart notes' && noteEditorOpen) return;
        selectedNote = id;
        page = 'Chart notes';
        expanded = false;
      }}
      mark={page === 'Waypoints' ? inspectedMark : undefined}
      markRadius={inspectedRadius}
      reviewPoints={routing && routeOnChart && reviewRoute ? passagePoints : undefined}
      routeSession={routing}
      {snapMarks}
      onroutepick={pickRoute}
      routeLayer={page === 'Chart' && !routing && !showTraffic}
      dock={focused ? mobileDock : undefined}
      planning={routing && routeOnChart && !reviewRoute}
      browseTracks={page === 'History' && selectedInstant === undefined}
      onrecordpick={(index) => historyPanel?.seek(index)}
      tideSite={page === 'Tides' ? tideSite : undefined}
      {replay}
      {cursor}
      satelliteOpacity={weatherView.satelliteOpacity}
      strikes={(page === 'Weather' && !report) || (page === 'History' && selectedInstant !== undefined) ? strikes : []}
      overlay={(page === 'Weather' && !report) || (page === 'History' && selectedInstant)
        ? overlay
        : null}
      weather={page === 'Weather'}
      forecastSummaryVisible={page === 'Weather' && !expanded && !report}
      densityNotice={page === 'Weather' ? weatherPanel?.fieldMenu()?.densityNotice : undefined}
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
    <div class="panel-slot [&>aside:not(.weather-panel)]:mt-[max(66px,calc(60px+env(safe-area-inset-top)))]! [&_.time-inspector]:mt-[max(66px,calc(60px+env(safe-area-inset-top)))]! deck:[&>aside:not(.weather-panel)]:mt-0! deck:[&_.time-inspector]:mt-0! [.expanded_&>aside]:mt-0!" hidden={focused || (expanded && !routing && page !== "Weather" && page !== "History")}>
      {#if page === 'History' || page === 'Weather'}
        <aside
          class="plan-panel weather-panel"
          aria-label={page === 'History'
            ? 'Recorded tracks'
            : 'Weather forecast'}
        >
          {#if page === 'Weather' && report}
            {#if (report==='Radar' && session.radar && now<session.radar.expires) || (report==='Lightning' && session.lightningScans.length)}
              {#key report}<RadarAxis {session} {now} lightning={report==='Lightning'} close={() => {report = '';forecastOpen=false}}/>{/key}
            {:else}
              <section class="time-axis report-bar h-[52px]! py-1! text-xs!" aria-label="Observations">
                <span>{report==='Stations'?'Station reports':report==='Radar'&&session.radarPending?'Loading radar…':'No scan to play'}</span>
                <button aria-label="Forecast" class="min-h-11!" onclick={() => {report = '';forecastOpen=false}}>Forecast{offset ? ' · ' + (offset > 0 ? '+' : '') + offset + ' h' : ''}</button>
              </section>
            {/if}
          {:else}
          <TimeAxis {now} {offset} {forecastHours} instant={selectedInstant} bind:playing={timelinePlaying} onchange={scrub} />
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
              bind:this={weatherPanel} bind:forecastOpen onchart={() => openPage('Chart')} pages={pagePicker} bind:report onreport={() => timelinePlaying = false}
              {session} onhour={h=>{timelinePlaying=false;scrub(h)}} measuredWind={currentNumber('environment.wind.speedTrue')}
              climate={outsideClimate}
              coast={weatherCoast}
              boat={fresh(positionPath) ? position : undefined}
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
          onclose={() => (showTraffic = false)}
        />{:else if !instruments}<InstrumentRail {vessel}
          {speed}
          {courseRadians}
          {course}
          position={fresh(positionPath) ? position : undefined}
          {samples}
          {fresh}
          {trends}
          depthMinimum={minimumObservedDepth(soundings, now)}
          {now}
        />{/if}
    </div>
  </div>
  {#if !focused && page !== 'Weather'}
  <footer class="relative z-10 row-start-3 col-start-1 justify-self-center max-w-[calc(100%-12px)] w-[min(600px,calc(100%-12px))] mb-[max(8px,env(safe-area-inset-bottom))] mt-2 short:my-1 gap-1! rounded-[20px] p-1! flex-nowrap! bg-(--ink)! shadow-(--lift) ring-1 ring-white/15 [&_button]:transition-colors [&_button]:duration-150 motion-reduce:[&_button]:transition-none [&_button]:m-0! [&_button]:border-0! [&_button]:rounded-2xl! [&_button]:h-12! [&_.panel-toggle]:w-12! [&_.panel-toggle]:min-w-11! [&_.panel-toggle]:px-0! [&_.panel-toggle]:bg-white/10! [&_.panel-toggle]:text-[0px]! [&_.panel-toggle]:gap-0! max-[355px]:max-w-full max-[355px]:w-full max-[355px]:gap-0! max-[355px]:px-0!" onpointerdown={deckDown} onpointerup={deckUp} onpointercancel={() => (swipe = null)}>

    {#if expanded && page === 'Chart'}
      <div class="absolute bottom-full mb-2 min-[1340px]:mb-0 min-[1340px]:bottom-0 min-[1340px]:right-full min-[1340px]:mr-3 flex rounded-2xl bg-(--ink) p-2 shadow-(--lift) pointer-events-none"><UnderwayStrip {speed} course={courseRadians} depth={currentNumber(depthPath)}
        wind={currentNumber('environment.wind.speedTrue')} direction={currentNumber('environment.wind.directionTrue')} /></div>
    {:else}
    <div class="coords absolute right-full mr-3 rounded-2xl bg-(--ink) px-3 py-2 shadow-(--lift) whitespace-nowrap max-[1110px]:hidden!">
      <small>POSITION</small><b>
        {position
          ? position
              .slice()
              .reverse()
              .map((v) => v.toFixed(4) + '°')
              .join(' / ')
          : '—'}
      </b>
    </div>
    {/if}
    <nav class="quick-pages grid! grid-cols-6! flex-1! min-w-0! gap-0.5! m-0! border-0! order-none! [&_button]:relative! [&_button]:flex! [&_button]:flex-col! [&_button]:items-center! [&_button]:justify-center! [&_button]:gap-0.5! [&_button]:px-0! [&_button]:font-semibold! [&_button]:text-xs! max-[480px]:[&_button]:text-[10px]! [&_button]:bg-transparent! [&_button]:text-[#d6e7ea]! [&_button]:shadow-none! [&_button:hover]:bg-white/10! [&_button:is([aria-current=page]:not([data-underlay]),[aria-pressed=true],[aria-expanded=true])]:bg-(--mint)! [&_button:is([aria-current=page]:not([data-underlay]),[aria-pressed=true],[aria-expanded=true])]:text-(--ink)! [&_.quick-icon]:block! [&_.traffic-count]:absolute! [&_.traffic-count]:top-0! [&_.traffic-count]:right-[max(0px,calc(50%-26px))]! [&_.traffic-count]:min-w-4! [&_.traffic-count]:min-h-4! [&_.traffic-count]:text-[10px]! [&_.traffic-reported]:hidden!" aria-label="Quick navigation">
      {#each quickLinks as [destination, Icon]}
        {#if destination === 'Routes'}
          <button class="quick-link" aria-label={routeOnChart ? 'Back to Routes' : routing ? 'Close Routes' : 'Open Routes'}
            aria-pressed={routing} onclick={() => routeOnChart ? backToRoutes() : routing ? leaveRoute() : openRouting()}>
            <Icon size={20} aria-hidden="true" />Routes
          </button>
        {:else}
        <button class="quick-link" aria-label={'Open ' + destination} aria-current={page === destination && !showTraffic && !routing ? 'page' : undefined}
          onclick={() => selectPage(destination)}>
          <Icon size={20} aria-hidden="true" />{destination}
        </button>
        {/if}
      {/each}
      <button
        class="traffic-toggle"
        aria-pressed={showTraffic}
        aria-label={trafficLabel}
        onclick={() => {
          if (showTraffic && !expanded) openPage('Chart');
          else openTraffic();
        }}
      >
        <pageIcons.Traffic class="quick-icon" size={20} aria-hidden="true" />Traffic{' '}
        {#if trafficCounts.danger || trafficCounts.caution}
          <span class="traffic-count" data-assessment={trafficCounts.danger ? 'danger' : 'caution'}
          >{trafficCounts.danger + trafficCounts.caution}</span>
        {:else}<span class="traffic-reported"> · {activeTargets.length}</span>{/if}
      </button>
      <HelmPages origin="More" bind:menu current={destination} {night} {now} select={selectPage} {changeDisplay}/>
    </nav>
    {#if instruments}
    <button class="panel-toggle" aria-label="Full chart" onclick={() => {openPage('Chart'); expanded = !phone.current}}><PanelRightClose size={18}/> Full chart</button>
    {:else if !routing && !showTraffic}
    <button class="panel-toggle" aria-expanded={!expanded} title={expanded ? "Show panel" : "Full chart"} onclick={togglePanel}>
      {#if expanded}<PanelRightOpen size={18} />
        {page === 'Chart'
          ? routing ? 'Dock editor' : showTraffic ? 'AIS traffic' : 'Instruments'
          : page}{:else}<PanelRightClose size={18} /> Full chart{/if}
    </button>
    {/if}
  </footer>
  {/if}
</main>

{#snippet mobileDock()}
  <ChartDock {speed} depth={currentNumber(depthPath)} {status} current={!!position && fresh(positionPath)}
    course={courseRadians} heading={currentNumber('navigation.headingTrue')}
    wind={currentNumber('environment.wind.speedTrue')} direction={currentNumber('environment.wind.directionTrue')}
    hasPosition={!!position || !!lastFix} oncenter={()=>seaMap?.recenter()}
    onweather={()=>openPage('Weather')} onshow={()=>{expanded=false;controlsOpen=true}} />
{/snippet}
{#snippet pagePicker()}
  <HelmPages origin="Pages" bind:menu current={destination} {night} {now} select={selectPage} {changeDisplay}/>
{/snippet}