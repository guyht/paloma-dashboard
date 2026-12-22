<script lang="ts">
  import { Popover } from 'bits-ui';
  import { Check, Layers, Map as MapIcon, Sailboat, ChevronDown } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { onlineImagery, type RasterChart } from './charts';
  import { openWaters } from './open-waters';

  let { charts, selected, catalogueStatus, choose, vectors, enabled, marks, toggleOverlay,
    layerError, vectorReady, loadingWaters, onCloseAutoFocus, children }: {
    charts: RasterChart[];
    selected?: RasterChart;
    catalogueStatus: string;
    choose: (chart?: RasterChart) => void;
    vectors: RasterChart[];
    enabled: string[];
    marks: boolean;
    toggleOverlay: (id: string, on: boolean) => void;
    layerError: string;
    vectorReady: boolean;
    loadingWaters: boolean;
    onCloseAutoFocus?: (event: Event) => void;
    children: Snippet;
  } = $props();
  let overlays: HTMLDivElement;
  let done = $state<HTMLButtonElement | null>(null);
  // Never reorder choices under a finger as a selection changes.
  const sources = $derived([
    ...(selected && !charts.some(c => c.id === selected?.id) ? [selected] : []),
    ...charts,
    undefined,
  ]);
</script>

<Popover.Portal to="main">
  <Popover.ContentStatic aria-label="Chart layers" trapFocus={false} class="source-list"
    {onCloseAutoFocus} onOpenAutoFocus={event => {
      event.preventDefault();
      done?.focus({preventScroll:true});
    }}>
    <header>
      <Layers size={21}/><h2>Chart layers</h2>
      {#if charts.length > 6}
        <button class="jump" aria-label="Jump to overlays" onclick={() => overlays.focus()}>
          Overlays <ChevronDown size={15}/>
        </button>
      {/if}
      <Popover.Close bind:ref={done} class="done" aria-label="Close chart layers">Done</Popover.Close>
    </header>
    <div class="scroll">
      <section role="group" aria-label="Base chart">
        <h3>Base chart</h3>
        <div class="rows">
          {#each sources as chart (chart?.id)}
            {@const water = chart?.url === openWaters.url}
            {@const photo = chart?.url === onlineImagery.url}
            {@const active = chart?.id === selected?.id}
            {@const name = chart?.name ?? 'General coastline'}
            {@const warning = / · NOT FOR NAVIGATION$/i.test(name)}
            <button class="choice" type="button" aria-label={name} aria-pressed={active} onclick={() => choose(chart)}>
              <svg class="swatch" class:water class:photo class:plain={!chart} class:sonar={/sonar/i.test(name)} viewBox="0 0 58 38" aria-hidden="true">
                {#if chart && !photo}
                  <path d="M-2 36Q22 17 32 24T60 10V40H-2Z" fill="#76b7d5"/>
                  <path d="M-2 27Q12 20 18 12T38 10T60 2" fill="none" stroke="#619db7" stroke-width=".8"/>
                  <path d="M-2 33Q17 19 30 21T60 8" fill="none" stroke="#447f9e" stroke-width=".7"/>
                {/if}
                <path d="M0 0H39L30 6L22 5L17 10L18 15L10 17L0 25Z" fill="var(--land)" stroke="var(--shore)" stroke-width="1"/>
                <path d="M58 22L51 29L42 28L37 35L31 38H58Z" fill="var(--land)" stroke="var(--shore)" stroke-width="1"/>
                {#if photo}
                  <path d="M0 17L10 6L24 2M43 38L56 30" fill="none" stroke="#a2ab78" stroke-width="3"/>
                {:else if chart}
                  <path d="M32 13L37 16L35 10Z" fill="#ce3e56"/><circle cx="20" cy="28" r="2" fill="#11896b"/>
                {/if}
              </svg>
              <span>{warning ? name.replace(/ · NOT FOR NAVIGATION$/i,'') : name}
                {#if warning}<small>Not for navigation</small>
                {:else if water}<small>Online · Seamap</small>
                {:else if photo}<small>Online · Esri and contributors</small>
                {:else if !chart}<small>Natural Earth · Reference only</small>
                {:else if active && chart.description}<small>{chart.description}</small>{/if}
              </span>
              <span class="radio">{#if active}<Check size={14} strokeWidth={3}/>{/if}</span>
            </button>
          {/each}
        </div>
        {#if catalogueStatus}<p role="status">{catalogueStatus}</p>{/if}
      </section>
      <div role="group" aria-label="Chart overlays" tabindex="-1" bind:this={overlays}>
        <h3>Overlays</h3>
        <div class="rows">
          {#each vectors as chart (chart.id)}
            <label>
              <MapIcon size={20}/>
              <span>{chart.name}<small>Local PMTiles · Experimental</small></span>
              <input type="checkbox" aria-label={chart.name} checked={enabled.includes(chart.id)}
                onchange={event => toggleOverlay(chart.id, event.currentTarget.checked)}/>
            </label>
          {/each}
          {#if vectorReady}
            {#each enabled.filter(id => !vectors.some(v => v.id === id)) as missing}
              <label>
                <MapIcon size={20}/>
                <span>{missing.slice('chartforge:'.length)}<small>Unavailable · Turn off to forget</small></span>
                <input type="checkbox" checked onchange={() => toggleOverlay(missing,false)}/>
              </label>
            {/each}
          {/if}
          <label>
            <Sailboat size={20}/>
            <span>OpenSeaMap seamarks<small>Online · Drawn above chart detail</small></span>
            <input type="checkbox" aria-label="OpenSeaMap seamarks" checked={marks}
              onchange={event => toggleOverlay('seamarks', event.currentTarget.checked)}/>
          </label>
        </div>
        {#if layerError}<p role="status">{layerError}</p>
        {:else if loadingWaters}<p role="status">Loading Open Waters…</p>{/if}
        {#if selected?.url === openWaters.url || marks}
          <p class="credits">
            <a href="https://openwaters.io/charts/seamap/" target="_blank" rel="noreferrer">© Open Waters Seamap</a>
            · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
            {#if selected?.url === openWaters.url}
              · <a href="https://openwaters.io/charts/seascape/" target="_blank" rel="noreferrer">Seascape</a>
              · <a href="https://versatiles.org/" target="_blank" rel="noreferrer">VersaTiles</a>
              · <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noreferrer">Mapterhorn</a>
            {/if}
          </p>
        {/if}
        <h3>Navigation</h3>
        <div class="rows">{@render children()}</div>
      </div>
    </div>
  </Popover.ContentStatic>
</Popover.Portal>

<style>
  :global(.helm .source-list) {
    grid-area: 2 / 1 / -1 / -1;
    position: absolute;
    inset: 0;
    z-index: 35;
    display: flex;
    flex-direction: column;
    background: var(--deck);
    color: var(--text);
    font-size: 15px;
    isolation: isolate;
  }
  @media (min-width: 800px) and (min-height: 540px) {
    :global(.helm .source-list) {
      left: auto;
      width: min(420px, 42vw);
      box-shadow: -4px 0 18px #041d3926;
    }
  }
  header, .jump, .choice, .rows :global(label), .rows :global(button) {
    display:flex; align-items:center; gap:12px;
  }
  header {
    flex:none; padding:6px 12px 6px 18px; border-bottom:1px solid var(--line);
    background:var(--paper); gap:9px; color:var(--accent);
  }
  h2 {font-size:19px; color:var(--text); margin:0 auto 0 0; letter-spacing:-.5px}
  header :global(button) {
    min-height:44px; padding:0 13px; color:var(--accent);
    border:none; border-radius:10px; font-size:15px; font-weight:650;
  }
  header :global(.done) {background:var(--accent);color:var(--paper)}
  header .jump {background:none; gap:2px; padding:0 3px; font-size:13px}
  .scroll {
    overflow:auto; overscroll-behavior:contain; flex:1; min-height:0;
    padding:0 12px calc(24px + env(safe-area-inset-bottom)); scrollbar-width:thin;
  }
  h3 {font-size:14px; font-weight:650; color:var(--muted); margin:16px 5px 7px}
  p {font-size:13px; margin:8px 5px; color:var(--muted)}
  .credits {font-size:12px;line-height:1.6}
  .credits a {color:inherit}
  .rows {background:var(--paper);border-radius:13px;overflow:hidden;border:1px solid var(--line)}
  .rows :global(button), .rows :global(label) {
    min-height:50px; width:100%; padding:9px 13px; text-align:left;
    border:none; border-radius:0; background:transparent; color:var(--text);
    font:550 15px/1.24 var(--font-ui); cursor:pointer; overflow-wrap:anywhere;
  }
  .rows :global(:is(button,label):not(:first-child)) {border-top:1px solid var(--line)}
  .rows :global(svg) {flex:none;color:var(--accent)}
  .rows :global(label:has(:disabled)) {opacity:.55}
  .rows .choice[aria-pressed=true] {color:var(--accent);background:var(--tint)}
  small, .rows :global(> small) {display:block;font-size:12px;font-weight:450;color:var(--muted);margin-top:3px}
  .rows :global(> small) {padding:0 13px 10px}
  .radio {
    display:grid; place-items:center; margin-left:auto; flex:none; width:21px; height:21px;
    border:1.5px solid var(--line);border-radius:50%;
  }
  [aria-pressed=true] .radio {background:var(--accent);border-color:var(--accent)}
  .radio :global(svg) {color:var(--paper)}
  .swatch {width:54px; border-radius:6px; background:#d6edfb; --land:#f5df85; --shore:#987e45}
  .swatch.water {background:#c6e7ee; --land:#efdfbf; --shore:#8e846a}
  .swatch.sonar {background:#a5e3f4; --land:#ffdb31; --shore:#805c25}
  .swatch.photo {background:#15475a; --land:#617755; --shore:#bfd8c1}
  .swatch.plain {background:#c7dfe6; --land:#f1ede0; --shore:#968f7d}
  @media (hover:hover) {
    .rows :global(:is(button,label):hover) {background:var(--tint)}
  }
  .rows :global(input[type=checkbox]) {
    appearance:none; margin:0 0 0 auto; order:1; flex:none; padding:3px;
    width:42px; height:25px; border-radius:18px; cursor:pointer;
    border:none; background:color-mix(in srgb,var(--muted) 65%,var(--paper));
  }
  .rows :global(input[type=checkbox]::before) {
    content:'';display:block; width:19px; height:19px; border-radius:50%; background:var(--paper);
  }
  .rows :global(input[type=checkbox]:checked) {background:var(--accent)}
  .rows :global(input[type=checkbox]:checked::before) {transform:translateX(17px)}
  @media(max-width:350px) {
    header {padding-inline:10px; gap:6px}
    h2 {font-size:16px}
    .rows :global(label),.rows :global(button) {font-size:14px; gap:9px; padding-inline:10px}
    .swatch {width:44px}
  }
</style>
