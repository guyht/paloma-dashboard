<script lang="ts">
  import { Tabs } from 'bits-ui';
  import { Gauge, Ship, Zap } from '@lucide/svelte';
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
  const tabs = ['Systems','Sensors','Alerts'];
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

<aside class="plan-panel system-panel flex min-h-0 max-h-none! flex-col gap-2 overflow-hidden! border-0! bg-transparent! p-0! text-slate-100! [&_:is(article,section)]:text-(--ink)! [.night_&_:is(article,section)]:text-slate-100!
  [&_article]:m-0! [&_article]:min-w-0 [&_article]:rounded-2xl! [&_article:not([data-severity])]:border-0! [&_article]:p-3!
  [&_h3]:m-0! [&_h3]:mb-1! [&_h3]:min-h-0! [&_h3]:text-[13px]! [&_h3]:font-semibold! [&_h3]:text-teal-800! [.night_&_h3]:text-teal-200!
  [&_small]:text-xs! [.night_&_small]:text-slate-300! [&_b]:font-[family-name:var(--font-num)] [&_b]:tabular-nums
  [&_label]:m-0! [&_label]:min-w-0 [&_label]:font-semibold [&_label]:text-inherit! [&_label]:px-0.5
  [&_summary]:min-h-11 [&_button]:min-h-11! [&_button]:cursor-pointer [&_button]:rounded-xl!
  [&_:is(select,input)]:h-11! [&_:is(select,input)]:min-h-11! [&_:is(select,input)]:w-full! [&_:is(select,input)]:min-w-0 [&_:is(select,input)]:rounded-xl! [&_:is(select,input)]:text-base!
  [.night_&_:is(select,input)]:bg-white/10! [.night_&_:is(select,input)]:text-white!"
  aria-label={energy ? 'Energy' : 'Vessel systems'}>
  <div class="flex shrink-0 items-center gap-2 min-[851px]:mr-(--rail) rounded-2xl bg-(--ink) text-white p-1 pl-3 h-[52px]">
    <h1 class="m-0! flex gap-2 items-center text-[17px]! tracking-tight! whitespace-nowrap">
      {#if energy}<Zap class="text-(--mint)" size={19}/>Energy{:else}<Ship class="text-(--mint)" size={19}/>Vessel systems{/if}
    </h1>
    <span class="truncate text-sm text-slate-300">{name}</span>
    {#if energy}
      <button class="ml-auto flex shrink-0 gap-1.5 items-center bg-(--mint) text-(--ink) text-sm font-semibold border-0 px-3" aria-label="House energy dashboard" onclick={ondashboard}>
        <Gauge size={18}/>Dashboard
      </button>
    {/if}
  </div>
  {#if energy}
    <div class="min-h-0 overflow-y-auto overscroll-contain space-y-2">
      <div class="grid gap-2 sm:grid-cols-2 lg:has-[>:nth-child(3)]:grid-cols-3 sm:[&>article:last-child:nth-child(3)]:col-span-full lg:[&>article:last-child:nth-child(3)]:col-span-1 [&_b]:text-lg">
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
      </div>
      <section class="bg-white [.night_&]:bg-[#16252c] p-3 rounded-2xl grid gap-3 grid-cols-2 [&>*:not(label)]:col-span-full [&_figure]:w-full [&_figure]:max-w-2xl [&_figure]:mx-auto!">
        <EnergyHistory {history} {now} {vessel} />
        {#if historyError}<p role="status">Local recording unavailable</p>{/if}
      </section>
      {@render readings()}
    </div>
  {:else}
    <Tabs.Root bind:value={view} class="flex min-h-0 flex-col gap-2">
      <Tabs.List aria-label="View" class="flex shrink-0 p-1 gap-1 rounded-2xl bg-(--ink) max-w-xl">
        {#each tabs as tab}
          <Tabs.Trigger value={tab} class="flex-1 border-0 bg-transparent text-white text-sm font-semibold aria-selected:bg-(--mint) aria-selected:text-(--ink) motion-safe:transition-colors">{tab}</Tabs.Trigger>
        {/each}
      </Tabs.List>
      {#each tabs as tab}
        <Tabs.Content value={tab} class="min-h-0 overflow-y-auto overscroll-contain space-y-2">
          {#if view === tab && tab === 'Alerts'}
            <VesselAlerts {sensors} {received} unavailable={Boolean(error)} />
          {:else if view === tab}
            {#if tab === 'Sensors'}
              <label class="sticky top-0 bg-(--ink) py-1 rounded-xl">
                <span class="sr-only">Find sensor</span>
                <input type="search" placeholder="Path or source" bind:value={search}/>
              </label>
            {/if}
            {@render readings()}
          {/if}
        </Tabs.Content>
      {/each}
    </Tabs.Root>
  {/if}
</aside>

{#snippet readings()}
  <div class="grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))]">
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
  </div>
{/snippet}
