<script lang="ts">
  import { Navigation, Gauge } from '@lucide/svelte';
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
  const trueDirection = $derived(
    fresh(windDirectionPath)
      ? formatReading(samples[windDirectionPath]?.value, '°T')
      : '—',
  );
  const trueSpeed = $derived(
    fresh(windSpeed) ? formatReading(samples[windSpeed]?.value, 'kn') : '—',
  );
  let sensorsOpen = $state(false);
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

<aside aria-label="Instruments" class={['deck:min-w-0 deck:max-h-[42dvh]',destination && 'deck:grid! deck:grid-cols-[minmax(0,1fr)_auto]! deck:items-start']}>
  <div class="rail-title"><h1>Instruments</h1></div>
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
  <div class={['instrument-pages deck:justify-between!', destination && 'deck:[&_button]:w-11 deck:[&_button]:px-1! deck:[&_svg]:inline! deck:[&_span]:sr-only']} role="group" aria-label="Instrument readings">
    <button aria-pressed={!sensorsOpen} onclick={() => (sensorsOpen = false)}>
      <Navigation class="hidden" size={20}/><span>Navigation</span>
    </button>
    <button aria-pressed={sensorsOpen} onclick={() => (sensorsOpen = true)}>
      <Gauge class="hidden" size={20}/><span>Sensors</span>
    </button>
    <span class="self-center ms-auto pe-2 text-[12px] text-[#a7c4c0]" aria-hidden="true">Swipe for more →</span>
  </div>
  <div role="group" aria-label="Instrument values" class="readings select-none deck:col-span-full deck:[&_.reading]:mt-0.5! deck:[&_summary]:py-0.5! deck:[&_.instrument-trend]:h-3! deck:grid-flow-col! deck:grid-cols-none! deck:auto-cols-[max(calc((100%-3px)/4),78px)]! deck:overflow-x-auto deck:snap-x deck:snap-proximity deck:[&_article]:snap-start deck:[&_article]:px-1.5! deck:[&_article]:py-1! deck:[&_article]:min-w-0 deck:[&_article]:wrap-anywhere deck:[&_.mobile-rose]:max-w-[76px]!" class:sensors-open={sensorsOpen}>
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
            <article
              class={['navigation.speedOverGround','navigation.courseOverGroundTrue',depthPath,windSpeed].includes(path) ? 'deck:-order-1' : ''}
              class:direction={path === windDirectionPath}
              data-path={path}
              class:secondary-reading={group.title === 'Climate' ||
                path === windDirectionPath ||
                path === apparentAnglePath ||
                path === houseChargePath ||
                path === 'navigation.headingTrue'}
            >
              {#if path === windSpeed && trueDirection !== '—'}
                <div class="mobile-rose">
                  <WindRose direction={trueDirection} speed={trueSpeed} />
                </div>
              {/if}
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
  .mobile-rose {
    display: none;
  }
  .rose {
    width: min(100%, 105px);
  }
  @media (min-width: 851px), (orientation: landscape) {
    aside {
      padding: 8px;
    }
    .rail-title,
    .instrument-group h2 {
      display: none;
    }
    .instrument-group {
      padding: 10px;
    }
    .group-values {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin: 0;
      gap: 6px;
    }
    .group-values:has(article:nth-child(2):last-child) {
      grid-template-columns: 1fr 1fr;
    }
    .instrument-group:has(.solar) .group-values {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .wind .group-values {
      position: relative;
    }
    article {
      min-width: 0;
    }
    .group-values article:only-child {
      grid-column: 1/-1;
    }
    .wind .group-values {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      padding-left: 41%;
      gap: 10px 4px;
    }
    .wind .group-values:not(:has(.rose)) {
      padding-left: 0;
      grid-template-columns: repeat(2,minmax(0,1fr));
      gap: 9px 12px;
    }
    .wind .group-values:not(:has(.rose)) h3 {min-height:0}
    .rose {
      position: absolute;
      left: 1%;
      top: 50%;
      transform: translateY(-50%);
      width: 39%;
      max-width: 148px;
    }
    .reading {
      margin: 4px 0 2px;
      gap: 2px;
    }
    .reading b {
      font-size: clamp(16px, 1.6vw, 24px);
      letter-spacing: -0.06em;
    }
    .reading small {
      font-size: 11px;
    }
    h3 {
      font-size: 11px;
      line-height: 1.15;
      min-height: 2.3em;
    }
    .source,
    .depth-minimum {
      font-size: 10px;
    }
    .reading-source:not([open]) summary {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .readings {
      gap: 6px;
    }
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .mobile-rose {
      display: block;
      width: min(100%, 86px);
      margin: auto;
      color: #c3f9ef;
    }
    article:has(.mobile-rose) :is(.reading, .source, h3, .reading-source) {
      display: none;
    }
    .rose {
      color: #c3f9ef;
    }
    .sensors-open .direction {
      grid-column: span 2;
    }
    .sensors-open .direction:has(.rose) {
      display: grid;
      grid-template-columns: 1fr 1fr;
      align-items: center;
    }
    .direction:has(.rose) h3,
    .direction:has(.rose) .source {
      display: none;
    }
    .direction:has(.rose) .reading {
      margin: 0;
      justify-content: center;
    }
  }
</style>
