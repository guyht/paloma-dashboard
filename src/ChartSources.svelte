<script lang="ts">
  import WorkspaceMenu from './WorkspaceMenu.svelte';
  import { Check, Globe2, Layers, Map as MapIcon, Satellite, SlidersHorizontal } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { onlineImagery, type RasterChart } from './charts';

  let { charts, selected, catalogueStatus, choose, onCloseAutoFocus, children }: {
    charts: RasterChart[];
    selected?: RasterChart;
    catalogueStatus: string;
    choose: (chart?: RasterChart) => void;
    onCloseAutoFocus?: (event: Event) => void;
    children: Snippet;
  } = $props();
  let overlays: HTMLDivElement;
  // Put the current chart first, including a saved source when discovery failed.
  const sources = $derived([selected, ...charts.filter(c => c.id !== selected?.id), ...(selected ? [undefined] : [])]);
</script>

<WorkspaceMenu title="Chart layers" class="source-list" subtitle={catalogueStatus} {onCloseAutoFocus}>
    {#snippet leading()}<Layers size={19} class="text-(--mint) shrink-0"/>{/snippet}
    {#snippet actions()}
      {#if charts.length > 3}
        <button type="button" aria-label="Jump to overlays" onclick={() => overlays.focus()}
          class="flex items-center justify-center gap-1 size-11 min-[380px]:w-auto min-[380px]:px-2 rounded-xl border-0 text-(--mint) bg-white/10 text-xs! font-semibold!">
          <SlidersHorizontal size={17}/><span class="max-[380px]:hidden">Overlays</span>
        </button>
      {/if}
    {/snippet}
    <div class="text-sm space-y-2 wrap-anywhere">
      <div role="group" aria-label="Base chart">
        <div class="grid grid-cols-1 gap-1.5 [&_button]:flex [&_button]:items-center [&_button]:gap-2.5 [&_button]:rounded-xl [&_button]:text-left [&_button]:px-3 [&_button]:py-1.5 [&_button]:min-h-12 [&_button]:border-none [&_button]:text-inherit [&_button]:text-sm! [&_button]:font-semibold! [&_button]:bg-(--tile) [&_button[aria-pressed=true]]:bg-(--mint) [&_button[aria-pressed=true]]:text-(--ink) [&_svg]:shrink-0 [&_button:hover]:ring-2 [&_button:hover]:ring-teal-500/60">
          {#each sources as chart (chart?.id)}
            {@const online = chart?.url === onlineImagery.url}
            {@const active = chart?.id === selected?.id}
            {@const name = chart?.name ?? 'General coastline'}
            <button type="button" aria-label={name} aria-pressed={active} onclick={() => choose(chart)}>
              {#if !chart}<Globe2 size={18}/>{:else if online}<Satellite size={18}/>{:else}<MapIcon size={18}/>{/if}
              <span>{name}
                {#if !chart}<span class="block text-xs font-normal">Natural Earth · Reference only</span>
                {:else if online}<span class="block text-xs font-normal">Online · Esri and contributors</span>{/if}
                {#if active && chart?.description}<span class="block text-xs leading-snug font-normal mt-0.5">{chart.description}</span>{/if}
              </span>
              {#if active}<Check size={18} class="ml-auto"/>{/if}
            </button>
          {/each}
        </div>
      </div>
      <div role="group" aria-label="Chart overlays" tabindex="-1" bind:this={overlays} class="scroll-mt-2">
        <div class="text-[11px] tracking-wider uppercase font-bold pl-1 mb-1.5">Overlays</div>
        <div class="rounded-xl bg-(--tile) px-3 divide-y divide-solid divide-current/10 [&>*]:border-x-0 [&>*]:border-t-0 [&_label]:flex [&_label]:items-center [&_label]:gap-2 [&_label]:min-h-11 [&_label]:font-medium [&_label]:text-inherit! [&_label]:cursor-pointer [&_label:has(:disabled)]:opacity-60 [&_input[type=checkbox]]:order-last [&_input[type=checkbox]]:ml-auto [&_input[type=checkbox]]:mr-0 [&_input[type=checkbox]]:size-5 [&_input[type=checkbox]]:shrink-0 [&_input[type=checkbox]]:accent-[#11695e] [.night_&_input]:accent-(--mint) [.night_&_input]:scheme-dark [&_svg]:shrink-0 [&_small]:block [&_small]:py-2 [&_small]:text-xs">
          {@render children()}
        </div>
      </div>
    </div>
    <small>{catalogueStatus}</small>
</WorkspaceMenu>