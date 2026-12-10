<script lang="ts">
  import { onMount } from 'svelte';
  import {
    RouteEditor,
    listResources,
    putResource,
    leg,
    validPoint,
    type Resource,
  } from './routes.svelte';
  let { editor }: { editor: RouteEditor } = $props();
  let routes = $state.raw<Record<string, Resource>>({}),
    waypoints = $state.raw<Record<string, Resource>>({});
  let message = $state(''),
    waypointName = $state(''),
    waypointBusy = $state(false);
  const legs = $derived(
    editor.points.slice(1).map((point, i) => leg(editor.points[i], point)),
  );
  async function reload() {
    [routes, waypoints] = await Promise.all([
      listResources('routes'),
      listResources('waypoints'),
    ]);
  }
  function report(error: unknown) {
    message = error instanceof Error ? error.message : 'Provider unavailable';
  }
  onMount(() => {
    reload().catch(report);
  });
  async function save() {
    try {
      await editor.save();
      await reload();
      message = 'Route saved';
    } catch (e) {
      report(e);
    }
  }
  async function saveMark() {
    const p = editor.points[editor.selected];
    if (!p) return;
    waypointBusy = true;
    try {
      await putResource('waypoints', crypto.randomUUID(), {
        name: waypointName.trim(),
        feature: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: p },
        },
      });
      await reload();
      message = 'Waypoint saved';
      waypointName = '';
    } catch (e) {
      report(e);
    } finally {
      waypointBusy = false;
    }
  }
</script>

<aside class="plan-panel" aria-label="Route editor">
  <h1>Route planner</h1>
  <fieldset disabled={editor.busy || waypointBusy}>
    <label>
      Saved routes<select
        value={editor.id}
        onchange={(e) => {
          const id = e.currentTarget.value;
          try {
            editor.load(id, routes[id]);
            message = '';
          } catch (err) {
            report(err);
          }
        }}
      >
        <option value="">
          New route
        </option>{#each Object.entries(routes) as [id, route]}<option
            value={id}
          >
            {route.name}
          </option>{/each}
      </select>
    </label>
    <label>Route name<input bind:value={editor.name} /></label>
    <p>
      {editor.operation === 'move'
        ? 'Tap the new position'
        : editor.operation === 'insert'
          ? 'Tap to insert after the selected point'
          : 'Tap the chart to add a point'}
    </p>
    {#each editor.points as p, i}<button
        class="target-row"
        aria-pressed={editor.selected === i}
        onclick={() => (editor.selected = i)}
      >
        <b>WP {i + 1}</b><span>
          {i
            ? legs[i - 1].nm.toFixed(2) +
              ' nm · ' +
              Math.round(legs[i - 1].bearing) +
              '°T'
            : 'Start'}
        </span>
      </button>{/each}
    {#if editor.selected >= 0}<div class="plan-actions">
        <button onclick={() => (editor.operation = 'move')}>Move</button><button
          onclick={() => (editor.operation = 'insert')}
        >
          Insert after
        </button><button
          onclick={() => {
            editor.replace(
              editor.points.filter((_, i) => i !== editor.selected),
            );
            editor.selected = -1;
          }}
        >
          Remove point
        </button>
      </div>
      <label>Waypoint name<input bind:value={waypointName} /></label><button
        disabled={!waypointName.trim()}
        onclick={saveMark}
      >
        Save waypoint
      </button>{/if}
    {#if Object.keys(waypoints).length}<label>
        Add saved waypoint<select
          value=""
          onchange={(e) => {
            const p =
              waypoints[e.currentTarget.value]?.feature.geometry.coordinates;
            if (validPoint(p)) editor.place(p);
            e.currentTarget.value = '';
          }}
        >
          <option value="">
            Choose waypoint
          </option>{#each Object.entries(waypoints) as [id, w]}<option
              value={id}
            >
              {w.name}
            </option>{/each}
        </select>
      </label>{/if}
    <p>
      <b>{legs.reduce((total, l) => total + l.nm, 0).toFixed(2)} nm</b> · {editor
        .points.length} points
    </p>
    <div class="plan-actions">
      <button disabled={!editor.history.length} onclick={() => editor.undo()}>
        Undo
      </button><button
        disabled={editor.points.length < 2}
        onclick={() => editor.replace([...editor.points].reverse())}
      >
        Reverse
      </button><button
        disabled={editor.points.length < 2 || !editor.name.trim()}
        onclick={save}
      >
        Save route
      </button>
    </div>
  </fieldset>
  <span role="status">{message}</span>
</aside>
