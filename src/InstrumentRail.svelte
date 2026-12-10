<script lang="ts">
  import {
    apparentAnglePath,
    crossTrackPaths,
    houseChargePath,
    visibleInstrumentGroups,
    formatReading,
    type Samples,
  } from './telemetry';
  import InstrumentTrend from './InstrumentTrend.svelte';
  import { trendPath, type Trends } from './instrument-trends';
  import { formatTrueBearing, waypointTravelSeconds } from './navigation';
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
    now,
  }: {
    speed?: number;
    courseRadians?: number;
    course: Course | null;
    position?: Point;
    samples: Samples;
    trends: Trends;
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
        <b>{nextLeg.nm.toFixed(2)} nm</b>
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
                ? trendPath(trends[path], now)
                : ''}
            <article data-path={path} class:secondary-reading={group.title === 'Climate' ||
              path === apparentAnglePath || path.startsWith('electrical.solar.') || path === houseChargePath || path === 'navigation.headingTrue' || path === 'environment.water.waves.significantHeight'}>
              <h3>{name}</h3>
              <div class="reading"><b>{reading}</b><small>{path === apparentAnglePath ? '' : unit}</small></div>
              <span class="source">
                {reading !== '—'
                  ? 'Signal K'
                  : !samples[path]
                    ? 'Awaiting source'
                    : fresh(path)
                      ? 'Unavailable'
                      : 'Stale'}{line ? ' · 1 min' : ''}
              </span>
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
