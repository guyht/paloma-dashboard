<script lang="ts">
  import {
    houseReading,
    numericReading,
    prettyValue,
    sensorList,
    equipmentSession,
    type Sensor,
  } from './systems';
  import { sunriseCharge } from './sunrise-charge';
  import { readRecordingWindow, type RecordPoint } from './records';
  import type { Point } from './traffic';

  let {
    now,
    vessel,
    position,
  }: { now: number; vessel: string; position?: Point } = $props();

  let sensors = $state.raw<Sensor[]>([]);
  let received = $state<number | null>(null);
  let error = $state('');
  let rows = $state.raw<RecordPoint[]>([]);
  let range = $state<24 | 72 | 168>(24);

  $effect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const res = await fetch('/signalk/v1/api/vessels/self', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
          cache: 'no-store',
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (controller.signal.aborted) return;
        sensors = sensorList(data);
        received = Date.now();
        error = '';
        if (vessel) {
          try {
            const end = Date.now();
            rows = await readRecordingWindow(vessel, end - range * 3600000, end);
          } catch {
            rows = [];
          }
        }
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
  const soc = $derived(houseReading(sensors, now, 'capacity.stateOfCharge', 'ratio'));
  const volts = $derived(houseReading(sensors, now, 'voltage', 'V'));
  const amps = $derived(houseReading(sensors, now, 'current', 'A'));
  const watts = $derived(houseReading(sensors, now, 'power', 'W'));

  const controllerWatts = $derived(
    sensors
      .filter(s => /^electrical\.solar\.[^.]+\.(panelPower|power)$/.test(s.path))
      .filter(s => s.unit === 'W' && now - s.time < 10000 && typeof s.value === 'number')
      .map(s => ({ id: s.path.split('.')[2], watts: s.value as number })),
  );
  const solarPath = $derived(
    sensors.some(s => s.path === 'electrical.venus.totalPanelPower')
      ? 'electrical.venus.totalPanelPower'
      : (sensors.find(s => /^electrical\.solar\.[^.]+\.(panelPower|power)$/.test(s.path))?.path ??
        'electrical.venus.totalPanelPower'),
  );
  const solarWatts = $derived(
    numericReading(sensors, now, 'electrical.venus.totalPanelPower', 'W') ??
      (controllerWatts.length ? controllerWatts.reduce((sum, c) => sum + c.watts, 0) : undefined),
  );

  const reading = (path: string, unit: string) => numericReading(sensors, now, path, unit);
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
    const sensor = sensors.find(s => s.path === `${prefix}.${field}`);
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
  const fuel = $derived.by(() => {
    const level = sensors.find(s => /^tanks\.fuel\.\d+\.currentLevel$/.test(s.path));
    if (!level) return undefined;
    const tank = level.path.split('.').slice(0, 3).join('.');
    const capacity = sensors.find(s => s.path === `${tank}.capacity`);
    const ratio = typeof level.value === 'number' ? level.value : undefined;
    const litres =
      typeof capacity?.value === 'number' && ratio !== undefined
        ? capacity.value * ratio
        : undefined;
    return { ratio, litres, age: now - level.time, path: level.path };
  });

  const overnight = $derived(sunriseCharge(sensors, position, now));
  const sunrise = $derived.by(() => {
    const value = overnight;
    if (!value || !('percent' in value) || typeof value.percent !== 'number')
      return { message: value?.message ?? 'Needs charge, current and capacity' };
    return {
      percent: value.percent,
      delta: soc !== undefined ? value.percent - soc * 100 : undefined,
    };
  });
  const sessionText = (entry?: { sensor: Sensor }) =>
    entry ? equipmentSession(entry.sensor) : undefined;

  const age = (ms: number | undefined) =>
    ms === undefined ? '' : ms < 90000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`;

  /* ---------- recorded series ---------------------------------------------- */
  const window = $derived({
    start: now - range * 3600000,
    end: now,
  });
  const recorded = $derived.by(() => {
    if (rows.length < 2) return null;
    return { first: rows[0].time, last: rows[rows.length - 1].time };
  });

  type Line = { points: string; colour: string; label: string; unit: string; min: number; max: number; last?: string };
  function scale(value: number, min: number, max: number) {
    if (!Number.isFinite(value)) return null;
    const span = max - min || 1;
    return 100 - ((value - min) / span) * 100;
  }
  function lines(
    spec: { path: string; colour: string; label: string; convert?: (v: number) => number }[],
    unit: string,
  ): { lines: Line[]; empty: boolean } {
    /* Anchor the axis to what has actually been recorded, up to the selected
       window: a fresh helm has minutes of samples, and drawing them against a
       full day would put the whole line on the right edge. */
    const start = Math.max(window.start, recorded?.first ?? window.start);
    const end = Math.max(start + 60000, Math.min(window.end, recorded?.last ?? window.end));
    const span = end - start || 1;
    const built: { label: string; colour: string; unit: string; values: [number, number][] }[] = [];
    for (const item of spec) {
      const values: [number, number][] = [];
      for (const row of rows) {
        const raw = row.readings?.[item.path];
        if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
        const value = item.convert ? item.convert(raw) : raw;
        const x = Math.min(100, Math.max(0, ((row.time - start) / span) * 100));
        values.push([x, value]);
      }
      if (values.length >= 2) built.push({ label: item.label, colour: item.colour, unit, values });
    }
    if (!built.length) return { lines: [], empty: true };
    const all = built.flatMap(b => b.values.map(v => v[1]));
    const min = Math.min(...all);
    const max = Math.max(...all);
    const flat = min === max;
    const padded = { min: min === max ? min - 1 : min, max: min === max ? max + 1 : max };
    const at = (v: number) => (flat ? 50 : (scale(v, padded.min, padded.max) ?? 50));
    return {
      empty: false,
      lines: built.map(b => ({
        label: b.label,
        colour: b.colour,
        unit: b.unit,
        min,
        max,
        points: b.values
          .map(([x, y]) => `${x.toFixed(2)},${at(y).toFixed(2)}`)
          .join(' '),
      })),
    };
  }

  const socSeries = $derived(
    lines(
      [
        { path: 'electrical.batteries.house.capacity.stateOfCharge', colour: 'var(--bd-accent)', label: 'SOC', convert: v => v * 100 },
        { path: 'electrical.batteries.house.voltage', colour: 'var(--bd-warn)', label: 'Voltage' },
      ],
      '',
    ),
  );
  const powerSeries = $derived(
    lines(
      [
        { path: solarPath, colour: 'var(--bd-solar)', label: 'Solar' },
        { path: 'electrical.batteries.house.power', colour: 'var(--bd-warn)', label: 'House' },
      ],
      'W',
    ),
  );
  const temperatureSeries = $derived(
    lines(
      [
        { path: 'environment.inside.temperature', colour: 'var(--bd-accent)', label: 'Inside', convert: v => v - 273.15 },
        { path: 'environment.outside.temperature', colour: 'var(--bd-warn)', label: 'Outside', convert: v => v - 273.15 },
        { path: 'environment.water.temperature', colour: 'var(--bd-solar)', label: 'Water', convert: v => v - 273.15 },
      ],
      '°C',
    ),
  );
  const humiditySeries = $derived(
    lines(
      [
        { path: 'environment.inside.relativeHumidity', colour: 'var(--bd-accent)', label: 'Inside', convert: v => v * 100 },
        { path: 'environment.outside.relativeHumidity', colour: 'var(--bd-warn)', label: 'Outside', convert: v => v * 100 },
      ],
      '%',
    ),
  );

  /* Daily production vs consumption, from the local recording. A day only
     counts once it carries a power reading: an empty evening must not read as
     zero kilowatt-hours. */
  const daily = $derived.by(() => {
    const byDay = new Map<
      string,
      { solar: number; produced: number; bank: number; consumed: number; n: number }
    >();
    for (const row of rows) {
      const key = new Date(row.time).toISOString().slice(0, 10);
      const entry = byDay.get(key) ?? { solar: 0, produced: 0, bank: 0, consumed: 0, n: 0 };
      const solar = row.readings?.['electrical.venus.totalPanelPower'];
      const bank = row.readings?.['electrical.batteries.house.power'];
      if (typeof solar === 'number' && Number.isFinite(solar)) {
        entry.solar += solar;
        entry.produced += 1;
      }
      if (typeof bank === 'number' && Number.isFinite(bank)) {
        entry.bank += bank;
        entry.consumed += 1;
      }
      entry.n += 1;
      byDay.set(key, entry);
    }
    const days = [...byDay.entries()]
      .filter(([, e]) => e.produced > 0 || e.consumed > 0)
      .map(([day, e]) => ({
        day,
        label: day.slice(8),
        production: (e.solar * 10) / 3600000,
        consumption: (Math.max(0, -e.bank) * 10) / 3600000,
        partial: e.n * 10 < 43200,
      }));
    const peak = Math.max(1, ...days.map(d => Math.max(d.production, d.consumption)));
    return { days, peak, empty: days.length === 0 };
  });

  const average = $derived.by(() => {
    const complete = daily.days.filter(d => !d.partial);
    if (!complete.length) return undefined;
    return complete.reduce((sum, d) => sum + d.consumption, 0) / complete.length;
  });
</script>

<section class="boat-screen" aria-label="Boat information">
  <div class="bd-head">
    <h1>Boat <span>· energy &amp; systems</span></h1>
    <div class="bd-range" role="group" aria-label="History window">
      {#each ranges as [hours, label]}
        <button aria-pressed={range === hours} onclick={() => (range = hours)}>{label}</button>
      {/each}
    </div>
    <p class="bd-updated">
      {#if error}{error}{:else if received}updated {age(now - received)} ago{:else}reading…{/if}
    </p>
  </div>

  <div class="bd-grid">
    <!-- Row 1 · equipment -->
    <article class="bd-tile">
      <div class="bd-cap"><h2>Watermaker tracking</h2></div>
      {#if watermaker.hours}
        <p class="bd-pair">
          <span><b>{prettyValue(watermaker.hours.value, 'h')}</b><small>hours</small></span>
          <span><b>{watermaker.litres ? prettyValue(watermaker.litres.value, 'L') : '—'}</b><small>total water</small></span>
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
        {#if generator.state}<span class="bd-chip" data-on={prettyValue(generator.state.value, '') === 'On'}>{generator.state.value}</span>{/if}
      </div>
      {#if generator.hours}
        <p class="bd-pair">
          <span><b>{prettyValue(generator.hours.value, 'h')}</b><small>hours</small></span>
          <span><b>{generator.fuel ? prettyValue(generator.fuel.value, 'L') : '—'}</b><small>fuel used</small></span>
        </p>
        <p class="bd-note">{sessionText(generator.session) ?? 'This session —'}</p>
      {:else}
        <p class="bd-empty">No generator on this server</p>
      {/if}
    </article>

    <article class="bd-tile">
      <div class="bd-cap"><h2>Fuel</h2></div>
      {#if fuel}
        <p class="bd-hero">
          <b>{fuel.litres !== undefined ? fuel.litres.toFixed(1) : '—'}</b><small>L</small>
          <em>{fuel.ratio !== undefined ? Math.round(fuel.ratio * 100) + '%' : ''}</em>
        </p>
        <div class="bd-bar"><span style="width:{Math.round((fuel.ratio ?? 0) * 100)}%"></span></div>
        <p class="bd-note neutral">Tank level · Signal K</p>
      {:else}
        <p class="bd-empty">No tank level on this server</p>
      {/if}
    </article>

    <!-- Row 2 · the bank -->
    <article class="bd-tile">
      <div class="bd-cap"><h2>House · bank</h2>{#if volts}<span class="bd-chip">{Math.round(volts)} V</span>{/if}</div>
      <p class="bd-hero large">
        {#if soc !== undefined}<b>{(soc * 100).toFixed(1)}</b><small>%</small>{:else}<b class="dash">—</b><small>no charge reading</small>{/if}
      </p>
      <p class="bd-note">
        {#if amps !== undefined}
          {Math.abs(amps).toFixed(1)} A {amps > 0 ? 'charging' : amps < 0 ? 'discharging' : 'idle'}
          {#if watts !== undefined}· {Math.round(watts)} W{/if}
        {:else}
          Signed power · awaiting shunt
        {/if}
      </p>
    </article>

    <article class="bd-tile">
      <div class="bd-cap"><h2>Estimated at sunrise</h2></div>
      {#if 'percent' in sunrise}
        <p class="bd-hero">
          <b>{Math.round(sunrise.percent ?? 0)}</b><small>%</small>
          {#if sunrise.delta !== undefined}<em data-down={sunrise.delta < 0}>
            {sunrise.delta > 0 ? '+' : ''}{Math.round(sunrise.delta)} pt
          </em>{/if}
        </p>
        <div class="bd-bar"><span style="width:{Math.max(0, Math.min(100, sunrise.percent ?? 0))}%"></span></div>
        <p class="bd-note neutral">Measured charge, net current and bank capacity</p>
      {:else}
        <p class="bd-empty">{sunrise.message}</p>
      {/if}
    </article>

    <article class="bd-tile">
      <div class="bd-cap"><h2>Average consumption · kWh / day</h2></div>
      {#if average !== undefined}
        <p class="bd-hero"><b>{average.toFixed(1)}</b><small>kWh/day</small></p>
        <dl class="bd-table">
          <dt>Days recorded</dt><dd>{daily.days.length}</dd>
          <dt>Window</dt><dd>{range === 24 ? '24 h' : range === 72 ? '3 days' : '7 days'}</dd>
        </dl>
      {:else}
        <p class="bd-empty">Collecting — no complete day recorded yet</p>
      {/if}
    </article>

    <!-- Row 3 · charts -->
    <article class="bd-tile wide">
      <div class="bd-cap">
        <h2>Production vs consumption · kWh / day</h2>
        <span class="bd-legend"><i style="background:var(--bd-solar)"></i>Production <i style="background:var(--bd-warn)"></i>Consumption</span>
      </div>
      {#if !daily.empty}
        <div class="bd-bars">
          {#each daily.days as day}
            <div class="bd-day">
              <div class="bd-day-bars">
                <span style="height:{(day.production / daily.peak) * 100}%" title="production"></span>
                <span style="height:{(day.consumption / daily.peak) * 100}%" title="consumption"></span>
              </div>
              <small>{day.label}</small>
            </div>
          {/each}
        </div>
      {:else}
        <p class="bd-empty bd-chart-empty">Collecting the first day of samples</p>
      {/if}
    </article>

    <article class="bd-tile wide">
      <div class="bd-cap">
        <h2>House bank · SOC / voltage</h2>
        <span class="bd-legend"><i style="background:var(--bd-accent)"></i>SOC <i style="background:var(--bd-warn)"></i>Voltage</span>
      </div>
      {#if socSeries.lines.length}
        <div class="bd-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {#each socSeries.lines as line}<polyline points={line.points} fill="none" stroke={line.colour} stroke-width="1.4" vector-effect="non-scaling-stroke" />{/each}
          </svg>
          <span class="bd-scale top">{socSeries.lines[0].max.toFixed(0)}</span>
          <span class="bd-scale bottom">{socSeries.lines[0].min.toFixed(0)}</span>
        </div>
      {:else}
        <p class="bd-empty bd-chart-empty">Collecting — the line needs recorded fixes</p>
      {/if}
    </article>

    <article class="bd-tile">
      <div class="bd-cap">
        <h2>Solar / house · W</h2>
        <span class="bd-legend"><i style="background:var(--bd-solar)"></i>Solar <i style="background:var(--bd-warn)"></i>House</span>
      </div>
      {#if powerSeries.lines.length}
        <div class="bd-plot short">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {#each powerSeries.lines as line}<polyline points={line.points} fill="none" stroke={line.colour} stroke-width="1.4" vector-effect="non-scaling-stroke" />{/each}
          </svg>
        </div>
      {:else}
        <p class="bd-empty">Collecting recorded samples</p>
      {/if}
      <p class="bd-note">
        {#if solarWatts !== undefined}solar now <b>{Math.round(solarWatts)} W</b>{:else}solar —{/if}
        {#if watts !== undefined}· house <b>{Math.round(watts)} W</b>{/if}
      </p>
    </article>

    <article class="bd-tile">
      <div class="bd-cap">
        <h2>Inside / outside / water · °C</h2>
        <span class="bd-legend"><i style="background:var(--bd-accent)"></i>In <i style="background:var(--bd-warn)"></i>Out <i style="background:var(--bd-solar)"></i>Sea</span>
      </div>
      {#if temperatureSeries.lines.length}
        <div class="bd-plot short">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {#each temperatureSeries.lines as line}<polyline points={line.points} fill="none" stroke={line.colour} stroke-width="1.4" vector-effect="non-scaling-stroke" />{/each}
          </svg>
        </div>
      {:else}
        <p class="bd-empty">Collecting recorded samples</p>
      {/if}
      <p class="bd-note">
        {inside !== undefined ? (inside - 273.15).toFixed(1) : '—'} /
        {outside !== undefined ? (outside - 273.15).toFixed(1) : '—'} /
        {water !== undefined ? (water - 273.15).toFixed(1) : '—'} °C
      </p>
    </article>

    <article class="bd-tile">
      <div class="bd-cap">
        <h2>Inside / outside humidity · %</h2>
        <span class="bd-legend"><i style="background:var(--bd-accent)"></i>In <i style="background:var(--bd-warn)"></i>Out</span>
      </div>
      {#if humiditySeries.lines.length}
        <div class="bd-plot short">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {#each humiditySeries.lines as line}<polyline points={line.points} fill="none" stroke={line.colour} stroke-width="1.4" vector-effect="non-scaling-stroke" />{/each}
          </svg>
        </div>
      {:else}
        <p class="bd-empty">Collecting recorded samples</p>
      {/if}
      <p class="bd-note">
        {insideHumidity !== undefined ? Math.round(insideHumidity * 100) : '—'}% /
        {outsideHumidity !== undefined ? Math.round(outsideHumidity * 100) : '—'}%
      </p>
    </article>
  </div>
</section>

<style>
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
    --bd-dim: #76829a;
    --bd-rule: #1a2334;
    --bd-accent: #38e2d4;
    --bd-warn: #ffb02e;
    --bd-solar: #59c98a;
  }
  .bd-head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 2px 2px 10px;
  }
  .bd-head h1 {
    margin: 0;
    font: 600 10px/1.2 var(--font-label);
    letter-spacing: 0.16em;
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
    font: 600 10px/1 var(--font-label);
    letter-spacing: 0.1em;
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
    grid-template-rows: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .bd-tile {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 0;
    padding: 7px 9px;
    border: 1px solid var(--bd-rule);
    border-radius: 10px;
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
    font: 600 10px/1.2 var(--font-label);
    letter-spacing: 0.13em;
    text-transform: uppercase;
    color: var(--bd-dim);
  }
  .bd-chip {
    margin-left: auto;
    font: 600 9px/1 var(--font-mono);
    letter-spacing: 0.08em;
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
    line-height: 1;
  }
  .bd-hero b {
    font: 400 40px/0.9 var(--font-ui);
    letter-spacing: -0.02em;
  }
  .bd-hero.large b {
    font-size: 54px;
  }
  .bd-hero b.dash {
    font-size: 26px;
    color: var(--bd-dim);
  }
  .bd-hero small {
    font: 400 12px/1 var(--font-mono);
    color: var(--bd-dim);
  }
  .bd-hero em {
    margin-left: auto;
    font: 400 14px/1 var(--font-mono);
    font-style: normal;
    color: var(--bd-accent);
  }
  .bd-hero em[data-down='true'] {
    color: var(--bd-warn);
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
    font: 400 26px/1 var(--font-ui);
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
  .bd-table {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 3px 10px;
    margin: 0;
    font: 400 11px/1.4 var(--font-mono);
    color: var(--bd-dim);
  }
  .bd-table dt,
  .bd-table dd {
    margin: 0;
  }
  .bd-table dd {
    text-align: right;
    color: var(--bd-ink);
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
  .bd-plot {
    position: relative;
    flex: 1;
    min-height: 60px;
    border-bottom: 1px solid var(--bd-rule);
    border-left: 1px solid var(--bd-rule);
  }
  .bd-plot.short {
    min-height: 34px;
  }
  .bd-plot svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .bd-scale {
    position: absolute;
    right: 2px;
    font: 400 9px/1 var(--font-mono);
    color: var(--bd-dim);
  }
  .bd-scale.top {
    top: 2px;
  }
  .bd-scale.bottom {
    bottom: 2px;
  }
  .bd-bars {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    flex: 1;
    min-height: 70px;
    padding-top: 4px;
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
  @media (max-width: 700px) {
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
