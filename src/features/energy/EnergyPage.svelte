<script lang="ts">
  /**
   * Energy: the bank, the sun, and how long either lasts.
   *
   * Every number is a real Signal K path on this vessel - a Victron shunt, the
   * house BMS and three MPPT controllers. Anything the boat does not publish
   * renders a dash rather than a zero, because a zero reads as a healthy
   * reading while a missing value should look missing.
   */
  import HistoryPanel from '../history/HistoryPanel.svelte';
  import { signalk } from '../../lib/signalk/client';
  import { fmt } from '../../lib/units/format';
  import { ampHoursUntilSunrise, hoursUntilSunrise } from '../../lib/solar/sun';
  import {
    HOUSE,
    SHUNT,
    VENUS,
    SOLAR,
    asPercent,
    formatDuration,
    secondsRemaining,
    shuntRemaining,
    solarTodayKwh,
    toCelsius,
    joulesToWh,
    coulombsToAh,
    joulesToKwh,
    sum
  } from './model';

  let rev = $state(0);
  signalk.subscribe(() => { rev = signalk.revision; });

  const n = (path: string) => { rev; return signalk.num(path); };
  const txt = (path: string) => { rev; return signalk.text(path); };
  /** Enumerated objects - a fuel estimate or a watermaker session - unwrapped. */
  const data = <T,>(path: string): T | null => {
    rev;
    const raw = signalk.get(path) as unknown;
    if (raw && typeof raw === 'object' && 'value' in (raw as Record<string, unknown>)) {
      return ((raw as { value: unknown }).value ?? null) as T | null;
    }
    return (raw ?? null) as T | null;
  };

  const soc = $derived(asPercent(n(`${HOUSE}.capacity.stateOfCharge`) ?? n(`${SHUNT}.capacity.stateOfCharge`)));
  const voltage = $derived(n(`${HOUSE}.voltage`) ?? n(`${SHUNT}.voltage`));
  const current = $derived(n(`${HOUSE}.current`) ?? n(`${SHUNT}.current`));
  const power = $derived(n(`${HOUSE}.power`) ?? n(`${SHUNT}.power`));
  const temperature = $derived(toCelsius(n(`${HOUSE}.temperature`)));

  /* The bank is 600 Ah; Signal K exposes capacity here only as state of charge,
     so the nominal figure is a constant until the BMS publishes it. */
  const CAPACITY_AH = 600;

  const solarNow = $derived(sum(SOLAR.map((c) => n(c.power))));
  const solarToday = $derived(solarTodayKwh(SOLAR.map((c) => n(c.today))));
  const solarYesterday = $derived(solarTodayKwh(SOLAR.map((c) => n(c.yesterday))));

  /** Positive means filling; this boat signs discharge negative. */
  const charging = $derived(current !== null && current > 0);

  const remaining = $derived(
    formatDuration(secondsRemaining(current, CAPACITY_AH, soc)) ??
      shuntRemaining(n(`${SHUNT}.capacity.timeRemaining`))
  );

  const overnight = $derived.by(() => {
    rev;
    const lat = signalk.num('navigation.position.latitude');
    const lon = signalk.num('navigation.position.longitude');
    if (lat === null || lon === null || current === null) return null;
    return ampHoursUntilSunrise(-current, hoursUntilSunrise(lat, lon, new Date()));
  });

  const venusSource = $derived.by(() => {
    rev;
    return signalk.text(`${VENUS}.acSource`);
  });

  const fuel = $derived(data<{ capacity?: number; remaining?: number }>('tanks.fuel.main.estimate'));
  const fuelRemaining = $derived(fuel?.remaining ?? null);
  const fuelCapacity = $derived(fuel?.capacity ?? 650);

  const watermakerState = $derived(txt('tanks.freshWater.watermaker.state'));
  const watermakerHours = $derived(n('tanks.freshWater.watermaker.runTimeHours'));
  const watermakerTotal = $derived(n('tanks.freshWater.watermaker.totalProduced'));
  const watermakerSession = $derived(
    data<{ amountLitres?: number | null }>('tanks.freshWater.watermaker.session')?.amountLitres ?? null
  );

  const generatorState = $derived(txt('propulsion.generator.state'));
  const generatorHours = $derived(n('propulsion.generator.runTimeHours') ?? n('propulsion.generator.runTime') as number | null);
  const generatorFuel = $derived(n('propulsion.generator.fuelUsed'));

  const consumed = $derived(n(`${SHUNT}.capacity.consumedCharge`));
  const discharged = $derived(n(`${SHUNT}.capacity.dischargedEnergy`));
  const sinceFull = $derived(n(`${SHUNT}.capacity.dischargeSinceFull`));
  const lifetime = $derived(n(`${SHUNT}.lifetimeDischarge`));

  const bar = (value: number | null, of: number | null) => {
    if (value === null || of === null || of <= 0) return 0;
    return Math.max(0, Math.min(100, (value / of) * 100));
  };
</script>

<section class="flex h-full flex-col gap-2 overflow-y-auto" aria-label="Energy">
  <div class="grid grid-cols-[1.6fr_1fr] gap-2">
    <article class="rounded-xl border border-rule bg-panel p-3">
      <header class="flex items-baseline justify-between">
        <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">House bank</span>
        <span class="font-mono text-[10px] text-ink-dim">
          {#if charging}<span class="text-accent">charging</span>{:else if current !== null}discharging{:else}—{/if}
        </span>
      </header>

      <div class="mt-1 flex items-end gap-2">
        <span class={soc === null ? 'font-mono text-[30px] text-ink-dim/70' : 'font-mono text-[52px] leading-none font-medium'}>
          {soc === null ? '—' : fmt(soc, 0)}
        </span>
        <span class="mb-1 font-mono text-[15px] text-ink-dim">%</span>
        {#if remaining}
          <span class="mb-1 ml-auto font-mono text-[13px] text-ink-dim">{remaining} left</span>
        {/if}
      </div>

      <div class="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-rule">
        <div class="h-full rounded-full bg-accent transition-[width]" style="width:{soc ?? 0}%"></div>
      </div>

      <dl class="mt-3 grid grid-cols-4 gap-2 font-mono text-[12px] tabular-nums">
        <div><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Volts</dt><dd class="text-right">{voltage === null ? '—' : fmt(voltage, 2)}</dd></div>
        <div><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Amps</dt><dd class="text-right">{current === null ? '—' : fmt(current, 1)}</dd></div>
        <div><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Watts</dt><dd class="text-right">{power === null ? '—' : fmt(power, 0)}</dd></div>
        <div><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Temp</dt><dd class="text-right">{temperature === null ? '—' : `${fmt(temperature, 0)}°`}</dd></div>
      </dl>
    </article>

    <article class="flex flex-col rounded-xl border border-rule bg-panel p-3">
      <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Solar now</span>
      <div class="mt-1 flex items-baseline gap-1">
        <span class={solarNow === null ? 'font-mono text-[30px] text-ink-dim/70' : 'font-mono text-[38px] leading-none font-medium'}>
          {solarNow === null ? '—' : fmt(solarNow, 0)}
        </span>
        <span class="font-mono text-[13px] text-ink-dim">W</span>
      </div>
      <div class="mt-auto space-y-1 font-mono text-[11px] tabular-nums text-ink-dim">
        <div class="flex justify-between"><span>today</span><span>{solarToday === null ? '—' : `${fmt(solarToday, 1)} kWh`}</span></div>
        <div class="flex justify-between"><span>yesterday</span><span>{solarYesterday === null ? '—' : `${fmt(solarYesterday, 1)} kWh`}</span></div>
        <div class="flex justify-between"><span>overnight</span><span>{overnight === null ? '—' : `${fmt(Math.abs(overnight), 0)} Ah`}</span></div>
        <div class="flex justify-between"><span>shore</span><span>{venusSource ?? '—'}</span></div>
      </div>
    </article>
  </div>

  <div class="grid grid-cols-3 gap-2">
    {#each SOLAR as charger (charger.id)}
      {@const now = n(charger.power)}
      {@const today = n(charger.today)}
      {@const yesterday = n(charger.yesterday)}
      {@const mode = txt(charger.mode)}
      <article class="rounded-xl border border-rule bg-panel p-3">
        <header class="flex items-baseline justify-between">
          <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">{charger.label}</span>
          <span class="font-mono text-[10px] text-ink-dim">{typeof mode === 'string' ? mode.toLowerCase() : '—'}</span>
        </header>
        <div class="mt-1 flex items-baseline gap-1">
          <span class={now === null ? 'font-mono text-[20px] text-ink-dim/70' : 'font-mono text-[26px] font-medium'}>
            {now === null ? '—' : fmt(now, 0)}
          </span>
          <span class="font-mono text-[11px] text-ink-dim">W</span>
        </div>
        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-rule" title="today against yesterday">
          <div class="h-full rounded-full bg-ink-dim/60" style="width:{bar(today, yesterday)}%"></div>
        </div>
        <div class="mt-1.5 flex justify-between font-mono text-[10px] tabular-nums text-ink-dim">
          <span>{joulesToWh(today) === null ? '—' : `${fmt(joulesToWh(today), 0)} Wh`}</span>
          <span>{n(charger.current) === null ? '—' : `${fmt(n(charger.current), 1)} A`}</span>
        </div>
      </article>
    {/each}
  </div>

  <article class="rounded-xl border border-rule bg-panel p-3">
    <header class="flex items-baseline justify-between">
      <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Shunt</span>
      <span class="font-mono text-[10px] text-ink-dim">{txt(`${SHUNT}.name`) ?? 'victron'}</span>
    </header>
    <dl class="mt-2 grid grid-cols-4 gap-2 font-mono text-[12px] tabular-nums">
      <div>
        <dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Consumed</dt>
        <dd>{coulombsToAh(consumed) === null ? '—' : `${fmt(coulombsToAh(consumed), 0)} Ah`}</dd>
      </div>
      <div>
        <dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Discharged</dt>
        <dd>{joulesToKwh(discharged) === null ? '—' : `${fmt(joulesToKwh(discharged), 2)} kWh`}</dd>
      </div>
      <div>
        <dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Since full</dt>
        <dd>{coulombsToAh(sinceFull) === null ? '—' : `${fmt(coulombsToAh(sinceFull), 0)} Ah`}</dd>
      </div>
      <div>
        <dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Lifetime</dt>
        <dd>{joulesToKwh(lifetime) === null ? '—' : `${fmt(Math.abs(joulesToKwh(lifetime) ?? 0), 0)} kWh`}</dd>
      </div>
    </dl>
  </article>
  <div class="grid grid-cols-3 gap-2">
    <article class="rounded-xl border border-rule bg-panel p-3">
      <header class="flex items-baseline justify-between">
        <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Watermaker</span>
        <span class="font-mono text-[10px] uppercase {watermakerState === 'running' ? 'text-accent' : 'text-ink-dim'}">
          {watermakerState ?? '—'}
        </span>
      </header>
      <dl class="mt-2.5 space-y-1.5 font-mono text-[12px] tabular-nums">
        <div class="flex items-baseline justify-between gap-3"><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Hours</dt><dd class="text-right">{watermakerHours === null ? '—' : `${fmt(watermakerHours, 1)} h`}</dd></div>
        <div class="flex items-baseline justify-between gap-3"><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Total made</dt><dd class="text-right">{watermakerTotal === null ? '—' : `${fmt(watermakerTotal, 0)} L`}</dd></div>
        <div class="flex items-baseline justify-between gap-3"><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">This session</dt><dd class="text-right">{watermakerSession === null ? '—' : `${fmt(watermakerSession, 1)} L`}</dd></div>
      </dl>
    </article>

    <article class="rounded-xl border border-rule bg-panel p-3">
      <header class="flex items-baseline justify-between">
        <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Generator</span>
        <span class="font-mono text-[10px] uppercase {generatorState === 'running' ? 'text-accent' : 'text-ink-dim'}">
          {generatorState ?? '—'}
        </span>
      </header>
      <dl class="mt-2.5 space-y-1.5 font-mono text-[12px] tabular-nums">
        <div class="flex items-baseline justify-between gap-3"><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Hours</dt><dd class="text-right">{generatorHours === null ? '—' : `${fmt(generatorHours, 1)} h`}</dd></div>
        <div class="flex items-baseline justify-between gap-3"><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Fuel used</dt><dd class="text-right">{generatorFuel === null ? '—' : `${fmt(generatorFuel, 1)} L`}</dd></div>
        <div class="flex items-baseline justify-between gap-3"><dt class="text-[9px] uppercase tracking-[.12em] text-ink-dim">Logged</dt><dd class="text-right">{generatorFuel === null ? '—' : `${fmt(generatorFuel / Math.max(1, generatorHours ?? 1), 2)} L/h`}</dd></div>
      </dl>
    </article>

    <article class="rounded-xl border border-rule bg-panel p-3">
      <header class="flex items-baseline justify-between">
        <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Fuel</span>
        <span class="font-mono text-[10px] text-ink-dim">
          {fuelRemaining === null ? '—' : `${fmt((fuelRemaining / fuelCapacity) * 100, 1)} %`}
        </span>
      </header>
      <div class="mt-1 flex items-baseline gap-1">
        <span class={fuelRemaining === null ? 'font-mono text-[26px] text-ink-dim/70' : 'font-mono text-[32px] leading-none font-medium'}>
          {fuelRemaining === null ? '—' : fmt(fuelRemaining, 1)}
        </span>
        <span class="font-mono text-[12px] text-ink-dim">L of {fmt(fuelCapacity, 0)}</span>
      </div>
      <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-rule">
        <div class="h-full rounded-full bg-accent" style="width:{fuelRemaining === null ? 0 : Math.max(0, Math.min(100, (fuelRemaining / fuelCapacity) * 100))}%"></div>
      </div>
    </article>
  </div>

  <div class="grid grid-cols-2 items-start gap-2">
    <HistoryPanel
      paths={['environment.inside.temperature', 'environment.outside.temperature']}
      labels={['Inside', 'Outside']}
      title="Temperatures °C"
      transform={(v) => (v > 200 ? v - 273.15 : v)}
      hours={24}
    />
    <HistoryPanel
      paths={['environment.inside.humidity', 'environment.outside.humidity']}
      labels={['Inside', 'Outside']}
      title="Humidity %"
      transform={(v) => (v <= 1 ? v * 100 : v)}
      hours={24}
    />
  </div>

  <!-- Two watt curves: what the bank is taking, and what the panels are giving.
       Both are watts, so they share an axis honestly. State of charge lives on
       the gauge above rather than fighting them for scale. The panel brings its
       own card chrome, so it is not wrapped in a second one. -->
  <HistoryPanel
    paths={['electrical.batteries.house.power', 'electrical.venus.totalPanelPower']}
    labels={['Bank', 'Solar']}
    title="Bank and solar power W"
    hours={24}
  />
</section>
