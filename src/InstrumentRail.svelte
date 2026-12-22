<script lang="ts">
  import {
    apparentAnglePath,
    depthPath,
    windDirectionPath,
    crossTrackPaths,
    houseChargePath,
    visibleInstrumentGroups,
    formatReading,
    type Samples,
  } from './telemetry';
  import { energyReadings } from './energy-readings.svelte';
  import { analyseEnergy, solarPower, solarYield } from './house-energy';
  import { recordingInterval } from './records';
  import DepthDetails from './DepthDetails.svelte';
  import WindHistory from './WindHistory.svelte';
  import WindRose from './WindRose.svelte';
  import InstrumentTrend from './InstrumentTrend.svelte';
  import { trendPath, type Trends } from './instrument-trends';
  import {
    formatLegDistance,
    formatTrueBearing,
    waypointTravelSeconds,
  } from './navigation';
  import { leg } from './routes.svelte';
  import type { Course } from './course';
  import type { Point } from './traffic';
  let {
    vessel,
    speed,
    courseRadians,
    course,
    position,
    samples,
    fresh,
    trends,
    depthMinimum,
    now,
  }: {
    vessel: string;
    speed?: number;
    courseRadians?: number;
    course: Course | null;
    position?: Point;
    samples: Samples;
    trends: Trends;
    depthMinimum?: number;
    now: number;
    fresh: (path: string) => boolean;
  } = $props();
  const history = energyReadings(() => vessel, 0);
  const minute = $derived(Math.floor(now / 60000) * 60000);
  const today = $derived(
    analyseEnergy(
      history.rows,
      minute,
      history.remote ? 300000 : recordingInterval,
    ).days[6],
  );
  const solar = $derived(
    Object.entries(samples)
      .filter(
        ([path]) =>
          path.startsWith('electrical.') &&
          (fresh(path) || path.endsWith('.yieldToday')),
      )
      .map(([path, node]) => ({ path, ...node })),
  );
  const watts = $derived(solarPower(solar, now));
  const yieldToday = $derived(solarYield(solar, now));
  const production = $derived(yieldToday ?? today.production);
  const windSpeed = 'environment.wind.speedTrue';
  const trueSpeed = $derived(
    fresh(windSpeed) ? formatReading(samples[windSpeed]?.value, 'kn') : '—',
  );
  const destination = $derived(course?.next);
  const nextLeg = $derived(
    position && destination ? leg(position, destination) : undefined,
  );
  const routeProgress = $derived.by(() => {
    if (!course?.id) return;
    const details = [course.name];
    if (course.index !== undefined)
      details.push(`Waypoint ${course.index + 1} of ${course.points.length}`);
    if (nextLeg && course.afterNextNm !== undefined)
      details.push(
        `${(nextLeg.nm + course.afterNextNm).toFixed(2)} nm remaining`,
      );
    return details.join(' · ');
  });
  const crossTrack = $derived.by(() => {
    for (const [method, path] of crossTrackPaths) {
      const metres = samples[path]?.value;
      if (
        fresh(path) &&
        typeof metres === 'number' &&
        Number.isFinite(metres)
      ) {
        const magnitude = Math.abs(metres);
        const distance =
          magnitude < 18.52
            ? magnitude.toFixed(1) + ' m'
            : (magnitude / 1852).toFixed(2) + ' nm';
        return {
          method,
          label:
            metres === 0
              ? 'On track'
              : distance + (metres < 0 ? ' to port' : ' to starboard'),
        };
      }
    }
  });
  const seconds = $derived(
    nextLeg &&
      waypointTravelSeconds(nextLeg.nm, nextLeg.bearing, speed, courseRadians),
  );
  const arrival = $derived(
    seconds === undefined ? undefined : new Date(now + seconds * 1000),
  );
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
  });
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
</script>

<aside aria-label="Instruments">
  {#if destination}
    <section class="next-waypoint deck:py-1! deck:gap-y-0! deck:gap-x-2!" aria-label="Next waypoint">
      <h2>{course?.nextName || 'Next waypoint'}</h2>
      {#if nextLeg}
        <b>{formatLegDistance(nextLeg.nm)}</b>
        <span>
          {nextLeg.nm > 0 ? formatTrueBearing(nextLeg.bearing) : 'At waypoint'}
        </span>
      {:else}
        <span>Awaiting position</span>
      {/if}
      {#if routeProgress}
        <small class="waypoint-detail route-progress">{routeProgress}</small>
      {/if}
      {#if nextLeg && crossTrack}
        <small class="waypoint-detail">
          Cross-track error · {crossTrack.label} · {crossTrack.method}
        </small>
      {/if}
      {#if arrival && Number.isFinite(arrival.getTime())}
        <small class="waypoint-arrival waypoint-detail">
          ETA {day.format(arrival)} · {clock.format(arrival)} UTC at current closing
          speed
        </small>
      {/if}
    </section>
  {/if}
  <div role="group" aria-label="Instrument values" class="readings">
    {#each visibleInstrumentGroups(samples, false) as group}
      <section class="instrument-group rounded-xl!" class:wind={group.title === 'Wind'}>
        <h2>{group.title}</h2>
        <div class="group-values">
          {#each group.channels as [name, path, unit]}
            {@const reading = fresh(path)
              ? formatReading(samples[path]?.value, unit)
              : '—'}
            {@const line =
              trends[path]?.length &&
              now - trends[path][0].time >= 10000 &&
              reading !== '—'
                ? trendPath(path, trends[path], now)
                : ''}
            {@const reportSource = samples[path]?.source}
            {@const age = Math.max(
              0,
              Math.floor((now - (samples[path]?.time ?? now)) / 1000),
            )}
            {@const status =
              reading !== '—'
                ? age + ' s ago'
                : !samples[path]
                  ? 'Awaiting source'
                  : fresh(path)
                    ? 'Unavailable'
                    : 'Stale'}
            <article data-path={path}>
              <h3>{name}</h3>
              <div class="reading">
                <b>{reading}</b><small>
                  {path === apparentAnglePath ? '' : unit}
                </small>
              </div>
              {#if path === windDirectionPath && reading !== '—'}
                <div class="rose">
                  <WindRose direction={reading} speed={trueSpeed} />
                </div>
              {/if}
              {#if path === houseChargePath && reading !== '—'}
                <meter
                  min="0"
                  max="100"
                  value={Number(reading)}
                  aria-label="House battery charge"
                ></meter>
              {/if}
              {#if path === depthPath && reading !== '—'}<DepthDetails
                  {samples}
                  {vessel}
                />{/if}
              {#if reportSource}
                <details class="reading-source">
                  <summary class="source">{status}</summary>
                  <span class="source-name">{reportSource}</span>
                </details>
              {:else}
                <span class="source">{status}</span>
              {/if}
              {#if path === depthPath && depthMinimum !== undefined}
                <div
                  class="depth-minimum"
                  title="Shallowest sounding received in the last 30 minutes"
                >
                  Min {depthMinimum.toFixed(1)} m · 30 min
                </div>
              {/if}
              {#if line}
                <InstrumentTrend
                  {line}
                  label={name + ' over the last minute'}
                />
              {/if}
            </article>
          {/each}
          {#if group.title === 'House power'}
            <article class="solar">
              <h3>Solar</h3>
              <div class="reading">
                <b>{watts?.toFixed(0) ?? '—'}</b><small>W</small>
              </div>
              <span class="source">
                {production?.toFixed(2) ?? '—'} kWh today{yieldToday ===
                  undefined && production !== undefined
                  ? ' · recorded'
                  : ''}
              </span>
            </article>
          {/if}
        </div>
        {#if group.title === 'Wind'}<WindHistory {vessel} />{/if}
      </section>
    {/each}
  </div>
</aside>

<style>
  meter {
    display: block;
    width: 100%;
    height: 12px;
  }
  meter::-webkit-meter-bar {
    background: #8698a233;
    border: 0;
  }
  meter::-webkit-meter-optimum-value {
    background: #249e8e;
  }
  .reading-source summary {
    display: list-item;
    cursor: pointer;
    padding: 5px 0;
  }
  .reading-source summary:hover {
    text-decoration: underline;
  }
  .reading-source summary::marker {
    color: #369b8e;
  }
  .source-name {
    overflow-wrap: anywhere;
    font-size: 0.75rem;
  }
  aside {padding: 8px}
  .instrument-group h2 {display:none}
  .group-values {margin:0;container-type:inline-size}
  .group-values article:only-child {grid-column:1/-1}
  .group-values:has(article:nth-child(3):last-child) {grid-template-columns:repeat(3,minmax(0,1fr))!important}
  .wind .group-values:has(.rose) {position:relative;padding-left:34%;gap:12px 5px}
  .rose {position:absolute;left:0;top:50%;transform:translateY(-50%);width:32%;max-width:160px;color:var(--text)}
  .reading {display:flex;align-items:baseline;margin:4px 0 0;gap:2px;white-space:nowrap}
  .reading small {font-size:12px}
  .source,.depth-minimum {font:500 11px/1.35 var(--font-ui);color:var(--muted)}
  h3 {line-height:1.2}
  @container (max-width:300px) {
    h3 {font-size:12px!important}
    .reading b {font-size:21px!important}
  }
  @container (max-width:215px) {
    h3 {min-height:2.4em}
  }
</style>
