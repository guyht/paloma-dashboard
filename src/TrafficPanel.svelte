<script lang="ts">
  import CopyMmsi from './CopyMmsi.svelte';
  import { Star, Volume2, VolumeX } from '@lucide/svelte';
  import type { BrowserAudio } from './browser-audio.svelte';
  import { aisLostAfter } from './ais-lifetime';
  import LostTraffic from './LostTraffic.svelte';
  import TrafficFilters from './TrafficFilters.svelte';
  import TrafficAlertLog from './TrafficAlertLog.svelte';
  import RelativeMotionPlot from './RelativeMotionPlot.svelte';
  import type { TrafficLogEntry } from './traffic-log';
  import WatchedTraffic from './WatchedTraffic.svelte';
  import type { WatchedContact } from './watched-traffic';
  import { filterTraffic, type TrafficFilterSettings } from './traffic-filters';
  import {
    recent,
    formatTrafficDistance,
    nearbyTrackCrossing,
    type TrafficOrder,
    type TrafficPreset,
    trafficPresetNames,
    trafficLimitSummary,
    trafficAssessmentLabels,
    targetState,
    type Point,
    type TrafficContact,
    type Target,
  } from './traffic';
  import { formatReading } from './telemetry';
  let {
    contacts,
    alarmsOff, setAlarms,
    audio,
    log,
    logUnavailable,
    lost,
    lostTrafficClearedAt,
    onclearlost,
    watched,
    ontogglewatch,
    filters,
    onfilters,
    vectorMinutes = $bindable(),
    order = $bindable(),
    preset,
    onpreset,
    now,
    own,
    ownSpeed,
    selected,
    onselect,
    onlocate,
    onclose,
  }: {
    contacts: TrafficContact[];
    alarmsOff: boolean; setAlarms: (minutes:number)=>void;
    audio: BrowserAudio;
    log: TrafficLogEntry[];
    logUnavailable: boolean;
    lost: Target[];
    lostTrafficClearedAt: number;
    onclearlost: () => void;
    watched: WatchedContact[];
    ontogglewatch: (contact: WatchedContact) => void;
    filters: TrafficFilterSettings;
    onfilters: (filters: TrafficFilterSettings) => void;
    vectorMinutes: number;
    order: TrafficOrder;
    preset: TrafficPreset;
    onpreset: (preset: TrafficPreset) => void;
    now: number;
    own?: Point;
    ownSpeed?: number;
    selected: string;
    onlocate: (position: Point) => void;
    onselect: (id: string) => void;
    onclose: () => void;
  } = $props();
  const shownContacts = $derived(filterTraffic(contacts, filters));
  const shownLost = $derived(
    lost.filter(
      (contact) => contact.time + aisLostAfter > lostTrafficClearedAt,
    ),
  );
  const selectedIndex = $derived(
    shownContacts.findIndex((row) => row.target.id === selected),
  );
  const current = $derived(contacts.find((row) => row.target.id === selected));
  const target = $derived(current?.target);
  const watching = $derived(watched.some((entry) => entry.id === target?.id));
  const metrics = $derived(current?.metrics);
  const crossing = $derived(nearbyTrackCrossing(metrics, preset, ownSpeed));
  const approachReason = $derived(
    !own
      ? 'Own vessel position unavailable'
      : target && !recent(target.time, now)
        ? 'Contact position expired'
        : metrics?.reason,
  );
  const minutesToApproach = (seconds: number | undefined) =>
    seconds === undefined
      ? '—'
      : seconds === 0
        ? 'now'
        : seconds < 60
          ? '<1 min'
          : Math.round(seconds / 60) + ' min';
  function rangeTrend(rate: number | undefined) {
    if (rate === undefined) return '—';
    const knots = formatReading(Math.abs(rate), 'kn');
    if (knots === '0.0') return 'Steady · 0.0 kn';
    return (rate < 0 ? 'Closing' : 'Opening') + ' · ' + knots + ' kn';
  }
  function motionReading(
    value: number | undefined,
    unit: string,
    time: number | undefined,
    at: number,
  ) {
    if (value !== undefined)
      return formatReading(value, unit) + (unit === 'kn' ? ' kn' : unit);
    if (time !== undefined && time <= at && !recent(time, at)) {
      return '— · report ' + Math.floor((at - time) / 60000) + ' min ago';
    }
    return '—';
  }
  function formatTurn(rate: number | undefined) {
    if (rate === undefined) return '—';
    const degreesPerMinute = ((Math.abs(rate) * 180 * 60) / Math.PI).toFixed(1);
    if (degreesPerMinute === '0.0') return '0.0°/min';
    return degreesPerMinute + '°/min ' + (rate > 0 ? 'starboard' : 'port');
  }
  const readings = $derived(
    target
      ? [
          ...(target.positionSource
            ? [['Position source', target.positionSource]]
            : []),
          ...(target.aisClass ? [['AIS class', target.aisClass]] : []),
          ['Reported navigation status', target.navigationState ?? '—'],
          ['Rate of turn', formatTurn(target.turnRate)],
          ['Reported destination', target.destination ?? '—'],
          [
            'Reported ETA',
            target.eta === undefined
              ? '—'
              : new Date(target.eta)
                  .toISOString()
                  .slice(0, 16)
                  .replace('T', ' ') + ' UTC',
          ],
          ['Range', formatTrafficDistance(metrics?.range)],
          ['Range trend', rangeTrend(metrics?.rangeRate)],
          [
            'Bearing true',
            metrics?.bearing === undefined
              ? '—'
              : (Math.round(metrics.bearing) % 360) + '°T',
          ],
          ...(approachReason
            ? [['Closest approach unavailable', approachReason]]
            : []),
          ...(crossing
            ? [
                [
                  'Projected crossing',
                  `${formatTrafficDistance(Math.abs(crossing.aheadMetres))} ${crossing.aheadMetres >= 0 ? 'ahead' : 'astern'} · ${minutesToApproach(crossing.seconds)}`,
                ],
              ]
            : []),
          ['Speed', motionReading(target.speed, 'kn', target.speedTime, now)],
          [
            'Course over ground',
            motionReading(target.course, '°T', target.courseTime, now),
          ],
          [
            'True heading',
            target.heading === undefined
              ? '—'
              : formatReading(target.heading, '°T') + '°T',
          ],
          ...[
            ['Length overall', target.lengthOverall],
            ['Beam', target.beam],
            ['Reported draft', target.currentDraft],
          ].flatMap(([label, metres]) =>
            typeof metres === 'number'
              ? [[label, metres.toFixed(1) + ' m']]
              : [],
          ),
        ]
      : [],
  );
</script>

<aside class="traffic-panel" aria-label="AIS traffic">
  <div class="panel-heading">
    <h1>AIS traffic</h1>
    <div class="traffic-actions">
      <button
        type="button"
        aria-pressed={!!audio.context}
        aria-label={audio.context
          ? 'Disable traffic sound'
          : 'Enable traffic sound'}
        title={audio.context ? 'Disable traffic sound' : 'Enable traffic sound'}
        onclick={audio.toggle}
      >
        {#if audio.context}<Volume2
            size={20}
            aria-hidden="true"
          />{:else}<VolumeX size={20} aria-hidden="true" />{/if}
      </button>
      <button onclick={onclose}>Instruments</button>
    </div>
  </div>
  <div class="alarm-options">
    <button aria-pressed={!alarmsOff} onclick={()=>setAlarms(alarmsOff?0:-1)}>AIS alarms {alarmsOff?'off':'on'}</button>
    <select aria-label="Pause AIS alarms" onchange={e=>{setAlarms(Number(e.currentTarget.value));e.currentTarget.value=''}}>
      <option value="" disabled selected>Pause for…</option>
      {#each [15,30,60] as m}<option value={m}>{m} min</option>{/each}
    </select>
  </div>
  {#if audio.context || audio.unavailable}<p
      role="status"
      class="traffic-limit-summary"
    >
      {audio.running
        ? 'Traffic sound enabled'
        : audio.context
          ? 'Traffic sound paused'
          : 'Traffic sound unavailable'}
    </p>{/if}
  <label class="vector-duration">
    Course vectors
    <select bind:value={vectorMinutes}>
      <option value={0}>Off</option>
      {#each [3, 6, 12] as minutes}
        <option value={minutes}>{minutes} min</option>
      {/each}
    </select>
  </label>
  <label class="vector-duration">
    Sort contacts
    <select bind:value={order}>
      <option value="priority">Alert priority</option>
      <option value="cpa">Closest approach</option>
      <option value="range">Current range</option>
      <option value="seconds">Time to CPA</option>
    </select>
  </label>
  <label class="vector-duration">
    Traffic limits
    <select
      value={preset}
      onchange={(event) => onpreset(event.currentTarget.value as TrafficPreset)}
    >
      {#each Object.entries(trafficPresetNames) as [key, label]}
        <option value={key}>{label}</option>
      {/each}
    </select>
  </label>
  <p class="traffic-limit-summary">{trafficLimitSummary(preset, ownSpeed)}</p>
  <TrafficFilters
    {filters}
    {onfilters}
    shown={shownContacts.length}
    received={contacts.length}
  />
  <div class="contact-list" role="group" aria-label="Reported contacts">
    {#each shownContacts as { target: entry, metrics: approach, assessment, motion } (entry.id)}
      <button
        class="target-row"
        aria-pressed={entry.id === selected}
        onclick={() => onselect(entry.id)}
      >
        <span class="identity">
          <strong>{entry.name}</strong><small>{motion}</small>
          <small class="traffic-assessment" data-assessment={assessment}>
            {trafficAssessmentLabels[assessment]}
          </small>
        </span>
        <small>
          Range {formatTrafficDistance(approach?.range)} · CPA {formatTrafficDistance(
            approach?.cpa,
          )} · TCPA {minutesToApproach(approach?.seconds)}
        </small>
      </button>
    {:else}<p>
        {contacts.length
          ? 'No contacts match the filters'
          : 'Awaiting vessel reports'}
      </p>{/each}
  </div>
  <WatchedTraffic
    {watched}
    {contacts}
    {lost}
    {onselect}
    onremove={ontogglewatch}
  />
  <LostTraffic contacts={shownLost} {now} onclear={onclearlost} />
  <TrafficAlertLog entries={log} sessionOnly={logUnavailable} />
  {#if target && current}
    <section class="instrument-group">
      <h2>{target.name}</h2>
      <p class="traffic-assessment" data-assessment={current.assessment}>
        {trafficAssessmentLabels[current.assessment]}
      </p>
      {#if current.holdingAlert}<p class="traffic-limit-summary">
          Holding alert while the encounter clears
        </p>{/if}
      {#if selectedIndex >= 0 && shownContacts.length > 1}
        <div
          class="contact-navigation"
          role="group"
          aria-label="Browse contacts"
        >
          <button
            disabled={selectedIndex === 0}
            onclick={() => onselect(shownContacts[selectedIndex - 1].target.id)}
          >
            Previous contact
          </button>
          <span>{selectedIndex + 1} of {shownContacts.length}</span>
          <button
            disabled={selectedIndex === shownContacts.length - 1}
            onclick={() => onselect(shownContacts[selectedIndex + 1].target.id)}
          >
            Next contact
          </button>
        </div>
      {/if}
      <dl class="approach-key">
        <div>
          <dt>CPA</dt>
          <dd>{formatTrafficDistance(metrics?.cpa)}</dd>
        </div>
        <div>
          <dt>TCPA</dt>
          <dd>{minutesToApproach(metrics?.seconds)}</dd>
        </div>
      </dl>
      {#if metrics?.track}<RelativeMotionPlot track={metrics.track} />{/if}
      <p>
        {[
          target.shipType,
          target.callsign,
          target.mmsi && 'MMSI ' + target.mmsi,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p>
        {targetState(target, now)} · Position {Math.max(
          0,
          Math.floor((now - target.time) / 1000),
        )} s ago
      </p>
      <button onclick={() => target && onlocate(target.position)}>
        {targetState(target, now) === 'Stale fix'
          ? 'Center on last reported position'
          : 'Center on contact'}
      </button>
      {#if target.mmsi}
        {#key target.id + ':' + target.mmsi}
          <CopyMmsi mmsi={target.mmsi} />
        {/key}
      {/if}
      <button
        class="watch-contact"
        aria-pressed={watching}
        onclick={() => target && ontogglewatch(target)}
      >
        <Star
          size={20}
          fill={watching ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
        Watch contact
      </button>
      <dl>
        {#each readings as [name, value]}
          <div>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>{/each}
      </dl>
      <p class="traffic-limit-summary">
        AIS advisory only. Keep a visual watch.
      </p>
    </section>{/if}
</aside>

<style>
  .approach-key {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .approach-key dd {
    font-size: 1.25rem;
    font-weight: 650;
  }
  .traffic-actions {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .traffic-actions button:first-child {
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
  }
  .watch-contact {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-block: 4px;
  }
  .contact-navigation {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .contact-navigation button:disabled {
    opacity: 0.55;
  }
  .contact-list {
    max-height: 32dvh;
    overflow-y: auto;
    padding: 2px;
  }
  .target-row {
    display: grid;
    gap: 4px;
    text-align: left;
    justify-content: stretch;
  }
  .identity {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    overflow-wrap: anywhere;
  }
  .target-row small {
    font-weight: 500;
  }

  .vector-duration {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 10px 0;
  }
  select {
    min-height: 44px;
    font: inherit;
    padding: 0 8px;
  }
</style>
