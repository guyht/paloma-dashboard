<script lang="ts">
  import EnergyPlot from './EnergyPlot.svelte';
  import {
    houseReading,
    numericReading,
    prettyValue,
    sensorList,
    equipmentSession,
    type Sensor,
  } from './systems';
  import {
    analyseEnergy,
    houseLoad,
    dcPath,
    inverterPath,
    solarPath,
    loadEnergy,
    type EnergyRow,
  } from './house-energy';
  import { readRecordingWindow, recordingInterval } from './records';

  let { now: clockTime, vessel }: { now: number; vessel: string } = $props();

  let cursor = $state<number>();
  let enlarged = $state<HTMLElement>();
  function enlarge(node: HTMLElement) {
    const title = node.querySelector('h2');
    if(!title)return;
    const button=document.createElement('button');
    button.textContent=title.textContent;
    button.title='Expand or restore graph';
    button.setAttribute('aria-pressed','false');
    button.onclick=()=>{
      enlarged= enlarged===node ? undefined : node;
      node.classList.toggle('enlarged',!!enlarged);
      button.setAttribute('aria-pressed',String(!!enlarged));
    };
    title.replaceChildren(button);
  }
  let sensors = $state.raw<Sensor[]>([]);
  let received = $state<number | null>(null);
  const now = $derived(Math.max(clockTime, received ?? 0));
  let error = $state('');
  let rows = $state.raw<EnergyRow[]>([]);
  let remote = $state(false);
  $effect(() => {
    const id = vessel;
    rows = [];
    remote = false;
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const end = Date.now();
      let history: EnergyRow[] = [];
      try {
        history = await loadEnergy(
          id,
          end,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        );
      } catch {
        if (controller.signal.aborted) return;
      }
      const server = history.length > 0;
      if (!server)
        history = await readRecordingWindow(id, end - 7 * 86400000, end).catch(
          () => [],
        );
      if (controller.signal.aborted) return;
      rows = history;
      remote = server;
      timer = setTimeout(refresh, server ? 300000 : 60000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
  let range = $state<24 | 72 | 168>(24);

  $effect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const res = await fetch('/signalk/v1/api/vessels/self', {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(6000),
          ]),
          cache: 'no-store',
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (controller.signal.aborted) return;
        sensors = sensorList(data);
        received = Date.now();
        error = '';
      } catch {
        if (!controller.signal.aborted) error = 'Readings unavailable';
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 5000);
    }
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });

  const ranges = [
    [24, '24H'],
    [72, '3D'],
    [168, '7D'],
  ] as const;

  /* ---------- live readings ------------------------------------------------ */
  const soc = $derived(
    houseReading(sensors, now, 'capacity.stateOfCharge', 'ratio'),
  );
  const volts = $derived(houseReading(sensors, now, 'voltage', 'V'));
  const amps = $derived(houseReading(sensors, now, 'current', 'A'));
  const watts = $derived(houseReading(sensors, now, 'power', 'W'));

  const controllerWatts = $derived(
    sensors
      .filter((s) =>
        /^electrical\.solar\.[^.]+\.(panelPower|power)$/.test(s.path),
      )
      .filter(
        (s) =>
          s.unit === 'W' && now - s.time < 10000 && typeof s.value === 'number',
      )
      .map((s) => ({ id: s.path.split('.')[2], watts: s.value as number })),
  );
  const solarWatts = $derived(
    numericReading(sensors, now, 'electrical.venus.totalPanelPower', 'W') ??
      (controllerWatts.length
        ? controllerWatts.reduce((sum, c) => sum + c.watts, 0)
        : undefined),
  );

  const reading = (path: string, unit: string) =>
    numericReading(sensors, now, path, unit);
  const outside = $derived(reading('environment.outside.temperature', 'K'));
  const inside = $derived(reading('environment.inside.temperature', 'K'));
  const water = $derived(reading('environment.water.temperature', 'K'));
  const outsideHumidity = $derived(
    reading('environment.outside.relativeHumidity', 'ratio') ??
      reading('environment.outside.humidity', 'ratio'),
  );
  const insideHumidity = $derived(
    reading('environment.inside.relativeHumidity', 'ratio') ??
      reading('environment.inside.humidity', 'ratio'),
  );

  const equipment = (prefix: string, field: string) => {
    const sensor = sensors.find((s) => s.path === `${prefix}.${field}`);
    if (!sensor) return undefined;
    return { value: sensor.value, age: now - sensor.time, sensor };
  };
  const watermaker = $derived({
    hours: equipment('tanks.freshWater.watermaker', 'runTimeHours'),
    litres: equipment('tanks.freshWater.watermaker', 'totalProduced'),
    session: equipment('tanks.freshWater.watermaker', 'session'),
    state: equipment('tanks.freshWater.watermaker', 'state'),
  });
  const generator = $derived({
    hours: equipment('propulsion.generator', 'runTimeHours'),
    fuel: equipment('propulsion.generator', 'fuelUsed'),
    session: equipment('propulsion.generator', 'session'),
    state: equipment('propulsion.generator', 'state'),
  });
  /* Fuel comes in two shapes on real boats: an estimate object
     {remaining, capacity} published by the engine bridge, or a raw tank level
     that has to be multiplied by the tank's capacity. */
  const fuel = $derived.by(() => {
    const estimate = sensors.find(
      (s) =>
        /^tanks\.fuel\.[^.]+\.estimate$/.test(s.path) &&
        s.value &&
        typeof s.value === 'object',
    );
    if (estimate) {
      const value = estimate.value as {
        remaining?: number;
        capacity?: number;
        available?: boolean;
        warning?: string;
      };
      if (
        value.available !== false &&
        typeof value.remaining === 'number' &&
        value.remaining >= 0 &&
        value.capacity &&
        value.remaining <= value.capacity
      ) {
        const capacity =
          typeof value.capacity === 'number' ? value.capacity : undefined;
        return {
          litres: value.remaining,
          capacity,
          ratio: capacity ? value.remaining / capacity : undefined,
          estimate: true,
          age: now - estimate.time,
          warning: value.warning,
        };
      }
    }
    const level = sensors.find((s) =>
      /^tanks\.fuel\.[^.]+\.(currentLevel|currentVolume)$/.test(s.path),
    );
    if (!level) return undefined;
    const tank = level.path.split('.').slice(0, 3).join('.');
    const capacity = sensors.find((s) => s.path === `${tank}.capacity`);
    const raw = typeof level.value === 'number' ? level.value : undefined;
    if (raw === undefined) return undefined;
    const capacityL =
      typeof capacity?.value === 'number' && capacity.value > 0
        ? capacity.value * (capacity.unit === 'L' ? 1 : 1000)
        : undefined;
    const volume = /currentVolume$/.test(level.path);
    const litres = volume
      ? raw * (level.unit === 'L' ? 1 : 1000)
      : capacityL && capacityL * raw;
    const ratio = volume
      ? capacityL && litres !== undefined
        ? litres / capacityL
        : undefined
      : raw;
    if (raw < 0 || (ratio !== undefined && ratio > 1)) return;
    return {
      litres,
      capacity: capacityL,
      ratio,
      estimate: false,
      age: now - level.time,
      warning: undefined,
    };
  });

  const liveLoad = $derived(
    houseLoad(reading(dcPath, 'W'), reading(inverterPath, 'W')),
  );
  const sessionText = (entry?: { sensor: Sensor }) =>
    entry
      ? (entry.sensor.value as { running?: boolean; complete?: boolean } | null)
          ?.running && !(entry.sensor.value as { complete?: boolean }).complete
        ? 'This session · Start unknown'
        : equipmentSession(entry.sensor)
      : undefined;

  const age = (ms: number | undefined) =>
    ms === undefined
      ? ''
      : ms < 90000
        ? `${Math.round(ms / 1000)} s`
        : `${Math.round(ms / 60000)} min`;

  const interval = $derived(remote ? 300000 : recordingInterval);
  const plotRows = $derived(
    rows.map((row) => {
      const readings = { ...row.readings };
      const load = houseLoad(readings[dcPath], readings[inverterPath]);
      if (load !== undefined) readings.houseLoad = load;
      for (const area of ['inside', 'outside']) {
        const prefix = 'environment.' + area;
        readings[prefix + '.relativeHumidity'] ??=
          readings[prefix + '.humidity'];
      }
      return { time: row.time, readings };
    }),
  );
  const percent = (v: number) => v * 100;
  const celsius = (v: number) => v - 273.15;
  const signed = (v: number, digits: number) =>
    (v > 0 ? '+' : '') + v.toFixed(digits);
  const plotEnd = $derived(Math.floor(now / 60000) * 60000);
  const daily = $derived(
    analyseEnergy(
      rows,
      rows.length ? Math.floor(now / 60000) * 60000 : now,
      remote ? 300000 : recordingInterval,
    ),
  );
  const kwh = (value?: number) =>
    value === undefined ? '—' : value.toFixed(1);
</script>
<svelte:window onpointerdown={e=>{if(!(e.target as Element).closest('.plot')) cursor=undefined}}
 onkeydown={e=>{if(e.key==='Escape'){cursor=undefined;enlarged?.querySelector('button')?.click()}}}/>

<section class="boat-screen" aria-label="Boat information">
  <div class="bd-head">
    <h1>
      Boat <span>
        · House energy · Panama time · {remote ? 'Signal K' : 'Local'}
      </span>
    </h1>
    <div class="bd-range" role="group" aria-label="History window">
      {#each ranges as [hours, label]}
        <button aria-pressed={range === hours} onclick={() => (range = hours)}>
          {label}
        </button>
      {/each}
    </div>
    <p class="bd-updated">
      {#if error}{error}{:else if received}updated {age(now - received)} ago{:else}reading…{/if}
    </p>
  </div>

  <div class="bd-grid">
    <!-- Row 1 · equipment -->
    <article class="bd-tile">
      <div class="bd-cap">
        <h2>Watermaker tracking</h2>
        {#if watermaker.state}<span class="bd-chip">
            {watermaker.state.value}
          </span>{/if}
      </div>
      {#if watermaker.hours}
        <p class="bd-pair">
          <span>
            <b>{prettyValue(watermaker.hours.value, 'h')}</b><small>
              hours
            </small>
          </span>
          <span>
            <b>
              {watermaker.litres
                ? prettyValue(watermaker.litres.value, 'L')
                : '—'}
            </b><small>total water</small>
          </span>
        </p>
        <p class="bd-note">
          {sessionText(watermaker.session) ?? 'Last session —'}
        </p>
      {:else}
        <p class="bd-empty">No watermaker on this server</p>
      {/if}
    </article>

    <article class="bd-tile">
      <div class="bd-cap">
        <h2>Generator</h2>
        {#if generator.state}<span
            class="bd-chip"
            data-on={/^(on|running|true)$/i.test(String(generator.state.value))}
          >
            {generator.state.value}
          </span>{/if}
      </div>
      {#if generator.hours}
        <p class="bd-pair">
          <span>
            <b>{prettyValue(generator.hours.value, 'h')}</b><small>hours</small>
          </span>
          <span>
            <b>
              {generator.fuel ? prettyValue(generator.fuel.value, 'L') : '—'}
            </b><small>fuel used</small>
          </span>
        </p>
        <p class="bd-note">
          {sessionText(generator.session) ?? 'This session —'}
        </p>
      {:else}
        <p class="bd-empty">No generator on this server</p>
      {/if}
    </article>

    <article class="bd-tile">
      <div class="bd-cap">
        <h2>
          Fuel {fuel?.estimate ? 'estimate' : ''}
          {fuel?.capacity ? '· ' + Math.round(fuel.capacity) + ' L' : ''}
        </h2>
      </div>
      {#if fuel}
        <p class="bd-hero">
          <b>
            {fuel.litres !== undefined ? fuel.litres.toFixed(1) : '—'}
          </b><small>L</small>
          <em>
            {fuel.ratio !== undefined
              ? (fuel.ratio * 100).toFixed(1) + '%'
              : ''}
          </em>
        </p>
        <div class="bd-bar">
          <span style="width:{Math.round((fuel.ratio ?? 0) * 100)}%"></span>
        </div>
        <p class="bd-note neutral">
          {fuel.age >= 30000 ? 'Stale · ' : ''}{fuel.warning ||
            (fuel.estimate ? 'Estimated remaining' : 'Tank level · Signal K')}
        </p>
      {:else}
        <p class="bd-empty">No tank level on this server</p>
      {/if}
    </article>

    <!-- Row 2 · the bank -->
    <article class="bd-tile">
      <div class="bd-cap">
        <h2>House · bank</h2>
        {#if volts !== undefined}<span class="bd-chip">
            {volts.toFixed(2)} V
          </span>{/if}
      </div>
      <div class="bd-hero large">
        <i class="battery"><i style:height={(soc ?? 0) * 100 + '%'}></i></i>
        <b>
          {soc === undefined ? '—' : (soc * 100).toFixed(1)}<small
            style="font-size:inherit"
          >
            %
          </small>
        </b>
        <div class="bank-values">
          {amps === undefined ? '—' : signed(amps, 1)} A<br />{watts ===
          undefined
            ? '—'
            : signed(watts, 0)} W
        </div>
      </div>
      <p class="bd-note">Signed net battery power · + charging / − draw</p>
    </article>

    <article class="bd-tile">
      <div class="bd-cap">
        <h2>Estimated EOD balance</h2>
        <b class="balance">{kwh(daily.balance)} kWh</b>
      </div>
      {#if daily.balance !== undefined}
        <div class="balance-bar">
          <i
            style:left={Math.max(
              0,
              Math.min(
                100,
                50 +
                  (50 * daily.balance) /
                    Math.max(1, daily.average.consumption ?? 0),
              ),
            ) + '%'}
          ></i>
        </div>
        <div class="scale">
          <span>Behind</span><span>Meets typical use</span><span>Ahead</span>
        </div>
        <p class="bd-note">
          Solar forecast {kwh(daily.predicted)} / typical use {kwh(
            daily.average.consumption,
          )} kWh
        </p>
      {:else}
        <p class="bd-empty">Awaiting sufficient solar and load history</p>
      {/if}
      <p class="bd-note">
        Solar now <b>
          {solarWatts === undefined ? '—' : Math.round(solarWatts)} W
        </b>
        · Consumption
        <b>{liveLoad === undefined ? '—' : Math.round(liveLoad)} W</b>
        · {kwh(daily.days[6].production)} kWh solar today
      </p>
    </article>
    <article class="bd-tile">
      <div class="bd-cap"><h2>Average consumption · kWh / day</h2></div>
      <table>
        <thead>
          <tr><th>Period</th><th>Day</th><th>Night</th><th>Total</th></tr>
        </thead>
        <tbody>
          {#each [daily.yesterday, daily.average] as period, i}
            <tr>
              <th>{i ? 'Previous 7 days' : 'Previous day'}</th><td>
                {kwh(period.daytime)}
              </td><td>{kwh(period.night)}</td><td>
                {kwh(period.consumption)}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="bd-note">
        Night 23:00–07:00 · {Math.round(daily.yesterday.coverage * 100)}%
        yesterday · {daily.count} eligible days
      </p>
    </article>

    <!-- Row 3 · charts -->
    <article use:enlarge class="bd-tile wide">
      <div class="bd-cap">
        <h2>Production vs consumption · kWh / day</h2>
        <span class="bd-legend">
          <i style="background:var(--bd-solar)"></i>Production
          <i style="background:var(--bd-warn)"></i>Consumption
        </span>
      </div>
      {#if daily.days.some((d) => d.production !== undefined || d.consumption !== undefined)}
        <div class="bd-bars">
          <div class="bar-axis">
            <span>{kwh(daily.peak)}</span><span>
              {kwh(daily.peak / 2)}
            </span><span>0</span>
          </div>
          {#each daily.days as day}
            <div class="bd-day">
              <output>{day.label} · Production {kwh(day.production)} / Consumption {kwh(day.consumption)} kWh</output>
              <div class="bd-day-bars">
                <span
                  style="height:{((day.production ?? 0) / daily.peak) * 100}%"
                  title={'Production · ' + kwh(day.production) + ' kWh'}
                ></span>
                <span
                  style="height:{((day.consumption ?? 0) / daily.peak) * 100}%"
                  title={'Consumption · ' + kwh(day.consumption) + ' kWh'}
                ></span>
              </div>
              <small>
                {day.label}<br />{day.partial ? 'partial' : 'recorded'}
              </small>
            </div>
          {/each}
        </div>
      {:else}
        <p class="bd-empty bd-chart-empty">
          Collecting the first day of samples
        </p>
      {/if}
    </article>

    <article use:enlarge class="bd-tile wide">
      <h2>House bank · SOC / voltage</h2>
      <EnergyPlot bind:cursor
        rows={plotRows}
        end={plotEnd}
        hours={range}
        {interval}
        dual
        series={[
          {
            label: 'SOC (%)',
            path: 'electrical.batteries.house.capacity.stateOfCharge',
            convert: percent,
          },
          { label: 'Voltage (V)', path: 'electrical.batteries.house.voltage' },
        ]}
      />
    </article>
    <article use:enlarge class="bd-tile">
      <h2>Solar / house consumption · W</h2>
      <EnergyPlot bind:cursor
        rows={plotRows}
        end={plotEnd}
        hours={range}
        {interval}
        series={[
          { label: 'Solar (W)', path: solarPath },
          { label: 'House consumption (W)', path: 'houseLoad' },
        ]}
      />
    </article>
    <article use:enlarge class="bd-tile">
      <h2>Inside / outside / water · °C</h2>
      <EnergyPlot bind:cursor
        rows={plotRows}
        end={plotEnd}
        hours={range}
        {interval}
        series={[
          {
            label: 'Inside (°C)',
            path: 'environment.inside.temperature',
            convert: celsius,
          },
          {
            label: 'Outside (°C)',
            path: 'environment.outside.temperature',
            convert: celsius,
          },
          {
            label: 'Water (°C)',
            path: 'environment.water.temperature',
            convert: celsius,
          },
        ]}
      />
      <p class="bd-note">
        {[inside, outside, water]
          .map((v) => (v === undefined ? '—' : celsius(v).toFixed(1)))
          .join(' / ')} °C
      </p>
    </article>
    <article use:enlarge class="bd-tile">
      <h2>Inside / outside humidity · %</h2>
      <EnergyPlot bind:cursor
        rows={plotRows}
        end={plotEnd}
        hours={range}
        {interval}
        series={[
          {
            label: 'Inside (%)',
            path: 'environment.inside.relativeHumidity',
            convert: percent,
          },
          {
            label: 'Outside (%)',
            path: 'environment.outside.relativeHumidity',
            convert: percent,
          },
        ]}
      />
      <p class="bd-note">
        {[insideHumidity, outsideHumidity]
          .map((v) => (v === undefined ? '—' : percent(v).toFixed(1)))
          .join(' / ')} %
      </p>
    </article>
  </div>
</section>

<style>
  table {
    width: 100%;
    font: 12px var(--font-mono);
    text-align: right;
  }
  th {
    font: 12px var(--font-ui);
    color: var(--bd-dim);
  }
  th:first-child {
    text-align: left;
  }
  td:last-child,
  .balance {
    color: var(--bd-warn);
    font-weight: 700;
  }
  .balance {
    font: 700 clamp(16px, 2vw, 28px) var(--font-mono);
  }

  .boat-screen {
    display: flex;
    flex-direction: column;
    --bd-bg: #edefe8;
    --bd-panel: #ffffff;
    --bd-ink: #151b26;
    --bd-dim: #69738a;
    --bd-rule: #dcdfd4;
    --bd-accent: #0a9e96;
    --bd-warn: #d97e0b;
    --bd-solar: #2f8f4e;
    height: 100%;
    overflow: auto;
    padding: 8px 12px 10px;
    background: var(--bd-bg);
    color: var(--bd-ink);
    font-family: var(--font-ui);
  }
  :global(main.night) .boat-screen {
    --bd-bg: #060a11;
    --bd-panel: #0c121c;
    --bd-ink: #e6ebf4;
    --bd-dim: #94a0b5;
    --bd-rule: #1a2334;
    --bd-accent: #38e2d4;
    --bd-warn: #ffb02e;
    --bd-solar: var(--bd-accent);
  }
  .bd-head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 2px 2px 10px;
  }
  .bd-head h1 {
    margin: 0;
    font: 400 10px/1.1 var(--font-label);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--bd-dim);
  }
  .bd-head h1 span {
    color: var(--bd-dim);
    opacity: 0.8;
  }
  .bd-range {
    display: flex;
    gap: 2px;
    margin-left: auto;
    border: 1px solid var(--bd-rule);
    border-radius: 6px;
    padding: 2px;
  }
  .bd-range button {
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--bd-dim);
    font: 400 10px/1 var(--font-label);
    letter-spacing: 0.05em;
    padding: 5px 9px;
  }
  .bd-range button[aria-pressed='true'] {
    background: var(--bd-accent);
    color: #06131a;
  }
  .bd-updated {
    margin: 0;
    font: 400 10px/1.2 var(--font-mono);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--bd-dim);
  }
  .bd-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    grid-template-rows: minmax(110px, 15fr) minmax(145px, 21fr) minmax(
        130px,
        32fr
      ) minmax(130px, 32fr);
    gap: 8px;
  }
  .bd-tile h2 :global(button){background:transparent;color:inherit;font:inherit;text-transform:inherit;letter-spacing:inherit;text-align:left;border:0;padding:0;cursor:zoom-in}
  .bd-tile:global(.enlarged){position:fixed;inset:8%;z-index:20;box-shadow:0 0 0 100vmax #00131bc9}
  .bd-tile:global(.enlarged) h2 :global(button){cursor:zoom-out}
  .bd-bars {position:relative}
  .bd-day output {display:none;position:absolute;inset:0 0 auto;z-index:2;pointer-events:none;padding:6px;font-size:12px;color:white;background:#091720ef}
  .bd-day:hover output,.bd-day:active output {display:block}
  .bd-tile {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 0;
    padding: 8px 12px;
    border: 1px solid var(--bd-rule);
    border-radius: 12px;
    background: var(--bd-panel);
    overflow: hidden;
    grid-column: span 2;
  }
  .bd-tile.wide {
    grid-column: span 3;
  }
  .bd-tile .bd-cap {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .bd-tile h2 {
    margin: 0;
    font: 400 10px/1.1 var(--font-label);
    letter-spacing: 0.8px;
    text-transform: uppercase;
    color: var(--bd-dim);
  }
  .bd-chip {
    margin-left: auto;
    font: 400 10px/1 var(--font-label);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    padding: 3px 6px;
    border-radius: 4px;
    border: 1px solid var(--bd-rule);
    color: var(--bd-dim);
  }
  .bd-chip[data-on='true'] {
    color: #06131a;
    background: var(--bd-accent);
    border-color: transparent;
  }
  .bd-hero {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    line-height: 1.05;
  }
  .bd-hero b {
    font: 600 24px/1.05 var(--font-num);
    padding-bottom: 1px;
  }
  .bd-hero.large b {
    color: var(--bd-accent);
    font-size: clamp(26px, 3.5vw, 54px);
  }

  .bd-hero small {
    font: 400 12px/1 var(--font-mono);
    color: var(--bd-dim);
  }
  .bd-hero em {
    margin-left: auto;
    font: 500 14px/1 var(--font-num);
    font-style: normal;
    color: var(--bd-accent);
  }
  .bd-pair {
    display: flex;
    gap: 18px;
    margin: 0;
  }
  .bd-pair span {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .bd-pair b {
    font: 500 13px/1 var(--font-num);
  }
  .bd-pair small {
    font: 400 10px/1.2 var(--font-mono);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--bd-dim);
  }
  .bd-note {
    margin: auto 0 0;
    font: 400 10px/1.35 var(--font-mono);
    letter-spacing: 0.02em;
    color: var(--bd-dim);
  }
  .bd-note b {
    color: var(--bd-ink);
  }
  .bd-empty {
    margin: auto 0;
    font: 400 11px/1.4 var(--font-mono);
    color: var(--bd-dim);
  }
  .bd-empty.bd-chart-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    border: 1px dashed var(--bd-rule);
    border-radius: 6px;
  }
  .bd-bar {
    height: 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--bd-rule) 70%, transparent);
    overflow: hidden;
  }
  .bd-bar span {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--bd-accent);
  }
  .bd-legend {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 5px;
    font: 400 9px/1 var(--font-mono);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--bd-dim);
  }
  .bd-legend i {
    display: inline-block;
    width: 8px;
    height: 2px;
    border-radius: 1px;
  }
  .bd-legend i:not(:first-child) {
    margin-left: 8px;
  }
  .bd-bars {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    flex: 1;
    min-height: 70px;
    padding-top: 4px;
  }
  .bar-axis {
    font: 9px var(--font-num);
    height: calc(100% - 22px);
    margin-bottom: 22px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    color: var(--bd-dim);
  }
  .bd-day {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    flex: 1;
    height: 100%;
  }
  .bd-day-bars {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 3px;
    width: 100%;
    height: 100%;
  }
  .bd-day-bars span {
    width: 42%;
    max-width: 26px;
    border-radius: 2px 2px 0 0;
    background: var(--bd-solar);
  }
  .bd-day-bars span:last-child {
    background: var(--bd-warn);
  }
  .bd-day small {
    font: 400 9px/1 var(--font-mono);
    color: var(--bd-dim);
  }
  .bd-tile:has([data-on='true']) {
    border-color: var(--bd-accent);
    box-shadow: inset 3px 0 var(--bd-accent);
    background: color-mix(in srgb, var(--bd-accent) 7%, var(--bd-panel));
  }
  .large {
    align-items: center;
    margin: auto 0;
  }
  .bank-values {
    margin-left: auto;
    text-align: right;
    font: 12px/1.6 var(--font-num);
  }
  .battery {
    display: flex;
    align-items: end;
    border: 1px solid var(--bd-dim);
    width: 18px;
    height: 44px;
    border-radius: 3px;
    overflow: hidden;
  }
  .battery i {
    width: 100%;
    background: repeating-linear-gradient(
      to top,
      var(--bd-accent) 0 6px,
      transparent 6px 8px
    );
  }
  .balance {
    margin-left: auto;
    white-space: nowrap;
  }
  .balance-bar {
    height: 10px;
    position: relative;
    background: linear-gradient(
      90deg,
      var(--bd-warn),
      var(--bd-rule) 50%,
      var(--bd-accent)
    );
    border-radius: 8px;
    margin: 6px 0 1px;
  }
  .balance-bar i,
  .balance-bar:before {
    position: absolute;
    content: '';
    left: 50%;
    background: var(--bd-ink);
    width: 1px;
    top: -3px;
    bottom: -3px;
  }
  .balance-bar i {
    width: 5px;
    border-radius: 5px;
  }
  .scale {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--bd-dim);
  }
  .bd-cap {
    flex-wrap: wrap;
  }
  .bd-day {
    min-width: 0;
  }
  .bd-day small {
    text-align: center;
  }
  @media (min-width: 701px) and (max-width: 900px) {
    .bd-grid {
      grid-template-rows: 150px 200px 1fr 1fr;
    }
    .bd-tile h2 :global(button){background:transparent;color:inherit;font:inherit;text-transform:inherit;letter-spacing:inherit;text-align:left;border:0;padding:0;cursor:zoom-in}
  .bd-tile:global(.enlarged){position:fixed;inset:8%;z-index:20;box-shadow:0 0 0 100vmax #00131bc9}
  .bd-tile:global(.enlarged) h2 :global(button){cursor:zoom-out}
  .bd-bars {position:relative}
  .bd-day output {display:none;position:absolute;inset:0 0 auto;z-index:2;pointer-events:none;padding:6px;font-size:12px;color:white;background:#091720ef}
  .bd-day:hover output,.bd-day:active output {display:block}
  .bd-tile {
      padding: 8px;
    }
    .bd-pair {
      gap: 5px;
    }
    .bank-values {
      font-size: 10px;
    }
  }
  @media (max-width: 700px) {
    .bd-head {
      flex-wrap: wrap;
      gap: 4px;
    }
    .bd-updated {
      display: none;
    }
    .bd-grid {
      grid-template-rows: none;
      grid-auto-rows: minmax(128px, auto);
      flex: none;
    }
    .bd-tile:nth-child(n + 7) {
      min-height: 210px;
    }
    .bd-tile h2 :global(button){background:transparent;color:inherit;font:inherit;text-transform:inherit;letter-spacing:inherit;text-align:left;border:0;padding:0;cursor:zoom-in}
  .bd-tile:global(.enlarged){position:fixed;inset:8%;z-index:20;box-shadow:0 0 0 100vmax #00131bc9}
  .bd-tile:global(.enlarged) h2 :global(button){cursor:zoom-out}
  .bd-bars {position:relative}
  .bd-day output {display:none;position:absolute;inset:0 0 auto;z-index:2;pointer-events:none;padding:6px;font-size:12px;color:white;background:#091720ef}
  .bd-day:hover output,.bd-day:active output {display:block}
  .bd-tile {
      overflow: visible;
    }
    .bd-day small {
      font-size: 8px;
    }

    .bd-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      height: auto;
    }
    .bd-tile.wide {
      grid-column: span 2;
    }
    .bd-hero b {
      font-size: 30px;
    }
  }
</style>
