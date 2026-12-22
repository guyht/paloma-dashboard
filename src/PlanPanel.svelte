<script lang="ts">
  import { signalK } from './signal-k';
  import PanelHeading, { sheet } from './PanelHeading.svelte';
  import { Route as SheetIcon } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import { currentCourseState } from './course';
  import { GripVertical, Maximize, Redo2, Undo2 } from '@lucide/svelte';
  import type { Point } from './traffic';
  import { formatLeg } from './navigation';
  import { exportRoute } from './gpx';
  import { resourceId } from './resource-id';
  import { onMount } from 'svelte';
  import {
    RouteEditor,
    routeCoordinates,
    listResources,
    putResource,
    leg,
    waypointPosition,
    waypointResource,
    waypointLocations,
    type Resource,
    type RouteSnapMark,
  } from './routes.svelte';
  let {
    session,
    compact,
    activeRoute,
    editor,
    speed = $bindable(),
    onexit,
    onfit,
    onchart,
    onworkspace,
    onreview,
    onsnapmarks,
  }: {
    session: ChartSession;
    compact: boolean;
    activeRoute?: string;
    editor: RouteEditor;
    speed: number;
    onexit: () => void;
    onfit: () => void;
    onchart: () => void;
    onworkspace: () => void;
    onreview: (id: string) => void;
    onsnapmarks: (marks: RouteSnapMark[]) => void;
  } = $props();
  let routes = $derived(session.catalogue),
    waypoints = $state.raw<Record<string, Resource>>({});
  let catalogueErrors = $state({ routes: '', waypoints: '' });
  let message = $state(''),
    waypointName = $state(''),
    waypointBusy = $state(false);
  let pending = $state.raw<() => void>();
  let pendingMark: { signature: string; id: string } | undefined;
  const pointsPerGroup = 12;
  let requestedGroup = $state(0);
  const groupCount = $derived(Math.ceil(editor.points.length / pointsPerGroup));
  const activeGroup = $derived(
    editor.selected >= 0
      ? Math.floor(editor.selected / pointsPerGroup)
      : Math.max(0, Math.min(requestedGroup, groupCount - 1)),
  );
  const firstPoint = $derived(activeGroup * pointsPerGroup);
  let drag = $state<{ pointer: number; from: number; over?: number }>();
  function dropIndex(event: PointerEvent) {
    const row = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-route-index]');
    return row ? Number(row.dataset.routeIndex) : undefined;
  }
  function finishDrag(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const to = dropIndex(event);
    if (to !== undefined) {
      if (to === drag.from) editor.selected = to;
      else editor.reorderPoint(drag.from, to);
    }
    drag = undefined;
  }
  function browseGroup(group: number) {
    editor.selected = -1;
    editor.operation = 'append';
    requestedGroup = group;
  }
  let dialog: HTMLDialogElement;
  $effect(() => {
    if (pending) dialog.showModal();
    else if (dialog?.open) dialog.close();
  });
  let creating = $state(false);
  let pointTools = $state(false);
  let search = $state(''),
    browsing = $state(false);
  const isActive = $derived(
    !!editor.id && activeRoute === '/resources/routes/' + editor.id,
  );
  const matches = $derived(
    Object.entries(routes).filter(([id, r]) =>
      (r.name || id).toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const choices = $derived(session.savedRoutes.filter(route =>
    route.name.toLowerCase().includes(search.trim().toLowerCase()),
  ));
  $effect(() => {
    session.routeSearch =
      (browsing && !compact) || (!creating && !editor.points.length && !editor.dirty)
        ? choices
        : [];
    return () => {
      session.routeSearch = [];
    };
  });
  function choose(id: string) {
    openRoute(id, routes[id]);
  }
  function loadRoute(id: string, resource?: Resource) {
    try {
      editor.load(id, resource);
      creating = !id;
      pointTools = false;
      browsing = false;
      search = '';
      requestedGroup = 0;
      message = '';
    } catch (error) {
      report(error);
    }
    pending = undefined;
  }
  export function openRoute(id: string, resource?: Resource) {
    browsing = false;
    if (editor.busy || (id === editor.id && editor.dirty)) return;
    replaceDraft(() => loadRoute(id, resource));
  }
  function replaceDraft(apply: () => void) {
    if (editor.busy) return;
    if (editor.dirty) pending = apply;
    else apply();
  }
  export function startRouteDraft(name: string, points: Point[]) {
    replaceDraft(() => {
      editor.load();
      browsing = false;
      requestedGroup = 0;
      editor.name = name;
      editor.points = points;
      editor.loadedPoints = points;
      message = '';
      pending = undefined;
    });
  }
  const geometry = $derived(session.routePreview ?? editor.points);
  const legs = $derived(
    geometry.slice(1).map((point, i) => leg(geometry[i], point)),
  );
  const length = $derived(legs.reduce((sum, item) => sum + item.nm, 0));
  const hasPlanningSpeed = $derived(Number.isFinite(speed) && speed > 0);
  const namedLocations = $derived(waypointLocations(waypoints));
  $effect(() => {
    onsnapmarks([...namedLocations.values()]);
    return () => onsnapmarks([]);
  });
  function report(error: unknown) {
    message = error instanceof Error ? error.message : 'Provider unavailable';
  }
  async function loadCatalogue(collection: 'routes' | 'waypoints') {
    catalogueErrors[collection] = '';
    try {
      if (collection === 'routes') await session.refreshRoutes();
      else waypoints = { ...await listResources(collection), ...waypoints };
    } catch {
      catalogueErrors[collection] = 'Could not load saved ' + collection + '.';
    }
  }
  const collections = ['routes', 'waypoints'] as const;
  onMount(() => {
    if (!compact && !editor.points.length && !editor.dirty) browsing = true;
    for (const collection of collections) void loadCatalogue(collection);
  });
  async function save(copy = false, review = false) {
    try {
      if (editor.id && !copy) {
        editor.busy = true;
        const [catalogue, course] = await Promise.all([
          listResources('routes'),
          currentCourseState(),
        ]);
        const current = catalogue[editor.id];
        if (course.activeRoute?.href === '/resources/routes/' + editor.id)
          throw Error(
            'Route in use. Save a copy to keep following the original.',
          );
        if (
          !current ||
          current.name !== editor.original?.name ||
          JSON.stringify(routeCoordinates(current)) !==
            JSON.stringify(routeCoordinates(editor.original))
        )
          throw Error(
            'Route changed elsewhere. Save a copy or reopen the route.',
          );
      }
      const saved = await editor.save(copy);
      session.rememberRoute(editor.id, saved);
      message = 'Route saved';
      if (review) onreview(editor.id);
    } catch (e) {
      report(e);
    } finally {
      editor.busy = false;
    }
  }
  function downloadRoute() {
    const stops = editor.points.map((position, index) => ({
      position,
      name:
        namedLocations.get([position[0], position[1]].toString())?.name ??
        'WP ' + (index + 1),
    }));
    exportRoute(editor.name.trim() || 'Route', stops);
  }
  async function saveMark() {
    const p = editor.points[editor.selected];
    if (!p || waypointBusy) return;
    waypointBusy = true;
    try {
      const mark = waypointResource(waypointName.trim(), p);
      const signature = JSON.stringify([mark.name, p]);
      if (pendingMark?.signature !== signature)
        pendingMark = { signature, id: resourceId() };
      const { id } = pendingMark;
      await putResource('waypoints', id, mark);
      waypoints = { ...waypoints, [id]: mark };
      pendingMark = undefined;
      message = 'Waypoint saved';
      waypointName = '';
    } catch (e) {
      report(e);
    } finally {
      waypointBusy = false;
    }
  }
</script>

{#snippet actions()}
    <div class="plan-actions">
      {#if compact}
        <button disabled={!editor.points.length} aria-label="Fit route" title="Fit route" onclick={onfit}>
          <Maximize size={18} />
        </button>
      {/if}
      <button aria-label="Undo" title="Undo" disabled={!editor.history.length} onclick={() => editor.undo()}>
        {#if compact}<Undo2 size={18}/>{:else}Undo{/if}
      </button>
      <button aria-label="Redo" title="Redo" disabled={!editor.future.length} onclick={() => editor.redo()}>
        {#if compact}<Redo2 size={18}/>{:else}Redo{/if}
      </button>
      {#if !signalK.readOnly && (!compact || (!isActive && (!editor.id || editor.dirty)))}
      <button aria-label="Save route"
        disabled={isActive || editor.points.length < 2 || !editor.name.trim()}
        onclick={() => save()}
      >
        {compact ? 'Save' : 'Save route'}
      </button>
      {/if}
      {#if !signalK.readOnly && editor.points.length >= 2 && !isActive && (!editor.id || editor.dirty)}
        <button
          class="primary"
          disabled={!editor.name.trim()}
          onclick={() => save(false, true)}
        >
          Save &amp; go
        </button>
      {/if}
      {#if editor.id && !editor.dirty}<button
          class="primary"
          onclick={() => onreview(editor.id)}
        >
          Review passage
        </button>{/if}
      {#if !signalK.readOnly && editor.id && ((!compact && editor.dirty) || isActive)}<button
          disabled={editor.points.length < 2 || !editor.name.trim()}
          onclick={() => save(true)}
        >
          Save copy
        </button>{/if}
    </div>
{/snippet}

<aside class={['plan-panel pilotage', !compact && sheet]} class:compact aria-label="Route editor">
  {#if !compact}
  <PanelHeading title="Route planner" icon={SheetIcon} editorId={editor.id}>
    <button disabled={editor.busy} title="Back to chart · Esc" onclick={onexit}>Done</button>
  </PanelHeading>
  {#if signalK.readOnly}<small>OpenPlotter · Read-only. Route edits stay in this tab.</small>{/if}
  {/if}
  {#each collections as collection}
    {#if catalogueErrors[collection]}
      <p role="status">
        {catalogueErrors[collection]}
        <button onclick={() => loadCatalogue(collection)}>
          Retry {collection}
        </button>
      </p>
    {/if}
  {/each}
  {#if editor.draftNotice && !signalK.readOnly}<p role="status">{editor.draftNotice}</p>{/if}
  <dialog
    bind:this={dialog}
    aria-label="Discard route edits"
    oncancel={() => (pending = undefined)}
  >
    <p>Discard unsaved changes to this route?</p>
    <div class="plan-actions">
      <button onclick={() => (pending = undefined)}>Keep editing</button>
      <button onclick={() => pending?.()}> Discard changes </button>
    </div>
  </dialog>
  <fieldset disabled={editor.busy || waypointBusy || !!pending}>
    {#if compact}
      <div class="route-bar">
        <div class="route-info">
          <input aria-label="Route name" placeholder="Route name" bind:value={editor.name} />
          {#if editor.operation !== 'append'}
            <button onclick={() => (editor.operation = 'append')}>Cancel placement</button>
          {:else}
            <span>{editor.points.length ? length.toFixed(2) + ' nm' : 'Tap to start'}</span>
          {/if}
          <button onclick={onworkspace} aria-label="Route details">Details</button>
          <button onclick={onexit}>Done</button>
        </div>
        {@render actions()}
      </div>
      <span role="status">{editor.operation === 'move'
        ? 'Tap to move WP ' + (editor.selected + 1)
        : editor.operation === 'insert'
          ? 'Tap to insert after WP ' + (editor.selected + 1)
          : message}</span>
    {:else}
    <div class="plan-actions">
      <button aria-expanded={browsing} onclick={() => (browsing = !browsing)}>
        {browsing ? 'Close search' : 'Find route'}
      </button>
      <button onclick={() => replaceDraft(() => loadRoute(''))}>
        New route
      </button>
      <button onclick={onchart} class="primary">{editor.operation === 'append' ? 'Edit on chart' : 'Place on chart'}</button>
      {#if editor.points.length}
        <button onclick={onfit}>Fit route</button>
      {/if}
    </div>
    {#if browsing}
      {#if Object.keys(routes).length}
      <label>Search routes<input type="search" bind:value={search} /></label>{/if}
      <div class="results">
        {#each matches as [id, route]}
          {@const count = routeCoordinates(route)?.length}
          <div class="result">
            <button
              data-route-id={id}
              disabled={!count}
              onclick={() => choose(id)}
            >
              {route.name || id} · {count
                ? count + ' points'
                : 'Invalid geometry'}
            </button>
            <button
              data-review={id}
              aria-label={'Review ' + (route.name || id)}
              onclick={() => onreview(id)}
            >
              Review
            </button>
          </div>
        {:else}<p>{search ? 'No matching routes' : 'No saved routes'}</p>{/each}
      </div>
    {/if}
    {#if !editor.points.length && (!browsing || creating)}<p>
        {creating
          ? 'Choose Edit on chart to place the first waypoint.'
          : 'Open a saved route or create a new one.'}
      </p>{/if}
    <label>Route name<input bind:value={editor.name} /></label>
    <p>
      <b>{length.toFixed(2)} nm</b> · {editor.points.length} points
      {#if legs.length && hasPlanningSpeed}
        · {Math.round((length / speed) * 60)} min{/if}
    </p>
    {#if isActive}<small>
        Following this route.{#if !signalK.readOnly} Save changes as a copy.{/if}
      </small>{/if}
    {#if editor.points.length || editor.history.length || editor.future.length}
      {@render actions()}
    {/if}
    <span role="status">{message}</span>
    {#if length > 0}
      <div class="leg-strip" role="img" aria-label="Route legs by distance">
        {#each legs as leg, i}
          <i style:flex-grow={leg.nm} class:selected={editor.selected === i + 1}
          ></i>
        {/each}
      </div>
    {/if}
    <p>
      {editor.operation === 'move'
        ? 'Tap the new position or choose a saved waypoint'
        : editor.operation === 'insert'
          ? 'Tap to insert after the selected point'
          : editor.points.length
            ? 'Use Edit on chart to add or move waypoints on the map.'
            : ''}
    </p>
    {#if editor.operation !== 'append'}<button
        onclick={() => (editor.operation = 'append')}
      >
        Cancel placement
      </button>{/if}
    {#if groupCount > 1}
      <label>
        Route point range
        <select
          value={activeGroup}
          onchange={(event) => browseGroup(Number(event.currentTarget.value))}
        >
          {#each Array.from({ length: groupCount }, (_, group) => group) as group}
            <option value={group}>
              WP {group * pointsPerGroup + 1}–{Math.min(
                (group + 1) * pointsPerGroup,
                editor.points.length,
              )}
            </option>
          {/each}
        </select>
      </label>
    {/if}
    {#each editor.points.slice(firstPoint, firstPoint + pointsPerGroup) as p, index}
      {@const i = firstPoint + index}
      {@const mark = namedLocations.get([p[0], p[1]].toString())}
      <div
        class="route-row"
        data-route-index={i}
        class:drop-target={drag?.over === i && drag.from !== i}
      >
        <button
          class="reorder-grip"
          aria-label={'Reorder waypoint ' + (i + 1)}
          title="Drag to reorder"
          onpointerdown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag = { pointer: event.pointerId, from: i, over: i };
          }}
          onpointermove={(event) => {
            if (drag?.pointer === event.pointerId) drag.over = dropIndex(event);
          }}
          onpointerup={finishDrag}
          onlostpointercapture={() => (drag = undefined)}
          onclick={(event) => {
            if (event.detail === 0) editor.selected = i;
          }}
        >
          <GripVertical size={20} />
        </button>
        <button
          class="target-row"
          aria-pressed={editor.selected === i}
          onclick={() => {
            editor.selected = i;
            pointTools = true;
          }}
        >
          {#if i && legs[i - 1].nm > 0}
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
              <circle
                cx="12"
                cy="12"
                r="11"
                stroke="currentColor"
                opacity=".25"
                fill="none"
              />
              <path
                d="M12 3L17 19L12 16L7 19Z"
                fill="currentColor"
                transform={'rotate(' + legs[i - 1].bearing + ' 12 12)'}
              />
            </svg>
          {/if}
          <b>WP {i + 1}{mark ? ' · ' + mark.name : ''}</b><span>
            {i ? formatLeg(legs[i - 1]) : 'Start'}{#if i && hasPlanningSpeed}
              · {Math.round((legs[i - 1].nm / speed) * 60)} min{/if}
          </span>
        </button>
      </div>{/each}
    {#if editor.selected >= 0}
      <details bind:open={pointTools}>
        <summary>Point options · WP {editor.selected + 1}</summary>
        <div class="plan-actions">
          <button
            disabled={editor.selected === 0}
            onclick={() =>
              editor.reorderPoint(editor.selected, editor.selected - 1)}
          >
            Earlier in route
          </button>
          <button
            disabled={editor.selected === editor.points.length - 1}
            onclick={() =>
              editor.reorderPoint(editor.selected, editor.selected + 1)}
          >
            Later in route
          </button>
          <button onclick={() => (editor.operation = 'move')}>
            Move
          </button><button onclick={() => (editor.operation = 'insert')}>
            Insert after
          </button><button
            onclick={() => {
              requestedGroup = activeGroup;
              editor.removePoint();
            }}
          >
            Remove point
          </button>
        </div>
      </details>
      {#if !signalK.readOnly}<details>
        <summary>Keep as saved waypoint</summary>
        <label>Waypoint name<input bind:value={waypointName} /></label><button
          disabled={!waypointName.trim()}
          onclick={saveMark}
        >
          Save waypoint
        </button>
      </details>{/if}{/if}
    {#if Object.keys(waypoints).length}<label>
        {editor.operation === 'move'
          ? 'Move to saved waypoint'
          : editor.operation === 'insert'
            ? 'Insert saved waypoint'
            : 'Add saved waypoint'}<select
          value=""
          onchange={(e) => {
            const p = waypointPosition(waypoints[e.currentTarget.value]);
            if (p) editor.place(p);
            e.currentTarget.value = '';
          }}
        >
          <option value="">
            Choose waypoint
          </option>{#each Object.entries(waypoints) as [id, w]}<option
              value={id}
              disabled={!waypointPosition(w)}
            >
              {w.name || id}{waypointPosition(w)
                ? ''
                : ' · position unavailable'}
            </option>{/each}
        </select>
      </label>{/if}
    <details>
      <summary>Route options</summary>
      <label>
        Planning speed (kn)<input
          type="number"
          min=".1"
          step=".1"
          bind:value={speed}
        />
      </label>
      <div class="plan-actions">
        <button
          disabled={editor.points.length < 2}
          onclick={() => {
            editor.replace([...editor.points].reverse());
            if (editor.selected >= 0)
              editor.selected = editor.points.length - 1 - editor.selected;
            editor.operation = 'append';
          }}
        >
          Reverse
        </button>
        <button disabled={editor.points.length < 2} onclick={downloadRoute}>
          Export route GPX
        </button>
      </div>
    </details>
    {#if editor.dirty}
    <div class="plan-actions">
      <button
        onclick={() =>
          replaceDraft(() =>
            loadRoute(editor.original ? editor.id : '', editor.original),
          )}
      >
        Discard edits
      </button>
    </div>
    {/if}
    {/if}
  </fieldset>
</aside>

<style>
  .compact {
    padding: 6px 10px;
    background: #14252b;
    color: white;
    border: 0;
    border-top: 1px solid #51646a;
    max-height: 40dvh;
  }
  .route-bar, .route-info {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 6px;
  }
  .route-info { flex: 1 }
  .route-info input { font: 600 16px var(--font-ui); height: 44px; max-width: 24rem }
  .route-info span { font: 600 13px var(--font-mono); color: #9ee6d8; white-space: nowrap }
  .route-bar button {
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0 9px;
    background: #203940;
    color: white;
    border: 1px solid #526e76;
    border-radius: 7px;
    font-size: 13px;
    white-space: nowrap;
  }
  .route-bar .plan-actions { flex-wrap: wrap }
  .route-bar .plan-actions button.primary { background:#96e7d8; color:#10262d }
  .compact span[role=status]:not(:empty) { display:block; padding:4px; font-size:13px; color:#fbd093 }
  @media(max-width: 760px) {
    .route-bar {display:grid; grid-template-columns:minmax(0,1fr)}
    .route-bar .plan-actions button { padding-inline: 5px }
  }

  .plan-actions button {
    font-size: 13px;
    min-height: 44px;
    padding-inline: 10px;
    flex: 1 0 auto;
  }

  .plan-actions button.primary {
    background: #12665f;
    color: white;
    border-color: #12665f;
    font-weight: bold;
  }
  .plan-actions button:disabled {
    opacity: 0.5;
  }
  .plan-panel p {
    margin: 8px 0;
  }
  .plan-panel p:empty {
    display: none;
  }
  .plan-panel input {
    min-width: 0;
    width: 100%;
  }
  .plan-panel fieldset > label:first-of-type input {
    font-size: 16px;
    font-weight: 600;
  }

  .results {
    max-height: 185px;
    overflow: auto;
    display: grid;
    gap: 4px;
  }
  .result {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .results button {
    text-align: left;
    overflow-wrap: anywhere;
  }
  summary {
    padding: 12px 0;
    cursor: pointer;
  }
  .leg-strip {
    display: flex;
    gap: 2px;
    border-radius: 4px;
    overflow: hidden;
  }
  .leg-strip i {
    background: #458e87;
    height: 7px;
  }
  .leg-strip i:nth-child(even) {
    background: #80c5bb;
  }
  .leg-strip i.selected {
    background: #d94e79;
  }
  .target-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 26px;
    text-align: left;
    gap: 3px;
    padding: 8px 12px;
  }
  .target-row svg {
    grid-column: 2;
    grid-row: 1/3;
  }
  .target-row span {
    grid-column: 1;
    font:
      400 12px 'Chivo Mono',
      monospace;
  }
  .target-row[aria-pressed='true'] {
    box-shadow: inset 3px 0 #d94e79;
  }

  .route-row {
    display: flex;
    align-items: stretch;
    gap: 4px;
    margin: 8px 0;
  }
  .route-row .target-row {
    margin: 0;
  }
  .route-row.drop-target {
    outline: 2px dashed #358b80;
    outline-offset: 1px;
  }
  .reorder-grip {
    display: grid;
    place-items: center;
    flex: 0 0 44px;
    min-height: 44px;
    background: transparent;
    color: inherit;
    border: 1px solid #acbaba;
    border-radius: 6px;
    cursor: grab;
    touch-action: none;
  }
  .reorder-grip:active {
    cursor: grabbing;
  }
  .target-row b {
    overflow-wrap: anywhere;
    text-align: start;
  }
  dialog {
    width: min(24rem, calc(100vw - 2rem));
    padding: 1rem;
    color: inherit;
    background-color: var(--dialog-background, #f5f7f5);
    border: 1px solid #829696;
    border-radius: 0.6rem;
  }
  :global(.night) dialog {
    --dialog-background: #19292e;
  }
  dialog::backdrop {
    background: rgb(8 19 24 / 55%);
  }
  dialog p {
    margin-top: 0;
  }
</style>
