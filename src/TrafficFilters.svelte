<script lang="ts">
  import { Popover } from 'bits-ui';
  import { ListFilter } from '@lucide/svelte';
  import WorkspaceMenu from './WorkspaceMenu.svelte';
  import { trafficRanges, type TrafficFilterSettings } from './traffic-filters';

  let {
    filters,
    onfilters,
    shown,
    received,
  }: {
    filters: TrafficFilterSettings;
    onfilters: (filters: TrafficFilterSettings) => void;
    shown: number;
    received: number;
  } = $props();
</script>

<Popover.Root>
  <Popover.Trigger aria-label="Traffic filters" class="helm-menu-action my-2 w-full">
    <ListFilter size={19}/>Filters<span class="ml-auto text-xs font-normal">{shown} of {received} contacts</span>
  </Popover.Trigger>
  <WorkspaceMenu title="Traffic filters" subtitle={`${shown} of ${received} contacts`}>
    {#snippet leading()}<ListFilter size={19} class="text-(--mint)"/>{/snippet}
    <div class="grid gap-1.5 [&_label]:flex [&_label]:min-h-11 [&_label]:items-center [&_label]:gap-2 [&_label]:rounded-xl [&_label]:bg-(--tile) [&_label]:px-3 [&_label]:font-medium [&_select]:ml-auto [&_select]:min-h-11! [&_select]:rounded-lg! [&_select]:px-2! [&_select]:bg-transparent [&_select]:text-inherit [.night_&_select]:scheme-dark [&_input]:size-5 [&_input]:accent-[#11695e] [.night_&_input]:accent-(--mint)">
    <label>
      Range limit
      <select
        value={filters.range}
        onchange={(event) => {
          const range = trafficRanges.find(
            (value) => value === Number(event.currentTarget.value),
          );
          if (range !== undefined) onfilters({ ...filters, range });
        }}
      >
        {#each trafficRanges as range}
          <option value={range}>{range ? `${range} nm` : 'All ranges'}</option>
        {/each}
      </select>
    </label>
    <label>
      <input
        type="checkbox"
        checked={filters.movingOnly}
        onchange={(event) =>
          onfilters({ ...filters, movingOnly: event.currentTarget.checked })}
      />Moving only
    </label>
    <label>
      <input
        type="checkbox"
        checked={filters.threatsOnly}
        onchange={(event) =>
          onfilters({ ...filters, threatsOnly: event.currentTarget.checked })}
      />Threats only
    </label>
    </div>
  </WorkspaceMenu>
</Popover.Root>