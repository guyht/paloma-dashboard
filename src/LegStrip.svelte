<script lang="ts">
  import { FlagTriangleRight } from '@lucide/svelte';
  import {
    formatLegDistance,
    formatTrueBearing,
    waypointTravelSeconds,
  } from './navigation';
  import { leg } from './routes.svelte';
  import type { Point } from './traffic';
  import type { Course } from './course';
  let {
    course,
    position,
    speed,
    cog,
    xte,
    now,
    open,
  }: {
    course: Course;
    position?: Point;
    speed?: number;
    cog?: number;
    xte?: number;
    now: number;
    open: () => void;
  } = $props();
  const next = $derived(
    position && course.next ? leg(position, course.next) : undefined,
  );
  const seconds = $derived(
    next && waypointTravelSeconds(next.nm, next.bearing, speed, cog),
  );
</script>

<button class="leg-strip" onclick={open}>
  <span class="sr-only">Next waypoint</span>
  <FlagTriangleRight size={20} />
  <span class="mark">
    <small>Next mark</small><b>{course.nextName || 'Waypoint'}</b>
  </span>
  {#if next}
    <span>
      <small>Bearing</small><b>
        {next.nm > 0 ? formatTrueBearing(next.bearing) : 'Here'}
      </b>
    </span>
    <span><small>Distance</small><b>{formatLegDistance(next.nm)}</b></span>
    {#if xte !== undefined}
      <span>
        <small>Cross-track</small><b>
          {formatLegDistance(Math.abs(xte) / 1852)}
          {xte < 0 ? 'P' : xte > 0 ? 'S' : ''}
        </b>
      </span>
    {:else if seconds !== undefined && Number.isFinite(seconds)}
      <span>
        <small>ETA UTC</small><b>
          {new Date(now + seconds * 1000).toISOString().slice(11, 16)}
        </b>
      </span>
    {/if}
  {:else}<span>Awaiting position</span>{/if}
</button>

<style>
  .leg-strip {
    display: flex;
    align-items: center;
    gap: clamp(7px, 3vw, 18px);
    padding: 7px 12px;
    text-align: right;
    border: 0;
    border-bottom: 1px solid var(--line);
    color: var(--text);
    background: var(--paper);
    width: 100%;
    white-space: nowrap;
    min-height: 44px;
  }
  .leg-strip :global(svg) {
    color: var(--accent);
    flex: none;
  }
  .mark {
    text-align: left;
    flex: 1;
    min-width: 0;
  }
  small {
    display: block;
    font-size: 11px;
    color: var(--muted);
    font-weight: 500;
  }
  b {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: clamp(13px, 3.9vw, 18px);
    letter-spacing: -0.02em;
  }
  @media (max-width: 360px) {
    .leg-strip {
      gap: 6px;
      padding-inline: 7px;
    }
    .leg-strip :global(svg) {
      display: none;
    }
  }
  @media (max-height: 500px) {
    small,
    b {
      display: inline;
    }
    b {
      font-size: 14px;
      margin-left: 5px;
    }
  }
</style>
