<script lang="ts">
  import { sunriseCharge } from './sunrise-charge';
  import type { Point } from './traffic';
  import { onMount } from 'svelte';
  import {
    equipmentLabel,
    houseReading,
    numericReading,
    prettyValue,
    sensorList,
    type Sensor,
  } from './systems';
  import SensorReading from './SensorReading.svelte';
  import VesselAlerts from './VesselAlerts.svelte';
  import EnergyHistory from './EnergyHistory.svelte';
  import { readRecordingWindow, type RecordPoint } from './records';
  let {
    energy,
    ondashboard,
    vessel,
    position,
    now,
  }: { ondashboard: () => void; energy: boolean; vessel: string; position?: Point; now: number } =
    $props();
  let sensors = $state.raw<Sensor[]>([]),
    name = $state(''),
    error = $state(''),
    search = $state(''),
    view = $state('Systems');
  let history = $state.raw<RecordPoint[]>([]);
  let received = $state<number | null>(null);
  let historyError = $state(false);
  const amps = $derived(
    energy && !error ? houseReading(sensors, now, 'current', 'A') : undefined,
  );
  const arrayWatts = $derived(
    numericReading(sensors, now, 'electrical.venus.totalPanelPower', 'W'),
  );
  const arrayAmps = $derived(
    numericReading(sensors, now, 'electrical.venus.totalPanelCurrent', 'A'),
  );
  const bankMeasurements = [
    ['Voltage', 'voltage', 'V'],
    ['Power', 'power', 'W'],
    ['Temperature', 'temperature', 'K'],
  ] as const;
  const dischargeTime = $derived.by(() => {
    if (amps === undefined || amps >= 0) return;
    const seconds = houseReading(sensors, now, 'capacity.timeRemaining', 's');
    if (seconds === undefined || seconds < 0) return;
    if (seconds > 0 && seconds < 60) return '<1 min';
    const minutes = Math.floor(seconds / 60);
    return minutes < 60
      ? minutes + ' min'
      : Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min';
  });
  const overnight = $derived(
    energy && !error ? sunriseCharge(sensors, position, now) : undefined,
  );
  const utcTime = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const query = $derived(search.trim().toLowerCase());
  const relevant = $derived(
    sensors.filter((s) =>
      energy
        ? s.path.startsWith('electrical.')
        : view === 'Sensors'
          ? s.path.toLowerCase().includes(query) ||
            s.source.toLowerCase().includes(query)
          : /^(tanks|propulsion|steering|design|watermaker|generator|electrical\.(switches|generator)|environment\.inside)\./.test(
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
  {#if energy}<button class="target-row" onclick={ondashboard}>House energy dashboard</button>{/if}
  {#if name}<p>{name}</p>{/if}
  {#if !energy}<label>
      View<select bind:value={view}>
        <option>Systems</option><option>Sensors</option><option>Alerts</option>
      </select>
    </label>{#if view === 'Sensors'}<label>
        Find sensor<input
          type="search"
          placeholder="Path or source"
          bind:value={search}
        />
      </label>{/if}
  {:else}
    <article class="instrument-group">
      <h3>House bank</h3>
      {#if amps === undefined}<p>Awaiting live shunt current</p>
      {:else}<b>
          {amps > 0 ? 'Charging' : amps < 0 ? 'Discharging' : 'Idle'} · {prettyValue(
            amps,
            'A',
          )}
        </b>{/if}
      {#if !error}
        {#each bankMeasurements as [label, field, unit]}
          {@const reading = houseReading(sensors, now, field, unit)}
          {#if reading !== undefined}
            <small>{label} · {prettyValue(reading, unit)}</small>
          {/if}
        {/each}
      {/if}
      {#if dischargeTime}<small>
          To discharge limit · {dischargeTime}
        </small>{/if}
    </article>
    <article class="instrument-group">
      <h3>House charge at sunrise</h3>
      {#if overnight?.percent !== undefined}
        <b>
          {Math.round(overnight.percent)}% estimated at {utcTime.format(
            overnight.sunrise,
          )} UTC
        </b>
        <small>
          Assumes net house current holds at {overnight.amps.toFixed(1)} A{#if overnight.volts !== undefined}
            and voltage at {overnight.volts.toFixed(1)} V{/if}
        </small>
      {:else}<p>{overnight?.message ?? 'Awaiting live readings'}</p>{/if}
    </article>
    {#if !error && (arrayWatts !== undefined || arrayAmps !== undefined)}
      <article class="instrument-group">
        <h3>Solar array</h3>
        <b>
          {[prettyValue(arrayWatts, 'W'), prettyValue(arrayAmps, 'A')]
            .filter((value) => value !== '—')
            .join(' · ')}
        </b>
      </article>
    {/if}
    <EnergyHistory {history} {now} {vessel} />
    {#if historyError}<p role="status">Local recording unavailable</p>{/if}
  {/if}
  {#if !energy && view === 'Alerts'}
    <VesselAlerts {sensors} {received} unavailable={Boolean(error)} />
  {:else}
    {#if error}<p role="status">{error}</p>{/if}
    {#each relevant as sensor (sensor.path)}
      <SensorReading
        {sensor}
        {now}
        label={!energy && view === 'Systems'
          ? equipmentLabel(sensor.path)
          : undefined}
      />
    {:else}<p>
        {view === 'Sensors' && query
          ? 'No matching sensors'
          : 'No reported readings'}
      </p>{/each}
  {/if}
</aside>
