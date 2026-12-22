<script module lang="ts">
  // Apply to the existing scroll container so chart overlays keep their grid area.
  export const sheet = `sheet-body p-3! scroll-pt-16 min-w-0 bg-[#f3f5f2]! text-(--ink)! [.night_&]:bg-[#142328]! [.night_&]:text-[#d5e5e6]!
    deck:[.growable_&:has([data-tall=true])]:max-h-(--sheet)! deck:[.growable_&:has([data-tall=true])]:h-(--sheet)!
    [--field:white] [--action:#e1eae8] [.night_&]:[--field:#233f48] [.night_&]:[--action:#233f48]
    sheet-field:min-h-11! sheet-field:text-base! sheet-field:rounded-xl! sheet-field:bg-(--field)! sheet-field:text-inherit!
    [&_select]:h-11! [&_select]:min-w-0! [&_button]:min-h-11! [&_button]:rounded-xl!
    sheet-action:bg-(--action)! sheet-action:text-inherit! sheet-action:border-transparent!
    [.night_&_.target-row]:bg-(--action)! [.night_&_.target-row]:text-white!
    [&_button.primary]:bg-(--mint)! [&_button.primary]:text-(--ink)! [&_button.primary]:border-transparent!
    [&_button.danger]:text-red-800! [.night_&_button.danger]:text-red-300!`;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Toggle } from 'bits-ui';
  import { Maximize2, Minimize2 } from '@lucide/svelte';

  let { icon: Symbol, title, editorId, children }: {
    icon: typeof Maximize2;
    title: string;
    editorId?: string;
    children?: Snippet;
  } = $props();
  let tall = $state(false);
</script>

<div class="sheet-head sticky -top-3 z-10 -mx-3 -mt-3 mb-2 flex min-h-14 items-center gap-1.5 bg-(--ink) py-1.5 pr-1.5 pl-3 text-white ring-1 ring-white/10
  [&_button]:min-h-11! [&_button]:min-w-11! [&_button]:rounded-xl! [&_button]:border-0! [&_button]:bg-white/10! [&_button]:px-2! [&_button]:text-[13px]! [&_button]:font-semibold! [&_button]:text-white!
  [&_button.primary]:bg-(--mint)! [&_button.primary]:text-(--ink)! [&_button]:cursor-pointer [&_button:active]:bg-white/20!">
  <h1 data-editor-id={editorId} class="m-0! flex min-w-0 flex-1 items-center gap-2 text-[17px]! leading-5! font-bold! tracking-tight! text-white!">
    <Symbol size={19} class="shrink-0 text-(--mint) max-[370px]:hidden short:hidden" aria-hidden="true"/>{title}
  </h1>
  {@render children?.()}
  <Toggle.Root bind:pressed={tall} aria-label={tall ? 'Reduce panel' : 'Expand panel'}
    data-tall={tall} class="hidden! deck:[.growable_&]:grid! place-items-center size-11 shrink-0">
    {#if tall}<Minimize2 size={18}/>{:else}<Maximize2 size={18}/>{/if}
  </Toggle.Root>
</div>
