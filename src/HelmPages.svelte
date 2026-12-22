<script lang="ts">
  import { LayoutGrid, Menu, Moon, Sun, X } from '@lucide/svelte';
  import { dockPages, pageGroups, type Destination, type Picker } from './helm-pages';
  import { Popover } from 'bits-ui';
  import WorkspaceMenu from './WorkspaceMenu.svelte';

  let { origin, menu = $bindable(), current, night, now, select, changeDisplay }: {
    origin: Picker;
    menu: Picker | null;
    current: Destination;
    night: boolean;

    now: number;
    select: (destination: Destination) => void;
    changeDisplay: () => void;
  } = $props();
  let trigger = $state<HTMLButtonElement | null>(null);
  const dock = $derived(origin === 'More');
  const secondary = $derived(!dockPages.some(page => page === current));
</script>

<Popover.Root open={menu === origin} onOpenChange={open => {
  if (open) menu = origin;
  else if (menu === origin) menu = null;
}}>
  <Popover.Trigger bind:ref={trigger} aria-label={origin} aria-current={dock && secondary ? 'page' : undefined}
    class={dock ? 'quick-link' : 'menu-trigger grid place-items-center p-0! rounded-xl! border-0! bg-white/10!'}>
    {#if dock}
      <LayoutGrid size={20} aria-hidden="true"/>{current === 'History' ? 'History' : 'More'}
    {:else if menu === origin}<X size={20}/>{:else}<Menu size={20}/>{/if}
  </Popover.Trigger>
  <WorkspaceMenu title="Dashboard pages" closeLabel="Close pages" class="pages" focusSelected
    subtitle={`Paloma · ${current}`}
    onCloseAutoFocus={event => { event.preventDefault(); if (!menu) trigger?.focus({ preventScroll: true }); }}>
    {#snippet actions()}
      <time class="block! text-[13px] tabular-nums text-[#bdd6da]">{new Date(now).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',hour12:false})}</time>
    {/snippet}
      <div class="space-y-2.5 short:space-y-1.5 [&_button]:min-h-11 [&_button]:border-0 [&_button]:rounded-xl [&_button]:bg-(--tile) [&_button]:text-inherit [&_button]:font-semibold! [&_button]:text-sm! max-[355px]:[&_button]:text-[13px]! [&_button]:flex [&_button]:items-center [&_button]:justify-center [&_button]:gap-1 [&_button]:px-0.5 [&_button[aria-pressed=true]]:bg-(--mint) [&_button[aria-pressed=true]]:text-(--ink) [&_button:hover]:ring-2 [&_button:hover]:ring-teal-500/60">
        {#each pageGroups as [title, destinations]}
          <div role="group" aria-label={title}>
            <div class="pl-1 mb-1 text-[11px] font-bold uppercase tracking-wider opacity-80">{title}</div>
            <div class="grid grid-cols-3 gap-1.5">
              {#each destinations as [name, Icon]}
                <button class="flex-col py-0.5" aria-pressed={current === name} onclick={() => select(name)}>
                  <Icon size={19} aria-hidden="true"/>{name}
                </button>
              {/each}
            </div>
          </div>
        {/each}
        <button class="w-full gap-2!" onclick={() => { changeDisplay(); menu = null }}>
          {#if night}<Sun size={18}/>Day display{:else}<Moon size={18}/>Night display{/if}
        </button>
      </div>
  </WorkspaceMenu>
</Popover.Root>