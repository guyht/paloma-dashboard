<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { PanelRightClose, PanelRightOpen } from '@lucide/svelte';
  import { appendTrends, appendSounding, minimumObservedDepth, type Sounding, type Trends } from './instrument-trends';
  import UnderwayStrip from './UnderwayStrip.svelte';
  import InstrumentRail from './InstrumentRail.svelte';
  import AnchorWatch from './AnchorWatch.svelte';
  import type { Watch } from './anchor';
  import type { SwingHistory } from './anchor-swing';
  import { RouteEditor, type RouteSnapMark } from './routes.svelte';
  import TimeAxis from './TimeAxis.svelte';
  import type { SatelliteImage } from './satellite';
  import LightningOverlay from './LightningOverlay.svelte';
  import type { ObservationLayer } from './observations';
  import RadarAxis from './RadarAxis.svelte';
  import WeatherPanel from './WeatherPanel.svelte';
  import type { TideStation } from './tides';
  import TidePanel from './TidePanel.svelte';
  import PassagePanel from './PassagePanel.svelte';
  import { weatherDisplay, type Field, type Overlay } from './weather';
  import type { WeatherCoast } from './weather-coast';
  import { Cloud, Ellipsis, Gauge, Map as MapIcon, Menu, Radar, Route } from '@lucide/svelte';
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
  const pages = [
    'Chart',
    'Boat',
    'Weather',
    'Tides',
    'Waypoints',
    'Chart notes',
    'History',
    'Energy',
    'Vessel',
  ] as const;
  let page = $state<(typeof pages)[number]>('Chart'),
    menu = $state(false),
    satellite = $state.raw<SatelliteImage>(),
    strikes = $state.raw<Point[]>([]),
    overlay = $state.raw<Overlay | null>(null),
    picked = $state<Point>();
  import { ChartSession } from './chart-session.svelte';
  const session = new ChartSession();
  const maps = $state<ReturnType<typeof SeaMap>[]>([]);
  const seaMap = $derived(maps[0]);
  let routing = $state(false);
  let expanded = $state(false);
  let splitRatio = $state(50);
  let workspaceHeight = $state(0);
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
  let pageList = $state<HTMLDivElement>();
  let anchorPanel = $state<ReturnType<typeof AnchorWatch>>();
  async function toggleMore() {
    menu = !menu;
    if (menu) {
      await tick();
      pageList?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    }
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
    if (
      target.closest(
        '.maplibregl-canvas, canvas, input, select, textarea, .plot, .bd-bars, .bd-bar, .quick-pages, .time-axis',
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

  function openPage(destination: (typeof pages)[number]) {
    session.resetMeasure();
    session.inspection = undefined;
    offset = 0;
    timelineOrigin = undefined;
    timelinePlaying = false;
    report = '';
    forecastHours = 48;
    reviewRoute = undefined;
    page = destination;
    menu = false;
    showTraffic = false;
    expanded = false;
    routing = false;
  }
  function scrub(hours: number) {
    if (hours < 0 && (page === 'Weather' || selectedInstant === undefined)) {
      historyLightning = weatherPanel?.lightningLayer();
      historyField = weatherPanel?.activeField() ?? weatherViews[mode].field;
    }
    offset = hours;
    timelineOrigin = hours === 0 ? undefined : (timelineOrigin ?? Date.now());
    page = hours < 0 ? 'History' : 'Weather';
  }
  // Keep the chart usable when Signal K resources are unavailable.
  // The editor reports catalogue errors and offers a retry.
  onMount(() => { void session.refreshRoutes().catch(() => {}); });
  function openRouting() {
    const full = expanded && page === 'Chart';
    openPage('Chart');
    expanded = full;
    routing = true;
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
    editor.operation = 'append';
    editor.selected = -1;
    if (!editor.dirty) editor.load();
    reviewRoute = undefined;
    routing = false;
  }
  function routeKey(event: KeyboardEvent) {
    if (session.measuring && event.key === 'Escape' && !menu && !event.defaultPrevented &&
        !session.preview && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      if (session.movingEndpoint) session.movingEndpoint = undefined;
      else session.resetMeasure();
      return;
    }
    if (page === 'Weather' && event.key === 'Escape' && !menu && !session.measuring &&
        !document.querySelector('dialog[open]') && !event.defaultPrevented) {
      if (report) report = '';
      else picked = undefined;
      return;
    }
    if (
      !routing ||
      event.defaultPrevented ||
      event.isComposing ||
      editor.busy ||
      menu ||
      document.querySelector('dialog[open]')
    )
      return;
    if (event.key === 'Escape') {
      if (session.measuring || session.routePreview) return;
      if (editor.operation !== 'append') editor.operation = 'append';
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
  let mode = $state<'Sail' | 'Anchor'>('Sail');
  let weatherViews = $state({
    Sail: weatherDisplay('wind'),
    Anchor: weatherDisplay('swell'),
  });
  let anchorMode = $derived(mode === 'Anchor');
  const quickLinks = $derived([
    ['Chart', MapIcon],
    ['Boat', Gauge],
    ['Routes', Route],
    ['Weather', Cloud],
  ] as const);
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
  function selectTarget(id: string) {
    openTraffic();
    selected = id;
    void inspectContact?.(id);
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
  onMount(() => notes.connect());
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
<main class:night>
  <div>
    <header>
      <strong>PALOMA <i>//</i> HELM</strong>
      <nav aria-label="Workspace">
        {#each ['Sail', 'Anchor'] as const as tab}
          <button
            aria-pressed={mode === tab}
            onclick={() => {
              openPage('Chart');
              mode = tab;
              if (tab === 'Anchor') anchorPanel?.focusWatch();
            }}
          >
            {tab}
          </button>
        {/each}
      </nav>
      {#if page === 'History'}<span class="history-banner">
          Viewing history
        </span>{/if}
      <span class="connection" class:live={status === 'Connected'}>
        Signal K · {status}
      </span><time>
        {new Date(now).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })}
      </time>
      <button
        class="menu-trigger"
        aria-label="Pages"
        aria-expanded={menu}
        onclick={() => (menu = !menu)}
      >
        <Menu size={20} />
      </button>
      {#if menu}<div class="pages" bind:this={pageList} aria-label="Dashboard pages">
          {#each pages as destination}<button
              aria-pressed={page === destination}
              onclick={() => openPage(destination)}
            >
              {destination}
            </button>{/each}
          <button
            aria-pressed={night}
            onclick={() => {
              night = !night;
              try {
                localStorage.setItem('paloma-night', night ? '1' : '0');
              } catch {}
              menu = false;
            }}
          >
            {night ? 'Day display' : 'Night display'}
          </button>
        </div>{/if}
    </header>
    <AnchorWatch
      bind:this={anchorPanel}
      active={anchorMode}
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
  </div>
  {#if page === 'Boat'}
  <div role="group" class="screen-boat" onpointerdown={deckDown} onpointerup={deckUp} onpointercancel={() => (swipe = null)}>
    <BoatDashboard {now} {vessel} />
  </div>
  {:else}
  <div role="group" class="workspace" bind:clientHeight={workspaceHeight}
    style:--workspace-height={workspaceHeight + 'px'} class:measuring={session.measuring} class:routing={routing} class:timed={page === "Weather" || page === "History"} class:expanded onpointerdown={deckDown} onpointerup={deckUp} onpointercancel={() => (swipe = null)}>
    <div class="map-deck" class:comparison style:--ratio={splitRatio+'%'}>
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
      reviewPoints={routing && reviewRoute ? passagePoints : undefined}
      {snapMarks}
      onroutepick={pickRoute}
      routeLayer={page === 'Chart' && !routing && !showTraffic && !anchorMode}
      planning={routing && !reviewRoute}
      browseTracks={page === 'History' && selectedInstant === undefined}
      onrecordpick={(index) => historyPanel?.seek(index)}
      tideSite={page === 'Tides' ? tideSite : undefined}
      {replay}
      {cursor}
      satelliteOpacity={weatherViews[mode].satelliteOpacity}
      satellite={page === 'Weather' && !report ? satellite : undefined}
      strikes={(page === 'Weather' && !report) || (page === 'History' && selectedInstant !== undefined) ? strikes : []}
      overlay={(page === 'Weather' && !report) || (page === 'History' && selectedInstant)
        ? overlay
        : null}
      weather={page === 'Weather'}
      fieldMenu={expanded && page === 'Weather' ? weatherPanel?.fieldMenu() : undefined}
      onfield={(field) => weatherViews[mode] = { ...weatherViews[mode], field }}
      showObservations={page === 'Chart' || (page === 'Weather' && (report === 'Radar' || (!report && offset === 0)))}
      oncoast={coast => (weatherCoast = coast)}
      weatherPoint={page === 'Weather' && !report && offset >= 0 ? picked : undefined}
      onpick={(p) => { if (!report || report === 'Stations') picked = p; }}
      {course}
      {editor}
      {vectorMinutes}
      selectedContactId={showTraffic ? selected : undefined}
      targets={page === 'Weather' && !weatherViews[mode].traffic ? [] : activeTargets}
      {trafficById}
      watched={watchedContacts}
      ontogglewatch={toggleTrafficWatch}
      {trafficUsesRange}
      showRoute={page !== 'Weather' || weatherViews[mode].route}
      showWaypoints={page !== 'Weather' || weatherViews[mode].waypoints}
      {now}
      onselect={selectTarget}
      {watch}
      {outsideBy}
      swingHistory={page === 'Chart' ? swingHistory : undefined}
      {anchorMode}
      {lastFix}
      {position}
      fresh={!!position && fresh(positionPath)}
      {speed}
      sailChart={mode === 'Sail' && page === 'Chart' && !routing}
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
    </div>
    <div class="panel-slot"  hidden={expanded && !routing && page !== "Weather" && page !== "History"}>
      {#if page === 'Energy' || page === 'Vessel'}{#key page}<SystemsPanel
            energy={page === 'Energy'}
            ondashboard={() => openPage('Boat')}
            position={fresh(positionPath) ? position : undefined}
            {vessel}
            {now}
          />{/key}
      {:else if page === 'History' || page === 'Weather'}
        <aside
          class="plan-panel weather-panel"
          aria-label={page === 'History'
            ? 'Recorded tracks'
            : 'Weather forecast'}
        >
          {#if page === 'Weather' && report}
            {#if report === 'Radar' && session.radar && now < session.radar.expires}
              <RadarAxis {session} {now} close={() => report = ''}/>
            {:else}
              <section class="time-axis report-bar" aria-label="Observations">
                <span>{report} · {report === 'Radar' ? (session.radarPending ? 'Loading scans…' : 'No recent scans') : 'Latest observations'}</span>
                <button aria-label="Forecast" onclick={() => report = ''}>Back to forecast{offset ? ' · +' + offset + ' h' : ''}</button>
              </section>
            {/if}
          {:else}
          <TimeAxis {now} {offset} {forecastHours} instant={selectedInstant} bind:playing={timelinePlaying} onchange={scrub} />
          {/if}
          <div class="time-inspector plan-panel" hidden={expanded}>
          <div class="panel-heading">
            <h1>{page === 'History' ? 'Recorded tracks' : 'Weather'}</h1>
            {#if page === 'History'}<button
                onclick={() => {
                  openPage('Chart');
                  seaMap.recenter();
                }}
              >
                Back to live
              </button>{/if}
          </div>
          {#if page === 'History'}
            {#if selectedInstant !== undefined && historyLightning}
              <LightningOverlay
                layer={historyLightning}
                enabled={weatherViews[mode].lightning}
                onchange={(lightning) => weatherViews[mode] = { ...weatherViews[mode], lightning }}
                {now}
                instant={selectedInstant}
                onpoints={(points) => strikes = points}
              />
            {/if}
            <HistoryPanel
              bind:this={historyPanel}
              coast={weatherCoast}
              field={historyField ?? weatherViews[mode].field}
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
              bind:this={weatherPanel} bind:report onreport={() => timelinePlaying = false}
              {session} onhour={h=>{timelinePlaying=false;scrub(h)}} measuredWind={currentNumber('environment.wind.speedTrue')}
              coast={weatherCoast}
              onsatellite={(image) => (satellite = image)}
              onpoints={(points) => (strikes = points)}
              display={weatherViews[mode]}
              onchange={(patch) => {
                weatherViews[mode] = { ...weatherViews[mode], ...patch };
              }}
              {now}
              instant={selectedInstant}
              timelineReference={timelineOrigin ?? now}
              onhorizon={hours => (forecastHours = hours)}
              point={picked ?? (fresh(positionPath) ? position : undefined)}
              onresetpoint={picked ? () => (picked = undefined) : undefined}
              onselectspot={(point) => {
                picked = point;
                seaMap.centerOnPoint(point);
              }}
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
      {:else if routing && reviewRoute}<PassagePanel {session} onexit={leaveRoute} activeRouteHref={course?.id} {now} bind:speed={planningSpeed}
          onroute={(points) => (passagePoints = points)}
          preferredRoute={reviewRoute}
          draftChanged={editor.dirty && editor.id===reviewRoute}
          editorBusy={editor.busy}
          onedit={async (id, route) => {
            reviewRoute = undefined;
            await tick();
            planPanel?.openRoute(id, route);
          }}
        />
      {:else if routing}<PlanPanel
          onexit={leaveRoute}
          bind:this={planPanel}
          compact={expanded}
          onreview={id => { expanded = false; reviewRoute = id; }}
          {session} activeRoute={course?.id}
          {editor}
          onsnapmarks={(marks) => snapMarks = marks}
          onfit={() => seaMap.fitRoute()}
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
          onlocate={(point) => seaMap.centerOnPoint(point)}
          onclose={() => (showTraffic = false)}
        />{:else}<InstrumentRail {vessel}
          {speed}
          {courseRadians}
          course={mode === 'Sail' ? course : null}
          position={fresh(positionPath) ? position : undefined}
          {samples}
          {fresh}
          {trends}
          depthMinimum={minimumObservedDepth(soundings, now)}
          {now}
        />{/if}
    </div>
  </div>
  {/if}
  <footer onpointerdown={deckDown} onpointerup={deckUp} onpointercancel={() => (swipe = null)}>
    <div>
      <small>GPS FIX</small><b>
        {position && fresh(positionPath)
          ? 'Current'
          : position
            ? 'Stale'
            : 'Waiting'}
      </b>
    </div>
    {#if expanded && page === 'Chart'}
      <UnderwayStrip {speed} course={courseRadians} depth={currentNumber(depthPath)}
        wind={currentNumber('environment.wind.speedTrue')} direction={currentNumber('environment.wind.directionTrue')} />
    {:else}
    <div class="coords">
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
    <nav class="quick-pages" aria-label="Quick navigation">
      {#each quickLinks as [destination, Icon]}
        {#if destination === 'Routes'}
          <button class="quick-link" aria-label={routing ? 'Close Routes' : 'Open Routes'}
            aria-pressed={routing} onclick={() => routing ? leaveRoute() : openRouting()}>
            <Icon size={20} aria-hidden="true" />Routes
          </button>
        {:else}
        <button class="quick-link" aria-label={'Open ' + destination} aria-current={page === destination && !showTraffic ? 'page' : undefined}
          onclick={() => openPage(destination)}>
          <Icon size={20} aria-hidden="true" />{destination}
        </button>
        {/if}
      {/each}
      <button
        class="traffic-toggle"
        aria-pressed={showTraffic && !expanded}
        aria-label={trafficCounts.danger || trafficCounts.caution
          ? `Traffic ${trafficCounts.danger + trafficCounts.caution} · ${trafficCounts.danger} danger, ${trafficCounts.caution} caution`
          : `Traffic · ${activeTargets.length} reported`}
        onclick={() => {
          if (showTraffic && !expanded) openPage('Chart');
          else openTraffic();
        }}
      >
        <Radar class="quick-icon" size={20} aria-hidden="true" />Traffic{' '}
        {#if trafficCounts.danger || trafficCounts.caution}
          <span class="traffic-count" data-assessment={trafficCounts.danger ? 'danger' : 'caution'}
          >{trafficCounts.danger + trafficCounts.caution}</span>
        {:else}<span class="traffic-reported"> · {activeTargets.length}</span>{/if}
      </button>
      <button class="quick-link" aria-label="More" aria-expanded={menu} onclick={toggleMore}>
        <Ellipsis size={20} aria-hidden="true" />More
      </button>
    </nav>
    {#if page === 'Boat'}
    <button class="panel-toggle" onclick={() => {openPage('Chart'); expanded=true}}><PanelRightClose size={18}/> Full chart</button>
    {:else}
    <button class="panel-toggle" aria-expanded={!expanded} onclick={() => {session.split=false; expanded = !expanded}}>
      {#if expanded}<PanelRightOpen size={18} />
        {page === 'Chart'
          ? routing ? 'Dock editor' : showTraffic ? 'AIS traffic' : 'Instruments'
          : page}{:else}<PanelRightClose size={18} /> Full chart{/if}
    </button>
    {/if}
  </footer>
</main>
