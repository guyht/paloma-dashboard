<script lang="ts">
  import { activateRoute } from './course';
  import { onMount } from 'svelte';
  import {
    leg,
    listResources,
    validPoint,
    type Resource,
  } from './routes.svelte';
  import {
    loadManifest,
    loadFrame,
    nearestFrame,
    sample,
    type Manifest,
  } from './weather';

  let { speed = $bindable() }: { speed: number } = $props();
  let activating = $state(false),
    activation = $state('');
  async function activate() {
    activating = true;
    try {
      await activateRoute(id);
      activation = 'Route active';
    } catch (e) {
      activation = e instanceof Error ? e.message : 'Activation unconfirmed';
    } finally {
      activating = false;
    }
  }
  let routes = $state.raw<Record<string, Resource>>({}),
    id = $state(''),
    offset = $state(0),
    start = $state(Date.now()),
    manifest = $state.raw<Manifest>(),
    error = $state('');
  let rows = $state.raw<
    {
      nm: number;
      bearing: number;
      eta: number;
      wind: number | null;
      cached?: boolean;
    }[]
  >([]);
  onMount(() => {
    const c = new AbortController();
    listResources('routes')
      .then((values) => {
        routes = values;
        id = Object.keys(values)[0] ?? '';
      })
      .catch(() => (error = 'Routes unavailable'));
    loadManifest(c.signal)
      .then((m) => (manifest = m))
      .catch(() => {
        if (!c.signal.aborted) error = 'Forecast unavailable';
      });
    return () => c.abort();
  });
  $effect(() => {
    const points = routes[id]?.feature.geometry.coordinates;
    const depart = start + offset * 3600000,
      kn = speed,
      layer = manifest?.layers.wind;
    if (!Array.isArray(points) || !points.every(validPoint) || !(kn > 0)) {
      rows = [];
      return;
    }
    const c = new AbortController();
    let eta = depart;
    const legs = points.slice(1).map((p, i) => {
      const l = leg(points[i], p);
      eta += (l.nm / kn) * 3600000;
      return { ...l, eta, p };
    });
    rows = legs.map((l) => ({ ...l, wind: null }));
    if (layer) {
      const frames = new Map<number, ReturnType<typeof loadFrame>>();
      Promise.all(
        legs.map(async (l) => {
          let wind = null,
            cached = false;
          if (
            l.eta >= Date.parse(layer.frames[0].valid) &&
            l.eta <= Date.parse(layer.frames.at(-1)!.valid)
          ) {
            const i = nearestFrame(layer, l.eta);
            if (!frames.has(i)) frames.set(i, loadFrame(layer, i, c.signal));
            try {
              const frame = await frames.get(i)!;
              wind = sample(layer, frame, l.p);
              cached = !!frame.cached;
            } catch {
              /* A missing frame leaves this leg blank. */
            }
          }
          return { ...l, wind, cached };
        }),
      ).then((next) => {
        if (!c.signal.aborted) rows = next;
      });
    }
    return () => c.abort();
  });
</script>

<aside class="plan-panel" aria-label="Passage planning">
  <h1>Passage planning</h1>
  <label>
    Passage route<select bind:value={id}>
      {#each Object.entries(routes) as [key, r]}<option value={key}>
          {r.name}
        </option>{/each}
    </select>
  </label>
  {#if !id}<p>Save a route in Plan to compare departures.</p>{/if}
  <label>
    Boat speed (kn)<input type="number" min=".1" step=".1" bind:value={speed} />
  </label>
  <label>
    Departure<select bind:value={offset}>
      <option value={0}>Now</option><option value={2}>In 2 hours</option><option
        value={12}
      >
        In 12 hours
      </option>
    </select>
  </label>
  {#each rows as row, i}<article class="instrument-group">
      <h2>Leg {i + 1}</h2>
      <b>{row.nm.toFixed(2)} nm · {Math.round(row.bearing)}°T</b>
      <p>
        ETA {new Date(row.eta).toLocaleString()} · Wind {row.wind?.toFixed(1) ??
          '—'} kn {row.cached ? '· Cached' : ''}
      </p>
    </article>{/each}
  {#if manifest}<p>
      {manifest.source}{manifest.cached ? ' · Cached run' : ''}
    </p>{/if}<span role="status">{error}</span>
  {#if id}<button disabled={activating} onclick={activate}>
      Activate route
    </button><span role="status">{activation}</span>{/if}
</aside>
