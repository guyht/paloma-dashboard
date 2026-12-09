<script lang="ts">
  import ModeSwitch from './ModeSwitch.svelte';
  import { helm } from './state.svelte';
  import InstrumentsRail from '../features/instruments/InstrumentsRail.svelte';
  import MapView from '../features/chart/MapView.svelte';
  import Band from '../features/anchor/Band.svelte';
  import Settings from './Settings.svelte';
  import EnergyPage from '../features/energy/EnergyPage.svelte';
  import { signalk } from '../lib/signalk/client';
  import { fmt } from '../lib/units/format';
  import VesselPage from '../features/vessel/VesselPage.svelte';

  // Theme belongs on <html>, not on this div: dialogs and tooltips render in a
  // portal outside it and would otherwise keep the day palette.
  $effect(() => {
    document.documentElement.dataset.theme = helm.theme;
  });
  import '../features/anchor/anchor.svelte';

  /* Next leg, as the design's status bar carries it. */
  let rev = $state(0);
  signalk.subscribe(() => { rev = signalk.revision; });
  const nextLeg = $derived.by(() => {
    rev;
    const name = signalk.get<string>('navigation.courseGreatCircle.activeRoute.name');
    const d = signalk.num('navigation.courseGreatCircle.nextPoint.distance');
    if (d === null) return null;
    return `${name ? name.split(' ')[0] : 'WP'} · ${fmt(d / 1852, 1)} nm`;
  });

  const tabs = [
    { id: 'chart', label: 'Chart' },
    { id: 'energy', label: 'Energy' },
    { id: 'vessel', label: 'Vessel' }
  ] as const;
</script>

<div class="flex h-dvh flex-col bg-bg text-ink">
  <!-- Chrome: background and the chrome-scoped tokens live here, geometry is
       utilities. No stylesheet knows this component's name. -->
  <header class="flex min-h-[52px] shrink-0 items-center gap-4 bg-chrome px-3 text-chrome-ink">
    <div class="inline-flex items-baseline gap-2 whitespace-nowrap text-[12px] font-semibold uppercase leading-none tracking-[.14em]">
      PALOMA<span class="tracking-normal text-chrome-ink-dim">//</span>HELM
    </div>

    <ModeSwitch bind:value={helm.mode} />

    <div class="ml-auto flex shrink-0 items-center gap-3">
      <div class="inline-flex h-9 items-center gap-2 rounded-lg border border-white/15 px-3 text-[11px] font-medium uppercase tracking-[.08em]">
        <span class="size-2 rounded-full {helm.connected ? 'bg-accent' : 'bg-danger'}" aria-hidden="true"></span>
        <span>{helm.connected ? 'SIGNAL K' : 'OFFLINE'}</span>
      </div>
      <div class="font-mono text-[15px] font-medium tabular-nums">{helm.clock}</div>
      <Settings />
    </div>
  </header>

  <Band />

  <nav class="flex shrink-0 items-center gap-1 border-b border-rule bg-panel px-3" aria-label="Pages">
    {#each tabs as tab (tab.id)}
      <button
        type="button"
        aria-current={helm.page === tab.id ? 'page' : undefined}
        onclick={() => (helm.page = tab.id)}
        class="relative min-h-11 px-4 text-[13px] font-medium text-ink-dim transition-colors hover:text-ink aria-[current=page]:text-ink"
      >
        {tab.label}
        {#if helm.page === tab.id}
          <span class="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent"></span>
        {/if}
      </button>
    {/each}
  </nav>

  <main class="min-h-0 flex-1 overflow-hidden p-2">
    {#if helm.page === 'chart'}
      <section class={helm.fullChart ? 'grid h-full grid-cols-[1fr_0px] gap-0' : 'grid h-full grid-cols-[1fr_320px] gap-2'}>
        <div class="min-h-0" data-region="chart"><MapView server="" /></div>
        {#if !helm.fullChart}
          <div class="flex min-h-0 flex-col" data-region="instruments"><InstrumentsRail /></div>
        {/if}
      </section>
    {:else if helm.page === 'energy'}
      <EnergyPage />
    {:else}
      <VesselPage />
    {/if}
  </main>

  <footer class="flex shrink-0 items-center gap-4 border-t border-chrome-rule bg-chrome px-3 py-2 text-[11px] uppercase tracking-[.1em] text-chrome-ink-dim">
    <span>MODE <b class="font-semibold text-chrome-ink">{helm.mode}</b></span>
    <span>NEXT LEG <b class="font-semibold text-chrome-ink">{nextLeg ?? '—'}</b></span>
    <div class="ml-auto flex items-center gap-2">
      <button
        type="button"
        class="h-8 rounded-lg border border-white/20 px-3 text-[11px] normal-case tracking-normal text-chrome-ink"
        onclick={() => window.dispatchEvent(new CustomEvent('paloma-centre'))}>Centre</button
      >
      <button
        type="button"
        aria-pressed={helm.fullChart}
        class="h-8 rounded-lg border border-white/20 px-3 text-[11px] normal-case tracking-normal text-chrome-ink aria-[pressed=true]:bg-white aria-[pressed=true]:text-chrome"
        onclick={() => (helm.fullChart = !helm.fullChart)}>Full chart</button
      >
    </div>
  </footer>
</div>
