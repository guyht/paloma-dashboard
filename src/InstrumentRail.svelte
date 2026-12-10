<script lang="ts">
  import {
    crossTrackPaths,
    instrumentGroups,
    formatReading,
    type Samples,
  } from './telemetry';
  import { trendPath, type Trends } from './instrument-trends';
  import { waypointTravelSeconds } from './navigation';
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
            ? (Math.round(nextLeg.bearing) % 360).toString().padStart(3, '0') +
              '° T'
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
  <div class="readings">
    {#each instrumentGroups as group}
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
            <article data-path={path}>
              <h3>{name}</h3>
              <div class="reading"><b>{reading}</b><small>{unit}</small></div>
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
                <svg
                  class="instrument-trend"
                  viewBox="0 0 100 18"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={name + ' over the last minute'}
                >
                  <title>{name} over the last minute</title>
                  <path
                    d={line}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    vector-effect="non-scaling-stroke"
                  />
                </svg>
              {/if}
            </article>
          {/each}
        </div>
      </section>
    {/each}
  </div>
</aside>
