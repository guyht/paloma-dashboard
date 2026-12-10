<script lang="ts">
  import { onMount } from 'svelte';
  import { sensorList, prettyValue, type Sensor } from './systems';
  import { readTracks, type RecordPoint } from './records';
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
  let history = $state.raw<RecordPoint[]>([]),
    energyPath = $state('electrical.batteries.house.voltage');
  const relevant = $derived(
    sensors.filter((s) =>
      energy
        ? s.path.startsWith('electrical.')
        : view === 'Alerts'
          ? s.path.startsWith('notifications.') && s.value !== null
          : view === 'Sensors'
            ? s.path.toLowerCase().includes(search.toLowerCase())
            : /^(tanks|propulsion|steering|design|watermaker|generator|electrical\.switches|environment\.inside)\./.test(
                s.path,
              ),
    ),
  );
  const trace = $derived.by(() => {
    const series = history.filter(
      (r) =>
        r.time >= now - 86400000 && Number.isFinite(r.readings[energyPath]),
    );
    if (series.length < 2) return '';
    const values = series.map((r) => r.readings[energyPath]);
    const min = Math.min(...values),
      max = Math.max(...values),
      start = series[0].time,
      span = series.at(-1)!.time - start;
    return series
      .map(
        (r) =>
          ((r.time - start) / span) * 300 +
          ',' +
          (74 -
            ((r.readings[energyPath] - min) / Math.max(0.01, max - min)) * 65),
      )
      .join(' ');
  });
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
        name =
          typeof data.name === 'string' ? data.name : (data.name?.value ?? '');
        error = '';
        if (energy && vessel)
          history = (await readTracks(vessel))
            .flat()
            .sort((a, b) => a.time - b.time);
      } catch {
        if (!c.signal.aborted) error = 'Readings unavailable';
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
  {:else}<label>
      Last 24 hours<select bind:value={energyPath}>
        <option value="electrical.batteries.house.voltage">
          House voltage · V
        </option><option value="electrical.batteries.house.power">
          House power · W
        </option><option
          value="electrical.batteries.house.capacity.stateOfCharge"
        >
          State of charge · fraction
        </option>
      </select>
    </label>
    {#if trace}<svg
        viewBox="0 0 300 80"
        role="img"
        aria-label="Recorded house readings"
      >
        <polyline
          points={trace}
          fill="none"
          stroke="#338b83"
          stroke-width="2"
        />
      </svg>{:else}<p>Awaiting recorded samples</p>{/if}{/if}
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
  {:else}<p>
      {view === 'Alerts' ? 'No reported alerts' : 'No reported readings'}
    </p>{/each}
</aside>
