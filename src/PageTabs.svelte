<script lang="ts">
  // Page navigation as a standard Tab list (bits-ui), styled with utilities.
  // No bespoke CSS: the active page is `data-state=active`, which Tailwind
  // targets directly, so the indicator can never disagree with the state.
  import { Tabs } from 'bits-ui';
  import { cn } from './lib/utils';

  let { pages, value = $bindable('chart') }: { pages: { id: string; label: string }[]; value?: string } = $props();

  // The legacy pager owns the page; these tabs announce intent and follow it.
  let syncing = false;
  $effect(() => {
    const onSet = (e: Event) => { syncing = true; value = (e as CustomEvent<string>).detail; };
    window.addEventListener('paloma-page-set', onSet);
    return () => window.removeEventListener('paloma-page-set', onSet);
  });
  let last = $state('chart');
  $effect(() => {
    const v = value;
    if (v === last) return;
    last = v;
    if (syncing) { syncing = false; return; }
    window.dispatchEvent(new CustomEvent('paloma-page', { detail: v }));
  });

  const trigger = cn(
    'inline-flex h-11 items-center justify-center rounded-lg px-3 text-[13px] font-medium',
    'text-white/55 transition-colors hover:text-white/90',
    'data-[state=active]:bg-white data-[state=active]:text-[#102236] data-[state=active]:font-semibold',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#43d6c5]'
  );
</script>

<Tabs.Root bind:value class="flex items-center gap-1">
  <Tabs.List class="flex items-center gap-1 rounded-xl border border-white/20 bg-white/5 p-1">
    {#each pages as page (page.id)}
      <Tabs.Trigger value={page.id} class={trigger}>
        {page.label}
      </Tabs.Trigger>
    {/each}
  </Tabs.List>
</Tabs.Root>
