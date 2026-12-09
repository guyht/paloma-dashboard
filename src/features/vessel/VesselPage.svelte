<script lang="ts">
  /**
   * Vessel: what this boat is, as the server publishes it.
   *
   * Identity comes from the vessel document (design, registrations, voyage);
   * anything the boat does not publish reads as a dash rather than a guess.
   */
  import { signalk } from '../../lib/signalk/client';
  import { fmt, fmtCelsius as fmtC } from '../../lib/units/format';

  let rev = $state(0);
  signalk.subscribe(() => { rev = signalk.revision; });

  const text = (path: string) => {
    rev;
    const v = signalk.get<string | number>(path);
    return typeof v === 'string' || typeof v === 'number' ? String(v) : null;
  };
  const num = (path: string) => { rev; return signalk.num(path); };

  const identity = $derived([
    { label: 'Name', value: text('name') },
    { label: 'MMSI', value: text('registrations.mmsi') },
    { label: 'Call sign', value: text('registrations.callsign') },
    { label: 'Registration', value: text('registrations.nationalRegistration') },
    { label: 'Sail number', value: text('registrations.sailNumber') }
  ]);

  const design = $derived([
    { label: 'Length', value: num('design.length.value') === null ? null : `${fmt(num('design.length.value'), 1)} m` },
    { label: 'Beam', value: num('design.beam.value') === null ? null : `${fmt(num('design.beam.value'), 1)} m` },
    { label: 'Draft', value: num('design.draft.value.maximum') === null ? null : `${fmt(num('design.draft.value.maximum'), 1)} m` },
    { label: 'Airdraft', value: num('design.airHeight.value') === null ? null : `${fmt(num('design.airHeight.value'), 1)} m` },
    { label: 'Displacement', value: num('design.displacement.value') === null ? null : `${fmt(num('design.displacement.value'), 0)} kg` }
  ]);

  const tanks = $derived([
    { label: 'Fuel', level: 'tanks.fuel.0.currentLevel', capacity: 'tanks.fuel.0.capacityVolume' },
    { label: 'Water', level: 'tanks.freshWater.0.currentLevel', capacity: 'tanks.freshWater.0.capacityVolume' },
    { label: 'Waste', level: 'tanks.blackWater.0.currentLevel', capacity: 'tanks.blackWater.0.capacityVolume' }
  ].map((t) => {
    const level = num(t.level);
    const capacity = num(t.capacity);
    return {
      label: t.label,
      percent: level === null || capacity === null || capacity <= 0 ? null : (level / capacity) * 100,
      volume: level === null ? null : `${fmt(level, 0)} L`
    };
  }));

  const engine = $derived([
    { label: 'State', value: text('propulsion.0.state') },
    { label: 'RPM', value: num('propulsion.0.revolutions') === null ? null : fmt((num('propulsion.0.revolutions') ?? 0) * 60, 0) },
    { label: 'Temperature', value: num('propulsion.0.temperature') === null ? null : `${fmtC(num('propulsion.0.temperature'))} °c` },
    { label: 'Hours', value: num('propulsion.0.runTime') === null ? null : `${fmt((num('propulsion.0.runTime') ?? 0) / 3600, 1)} h` },
    { label: 'Oil pressure', value: num('propulsion.0.oilPressure') === null ? null : `${fmt(num('propulsion.0.oilPressure'), 0)} Pa` }
  ]);

  const voyage = $derived([
    { label: 'Destination', value: text('navigation.destination.commonName') },
    { label: 'State', value: text('navigation.state') },
    { label: 'Crew', value: text('crew.count') },
    { label: 'Home port', value: text('registrations.homePort') }
  ]);
</script>

<section class="grid h-full grid-cols-2 gap-2 overflow-y-auto" aria-label="Vessel">
  <article class="rounded-xl border border-rule bg-panel p-3">
    <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Identity</h3>
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
      {#each identity as row (row.label)}
        <dt class="text-ink-dim">{row.label}</dt>
        <dd class="font-mono">{row.value ?? '—'}</dd>
      {/each}
    </dl>
  </article>

  <article class="rounded-xl border border-rule bg-panel p-3">
    <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Design</h3>
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
      {#each design as row (row.label)}
        <dt class="text-ink-dim">{row.label}</dt>
        <dd class="font-mono">{row.value ?? '—'}</dd>
      {/each}
    </dl>
  </article>

  <article class="col-span-2 rounded-xl border border-rule bg-panel p-3">
    <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Voyage</h3>
    <dl class="grid grid-cols-[auto_1fr_auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
      {#each voyage as row (row.label)}
        <dt class="text-ink-dim">{row.label}</dt>
        <dd class="font-mono">{row.value ?? '—'}</dd>
      {/each}
    </dl>
  </article>

  <article class="rounded-xl border border-rule bg-panel p-3">
    <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Tanks</h3>
    <div class="flex flex-col gap-2">
      {#each tanks as tank (tank.label)}
        <div>
          <div class="flex justify-between text-[12px]">
            <span class="text-ink-dim">{tank.label}</span>
            <span class="font-mono">{tank.percent === null ? '—' : `${fmt(tank.percent, 0)} %`}</span>
          </div>
          <div class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-rule">
            <div class="h-full rounded-full bg-accent" style="width:{tank.percent === null ? 0 : Math.max(0, Math.min(100, tank.percent))}%"></div>
          </div>
        </div>
      {/each}
    </div>
  </article>

  <article class="rounded-xl border border-rule bg-panel p-3">
    <h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Engine</h3>
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
      {#each engine as row (row.label)}
        <dt class="text-ink-dim">{row.label}</dt>
        <dd class="font-mono">{row.value ?? '—'}</dd>
      {/each}
    </dl>
  </article>
</section>
