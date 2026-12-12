<script lang="ts">
  import { arrivalClock, formatLeg, formatPosition } from './navigation';
  import { resourceId } from './resource-id';
  import { onMount } from 'svelte';
  import {
    listResources,
    putResource,
    removeWaypoint,
    validPoint,
    waypointResource,
    waypointPosition,
    leg,
    type Resource,
  } from './routes.svelte';
  import type { Point } from './traffic';
  import { clearActiveCourse, goToWaypoint, isWaypointDestination, type Course } from './course';
  import { exportWaypoint } from './gpx';

  let {
    own,
    course,
    planningSpeed,
    now,
    onmark,
    onfitradius,
    onpickrequest,
    onappend,
    onplan,
  }: {
    own?: Point;
    course: Course | null;
    planningSpeed: number;
    now: number;
    onfitradius: () => void;
    onpickrequest: (handler?: (p: Point) => void) => void;
    onmark: (p: Point | undefined, radius?: number) => void;
    onappend: (p: Point) => void;
    onplan: (name: string, points: Point[]) => void;
  } = $props();
  let catalogueFailed = $state(false);
  let requestedRadius = $state<number>();
  let catalogue = $state.raw<Record<string, Resource>>({});
  let id = $state(''),
    name = $state(''),
    notes = $state(''),
    latitude = $state<number>(),
    longitude = $state<number>();
  let editing = $state(false),
    confirming = $state<'delete' | 'clear'>(),
    busy = $state(false),
    loading = $state(true),
    message = $state('');
  let newWaypointId = $state(''),
    picking = $state(false);
  function pickPosition(p: Point) {
    [longitude, latitude] = p;
    picking = false;
  }
  export function createAt(point: Point) { newMark(); pickPosition(point); }
  $effect(() => {
    onpickrequest(editing && picking ? pickPosition : undefined);
    return () => onpickrequest(undefined);
  });
  function selectMark(key: string) {
    if (key === id) return;
    id = key;
    requestedRadius = undefined;
    confirming = undefined;
    message = '';
  }
  function newMark() {
    newWaypointId = resourceId();
    editing = true;
    name = '';
    notes = '';
    longitude = undefined;
    latitude = undefined;
    picking = true;
    confirming = undefined;
    message = '';
  }
  const resource = $derived(catalogue[id]);
  const point = $derived(waypointPosition(resource));
  const draftPoint = $derived.by(() => {
    const coordinates = [longitude, latitude];
    return validPoint(coordinates) ? coordinates : undefined;
  });
  const distance = $derived(own && point ? leg(own, point) : null);
  const arrival = $derived.by(() => {
    if (!distance || !Number.isFinite(planningSpeed) || planningSpeed <= 0) return;
    const date = new Date(now + (distance.nm / planningSpeed) * 3600000);
    return Number.isFinite(date.getTime()) ? date : undefined;
  });
  const description = $derived(
    typeof resource?.description === 'string' ? resource.description : '',
  );
  const shownRadius = $derived(requestedRadius ?? (course?.nextHref === '/resources/waypoints/' + id ? course.arrivalRadius : undefined));
  const validRadius = $derived(shownRadius !== undefined && Number.isFinite(shownRadius) && shownRadius > 0);
  $effect(() => {
    onmark(
      editing ? draftPoint : point,
      !editing && validRadius ? shownRadius : undefined,
    );
    return () => onmark(undefined);
  });
  async function loadWaypoints() {
    loading = true;
    catalogueFailed = false;
    try {
      const data = await listResources('waypoints');
      catalogue = data;
      if (!Object.hasOwn(data, id)) selectMark(Object.keys(data)[0] ?? '');
    } catch {
      catalogueFailed = true;
    } finally {
      loading = false;
    }
  }
  onMount(() => { void loadWaypoints(); });
  function edit() {
    if (!point) return;
    newWaypointId = '';
    picking = false;
    name = resource.name;
    notes = description;
    [longitude, latitude] = point;
    editing = true;
    confirming = undefined;
    message = '';
  }
  async function save() {
    const coordinates = draftPoint;
    if (!coordinates || !name.trim() || busy) return;
    busy = true;
    const original = newWaypointId
      ? waypointResource(name.trim(), coordinates)
      : resource;
    const updated: Resource = {
      ...original,
      name: name.trim(),
      description: notes.trim(),
      feature: {
        ...original.feature,
        geometry: {
          ...original.feature.geometry,
          coordinates: [
            ...coordinates,
            ...(newWaypointId ? [] : (point?.slice(2) ?? [])),
          ],
        },
      },
    };
    delete updated.timestamp;
    delete updated.$source;
    try {
      const key = newWaypointId || id;
      await putResource('waypoints', key, updated);
      selectMark(key);
      catalogue = { ...catalogue, [id]: updated };
      editing = false;
      message = newWaypointId ? 'Waypoint created' : 'Waypoint updated';
      newWaypointId = '';
    } catch (e) {
      message = e instanceof Error ? e.message : 'Save unconfirmed';
    } finally {
      busy = false;
    }
  }
  async function navigate() {
    busy = true;
    try {
      await goToWaypoint(id, requestedRadius);
      requestedRadius = undefined;
      message = 'Waypoint destination active';
    } catch (e) {
      message = e instanceof Error ? e.message : 'Destination unconfirmed';
    } finally {
      busy = false;
    }
  }
  const isActiveDestination = $derived(!course?.id && course?.nextHref === '/resources/waypoints/' + id);
  $effect(() => {
    if (confirming === 'clear' && !busy && !isActiveDestination) {
      confirming = undefined;
      message = 'Clear cancelled. The selected waypoint is no longer confirmed as the active destination.';
    }
  });
  async function clearDestination() {
    if (confirming !== 'clear' || busy) return;
    busy = true;
    try {
      await clearActiveCourse('waypoints', id);
      message = 'Destination cleared';
    } catch (error) {
      message = error instanceof Error ? error.message : 'Course change unconfirmed';
    } finally {
      confirming = undefined;
      busy = false;
    }
  }
  async function erase() {
    if (confirming !== 'delete' || busy) return;
    busy = true;
    try {
      if (await isWaypointDestination(id)) {
        confirming = undefined;
        message =
          'This waypoint is the active destination. Change or clear the course before deleting it.';
        return;
      }
      await removeWaypoint(id);
      const next = { ...catalogue };
      delete next[id];
      catalogue = next;
      selectMark(Object.keys(next)[0] ?? '');
      message = 'Waypoint deleted';
    } catch (e) {
      message = e instanceof Error ? e.message : 'Delete unconfirmed';
    } finally {
      busy = false;
    }
  }
</script>

<aside class="plan-panel waypoint-panel" aria-label="Waypoint details">
  <div class="panel-heading">
    <h1>Waypoints</h1>
    {#if !editing && !loading}<button onclick={newMark} disabled={busy}>
        New waypoint
      </button>{/if}
  </div>
  {#if Object.keys(catalogue).length}
    <label>
      Saved waypoint<select
        value={id}
        disabled={busy || editing}
        onchange={(event) => selectMark(event.currentTarget.value)}
      >
        {#each Object.entries(catalogue) as [key, mark]}<option value={key}>
            {mark.name}
          </option>{/each}
      </select>
    </label>
  {/if}
  {#if editing}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset disabled={busy}>
        <button
          type="button"
          aria-pressed={picking}
          onclick={() => (picking = !picking)}
        >
          Pick position on chart
        </button>
        {#if picking}<p role="status">
            Tap the chart to place the waypoint.
          </p>{/if}
        <label>Name<input required bind:value={name} /></label>
        <label>
          Latitude<input
            required
            type="number"
            step="any"
            min="-90"
            max="90"
            bind:value={latitude}
          />
        </label>
        <label>
          Longitude<input
            required
            type="number"
            step="any"
            min="-180"
            max="180"
            bind:value={longitude}
          />
        </label>
        <label>Notes<textarea rows="3" bind:value={notes}></textarea></label>
        <div class="plan-actions">
          <button type="submit">
            {newWaypointId ? 'Save waypoint' : 'Save changes'}
          </button><button
            type="button"
            onclick={() => {
              editing = false;
              message = '';
            }}
          >
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  {:else if point}
    <h2>{resource.name}</h2>
    <p>{formatPosition(point)}</p>
    {#if distance}<p>
        From vessel · <b>
          {formatLeg(distance)}
        </b>
      </p>
      {#if arrival}<p>
          Direct ETA <time datetime={arrival.toISOString()}>{arrivalClock.format(arrival)} UTC</time>
          · at {planningSpeed} kn planned
        </p>{/if}
    {:else}<p>Distance and ETA need a current vessel position.</p>{/if}
    {#if course?.nextHref === '/resources/waypoints/' + id && course.arrivalRadius}
      <p>Active arrival radius · <b>{course.arrivalRadius} m</b></p>
    {/if}
    {#if requestedRadius !== undefined && validRadius}
      <p>Proposed arrival radius · <b>{requestedRadius} m</b></p>
    {/if}
    <h3>Notes</h3>
    <p class="waypoint-notes">{description || 'No notes'}</p>
    <details>
      <summary>Arrival settings</summary>
      <label>Arrival radius (m)<input type="number" min="0" step="any"
        placeholder="Use course setting" bind:value={() => requestedRadius, (value) => requestedRadius = value ?? undefined} disabled={busy} /></label>
    </details>
    <div class="plan-actions">
      {#if validRadius}<button onclick={onfitradius}>Fit arrival circle</button>{/if}
      <button onclick={navigate} disabled={busy || (requestedRadius !== undefined && !(requestedRadius > 0))}>Go to waypoint</button>
      <button onclick={edit} disabled={busy}>Edit waypoint</button><button
        onclick={() => exportWaypoint(resource.name, description, point!)}
      >
        Export GPX
      </button>
      <button
        disabled={busy || !distance?.nm}
        onclick={() => {
          if (own && point && distance?.nm) onplan('To ' + resource.name, [own, point]);
        }}
      >Plot a course here</button>
      <button onclick={() => onappend(point!)} disabled={busy}>
        Add to route
      </button>
    </div>
    <div class="plan-actions">
      {#if isActiveDestination}
        {#if confirming === 'clear'}
          <button disabled={busy} onclick={clearDestination}>Confirm clear destination</button>
          <button disabled={busy} onclick={() => (confirming = undefined)}>Keep destination</button>
        {:else}
          <button disabled={busy} onclick={() => { message = ''; confirming = 'clear'; }}>Clear destination</button>
        {/if}
      {/if}
      {#if confirming === 'delete'}<button disabled={busy} onclick={erase}>
          Confirm delete
        </button><button disabled={busy} onclick={() => (confirming = undefined)}>
          Cancel
        </button>{:else}<button disabled={busy} onclick={() => (confirming = 'delete')}>
          Delete waypoint
        </button>{/if}
    </div>
  {:else if resource}<p>Waypoint position unavailable</p>
  {:else if loading}<p>
      Loading waypoints
    </p>{:else if !catalogueFailed && (!message || message === 'Waypoint deleted')}<p>
      No saved waypoints.
    </p>{/if}
  {#if catalogueFailed && !editing}
    <p role="status">Could not load saved waypoints.</p>
    <div class="plan-actions">
      <button onclick={loadWaypoints} disabled={busy}>Retry waypoints</button>
    </div>
  {/if}
  <p role="status">{message}</p>
</aside>
