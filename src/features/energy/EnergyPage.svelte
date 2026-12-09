<script lang="ts">
  /**
   * Energy: what the bank is doing right now.
   *
   * Every field is a real Signal K path and renders an honest dash when the
   * vessel does not publish it — a made-up zero would read as a healthy battery.
   */
  import { signalk } from '../../lib/signalk/client';
  import { fmt } from '../../lib/units/format';

  let rev = $state(0);
  signalk.subscribe(() => { rev = signalk.revision; });

  const n = (path: string) => { rev; return signalk.num(path); };
  const watts = (path: string) => { rev; return signalk.num(path); };

  const batteries = [
    { id: 'house', label: 'House', soc: 'electrical.batteries.house.capacity.stateOfCharge', v: 'electrical.batteries.house.voltage', a: 'electrical.batteries.house.current' },
    { id: 'start', label: 'Start', soc: 'electrical.batteries.start.capacity.stateOfCharge', v: 'electrical.batteries.start.voltage', a: 'electrical.batteries.start.current' }
  ];

  const sources = [
    { label: 'Solar', path: 'electrical.solar.power', unit: 'W' },
    { label: 'Alternator', path: 'electrical.alternators.main.power', unit: 'W' },
    { label: 'Consumption', path: 'electrical.consumption.power', unit: 'W' }
  ];
</script>

<section class="flex h-full flex-col gap-2 overflow-y-auto" aria-label="Energy">
  <div class="grid grid-cols-2 gap-2">
    {#each batteries as battery (battery.id)}
      {@const soc = n(battery.soc)}
      {@const pct = soc === null ? 0 : Math.max(0, Math.min(100, soc <= 1 ? soc * 100 : soc))}
      <article class="rounded-xl border border-rule bg-panel p-3">
        <header class="flex items-baseline justify-between">
          <span class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">{battery.label} bank</span>
          <span class="font-mono text-[10px] text-ink-dim">state of charge</span>
        </header>
        <div class="mt-1 flex items-baseline gap-1">
          <span class={soc === null ? 'font-mono text-[26px] text-ink-dim/70' : 'font-mono text-[44px] font-medium'}>{soc === null ? '—' : fmt(soc <= 1 ? soc * 100 : soc, 0)}</span>
          <span class="font-mono text-[13px] text-ink-dim">%</span>
        </div>
        <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-rule">
          <div class="h-full rounded-full bg-accent" style="width:{pct}%"></div>
        </div>
        <div class="mt-2 flex justify-between font-mono text-[12px] tabular-nums text-ink-dim">
          <span>{n(battery.v) === null ? '—' : fmt(n(battery.v), 2)} V</span>
          <span>{n(battery.a) === null ? '—' : fmt(n(battery.a), 1)} A</span>
        </div>
      </article>
    {/each}
  </div>

  <div class="grid grid-cols-3 gap-2">
    {#each sources as source (source.label)}
      <article class="rounded-xl border border-rule bg-panel p-3">
        <div class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">{source.label}</div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class={watts(source.path) === null ? 'font-mono text-[22px] text-ink-dim/70' : 'font-mono text-[28px] font-medium'}>
            {watts(source.path) === null ? '—' : fmt(watts(source.path), 0)}
          </span>
          <span class="font-mono text-[11px] text-ink-dim">{source.unit}</span>
        </div>
      </article>
    {/each}
  </div>

  <article class="flex-1 rounded-xl border border-rule bg-panel p-3">
    <header class="mb-1 text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">Recorded draw · last 24 h</header>
    <p class="text-[12px] text-ink-dim">History arrives with the history panel — the provider decides what exists.</p>
  </article>
</section>
