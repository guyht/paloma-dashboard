<script lang="ts">
  import { Ellipsis, Moon, Sun } from '@lucide/svelte';
  import {
    dockPages,
    pageIcons,
    type Destination,
    type Picker,
  } from './helm-pages';
  import { Popover } from 'bits-ui';
  import WorkspaceMenu from './WorkspaceMenu.svelte';
  let {
    menu = $bindable(),
    current,
    night,
    select,
    changeDisplay,
  }: {
    menu: Picker | null;
    current: Destination;
    night: boolean;
    select: (destination: Destination) => void;
    changeDisplay: () => void;
  } = $props();
  const pages: Destination[] = [
    'Boat',
    'Tides',
    'Waypoints',
    'History',
    'Chart notes',
    'Energy',
    'Vessel',
  ];
  const secondary = $derived(!dockPages.some((page) => page === current));
</script>

<Popover.Root
  open={menu === 'More'}
  onOpenChange={(open) => (menu = open ? 'More' : null)}
>
  <Popover.Trigger
    aria-label="More"
    aria-current={secondary ? 'page' : undefined}
    class="nav-item"
  >
    <Ellipsis size={23} />More
  </Popover.Trigger>
  <WorkspaceMenu
    title="More"
    closeLabel="Close pages"
    class="pages"
    focusSelected
  >
    <div class="destinations">
      {#each pages as page}
        {@const Icon = pageIcons[page]}
        <button
          aria-label={page}
          aria-pressed={current === page}
          onclick={() => select(page)}
        >
          <Icon size={21} />{page}
        </button>
      {/each}
      <button
        onclick={() => {
          changeDisplay();
          menu = null;
        }}
      >
        {#if night}<Sun size={21} />Day display{:else}<Moon size={21} />Night
          display{/if}
      </button>
    </div>
  </WorkspaceMenu>
</Popover.Root>
