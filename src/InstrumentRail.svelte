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
  import InstrumentTrend from './InstrumentTrend.svelte';
  import { trendPath, type Trends } from './instrument-trends';
  import { formatLegDistance, formatTrueBearing, waypointTravelSeconds } from './navigation';
  import { leg } from './routes.svelte';
  import type { Course } from './course';
  import type { Point } from './traffic';
  let {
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
      details.push(`${(nextLeg.nm + course.afterNextNm).toFixed(2)} nm remaining`);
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
  <div class="rail-title"><h1>Instruments</h1></div>
  {#if destination}
    <section class="next-waypoint" aria-label="Next waypoint">
      <h2>{course?.nextName || 'Next waypoint'}</h2>
      {#if nextLeg}
        <b>{formatLegDistance(nextLeg.nm)}</b>
        <span>
          {nextLeg.nm > 0
            ? formatTrueBearing(nextLeg.bearing)
            : 'At waypoint'}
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
  <div class="instrument-pages" role="group" aria-label="Instrument readings">
    <button aria-pressed={!sensorsOpen} onclick={() => (sensorsOpen = false)}>Navigation</button>
    <button aria-pressed={sensorsOpen} onclick={() => (sensorsOpen = true)}>Sensors</button>
  </div>
  <div class="readings" class:sensors-open={sensorsOpen}>
    {#each visibleInstrumentGroups(samples) as group}
      <section class="instrument-group">
        <h2>{group.title}</h2>
        <div class="group-values">
          {#each group.channels as [name, path, unit]}
            {@const reading = fresh(path)
              ? formatReading(samples[path]?.value, unit)
              : '—'}
            {@const line =
              trends[path] && reading !== '—'
                ? trendPath(path, trends[path], now)
                : ''}
            {@const reportSource = samples[path]?.source}
            {@const age = Math.max(0, Math.floor((now - (samples[path]?.time ?? now)) / 1000))}
            {@const status = reading !== '—' ? 'Signal K · ' + age + ' s ago'
              : !samples[path] ? 'Awaiting source' : fresh(path) ? 'Unavailable' : 'Stale'}
            <article data-path={path} class:secondary-reading={group.title === 'Climate' ||
              path === windDirectionPath || path === apparentAnglePath || path.startsWith('electrical.solar.') || path === houseChargePath || path === 'navigation.headingTrue' || path === 'environment.water.waves.significantHeight'}>
              <h3>{name}</h3>
              <div class="reading"><b>{reading}</b><small>{path === apparentAnglePath ? '' : unit}</small></div>
              {#if path === windDirectionPath && reading !== '—'}
                <svg class="wind-compass" viewBox="0 0 48 48" role="img" aria-label={'Wind from ' + reading + ' degrees true'}>
                  <circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" opacity=".4" />
                  <text x="24" y="10" text-anchor="middle" fill="currentColor" font-size="8">N</text>
                  <path d="M24 13 L28 28 L24 25 L20 28 Z" fill="currentColor" transform={'rotate(' + reading + ' 24 24)'} />
                  <circle cx="24" cy="24" r="1.7" fill="currentColor" />
                </svg>
              {/if}
              {#if reportSource}
                <details class="reading-source">
                  <summary class="source">{status}{line ? ' · 1 min' : ''}</summary>
                  <span class="source-name">{reportSource}</span>
                </details>
              {:else}
                <span class="source">{status}{line ? ' · 1 min' : ''}</span>
              {/if}
              {#if path === depthPath && depthMinimum !== undefined}
                <div class="depth-minimum" title="Shallowest sounding received in the last 30 minutes">Min {depthMinimum.toFixed(1)} m · 30 min</div>
              {/if}
              {#if line}
                <InstrumentTrend {line} label={name + ' over the last minute'} />
              {/if}
            </article>
          {/each}
        </div>
      </section>
    {/each}
  </div>
</aside>

<style>
  .reading-source summary { display: list-item; cursor: pointer; }
  .source-name { overflow-wrap: anywhere; font-size: .75rem; }
  .wind-compass {
    display: block;
    width: 42px;
    height: 42px;
    color: #347d78;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .wind-compass {
      width: 30px;
      height: 30px;
      color: #72cec0;
    }
  }
</style>
