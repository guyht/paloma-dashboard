<script lang="ts">
  import { onMount } from 'svelte';
  import { sensorList, prettyValue, type Sensor } from './systems';
  import VesselAlerts from './VesselAlerts.svelte';
  import EnergyHistory from './EnergyHistory.svelte';
  import { readRecordingWindow, type RecordPoint } from './records';
  let {
    energy,
    vessel,
    now,
  }: { energy: boolean; vessel: string; now: number } = $props();
  let sensors = $state.raw<Sensor[]>([]),
    name = $state(''),
    error = $state(''),
    search = $state(''),
    view = $state('Systems');
  let history = $state.raw<RecordPoint[]>([]);
  let received = $state<number | null>(null);
  let historyError = $state(false);
  const relevant = $derived(
    sensors.filter((s) =>
      energy
        ? s.path.startsWith('electrical.')
        : view === 'Sensors'
          ? s.path.toLowerCase().includes(search.toLowerCase())
          : /^(tanks|propulsion|steering|design|watermaker|generator|electrical\.switches|environment\.inside)\./.test(
              s.path,
            ),
    ),
  );
  onMount(() => {
    let timer: ReturnType<typeof setTimeout>;
    const c = new AbortController();
    async function load() {
      try {
        const res = await fetch('/signalk/v1/api/vessels/self', {
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(6000)]),
          cache: 'no-store',
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (c.signal.aborted) return;
        sensors = sensorList(data);
        received = Date.now();
        name =
          typeof data.name === 'string' ? data.name : (data.name?.value ?? '');
        error = '';
      } catch {
        if (!c.signal.aborted) error = 'Readings unavailable';
      }
      if (!c.signal.aborted && energy && vessel) {
        try {
          const end = Date.now();
          history = await readRecordingWindow(vessel, end - 86400000, end);
          historyError = false;
        } catch {
          historyError = true;
        }
      }
      if (!c.signal.aborted) timer = setTimeout(load, 5000);
    }
    load();
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  });
</script>

<aside
  class="plan-panel system-panel"
  aria-label={energy ? 'Energy' : 'Vessel systems'}
>
  <h1>{energy ? 'Energy' : 'Vessel systems'}</h1>
  {#if name}<p>{name}</p>{/if}
  {#if !energy}<label>
      View<select bind:value={view}>
        <option>Systems</option><option>Sensors</option><option>Alerts</option>
      </select>
    </label>{#if view === 'Sensors'}<label>
        Find sensor<input type="search" bind:value={search} />
      </label>{/if}
  {:else}
    <EnergyHistory {history} {now} />
    {#if historyError}<p role="status">Local recording unavailable</p>{/if}
  {/if}
  {#if !energy && view === 'Alerts'}
    <VesselAlerts {sensors} {received} unavailable={Boolean(error)} />
  {:else}
    {#if error}<p role="status">{error}</p>{/if}
    {#each relevant as sensor (sensor.path)}
      <article class="instrument-group">
        <h3>{sensor.path.split('.').join(' / ')}</h3>
        {#if sensor.path.startsWith('notifications.')}<b>
            {(sensor.value as { message?: string })?.message ?? '—'}
          </b>
        {:else}<b>{prettyValue(sensor.value, sensor.unit)}</b>{/if}
        <small>
          {sensor.source} · updated {Math.max(
            0,
            Math.floor((now - sensor.time) / 1000),
          )} s ago
        </small>
      </article>
    {:else}<p>No reported readings</p>{/each}
  {/if}
</aside>
