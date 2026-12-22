<script module lang="ts">
  import { Wind, WindArrowDown, Gauge, CloudRain, Waves, WavesArrowUp, ArrowUpRight, Thermometer, Cloud, Radar, ChevronDown, Check, Layers, Zap, RadioTower } from '@lucide/svelte';
  import { fieldNames, fields, type Field } from './weather';

  // One catalogue for the dock, full chart and native selector.
  const groups = [
    { name: 'Air & sky', items: [
      ['wind', 'Wind', Wind], ['gust', 'Gusts', WindArrowDown],
      ['pressure', 'Pressure', Gauge], ['temp', 'Air temp', Thermometer],
      ['precip', 'Rain', CloudRain], ['cloud', 'Cloud', Cloud],
    ] },
    { name: 'Sea', items: [
      ['wave', 'Waves', Waves], ['swell', 'Swell', WavesArrowUp],
      ['current', 'Current', ArrowUpRight], ['sst', 'Sea temp', Thermometer],
    ] },
    { name: 'Observations', items: [['radar', 'Local radar', Radar]] },
  ] as const;
  const layers = groups.flatMap(group => [...group.items]);
  export const selectableFields: Field[] = layers.map(([key]) => key);
</script>

<script lang="ts">
  import { Popover } from 'bits-ui';
  import WorkspaceMenu from './WorkspaceMenu.svelte';
  let { field, options, choose, disabled = false, label, report = '', observe, lightning = false, toggleLightning }: {
    field: Field;
    options: Field[];
    choose: (field: Field) => void;
    disabled?: boolean;
    label: string;
    report?: string;
    observe?: (name:string)=>void;
    lightning?: boolean;
    toggleLightning?: () => void;
  } = $props();
  const description = $props.id();
  let open = $state(false);
  const groupLayers = $derived(groups.map(group => ({
    name: group.name,
    items: group.items.filter(([key]) => options.includes(key)),
  })));
  const reports = [['Radar',Radar],['Lightning',Zap],['Stations',RadioTower]] as const;
  const current = $derived(layers.find(([key]) => key === field));
</script>
<Popover.Root bind:open>
  {@const name = report || current?.[1] || fieldNames[field]}
  {@const kind = report || field === 'radar' ? 'Observed' : 'Forecast'}
  <span id={description} class="sr-only">{kind}: {name}</span>
  <Popover.Trigger {disabled} aria-label="Choose weather layer" aria-describedby={description}
    class="flex! flex-col! items-start! justify-center! rounded-xl! bg-(--mint)! text-(--ink)! px-2! h-11! w-20! shrink-0! cursor-pointer! border-0!">
    <span class="flex w-full justify-between items-center text-[10px] leading-3 font-semibold">{kind}<ChevronDown size={14}/></span>
    <span class="text-[13px] leading-[18px] whitespace-nowrap font-bold">{name}</span>
  </Popover.Trigger>
  <WorkspaceMenu class="layers" title="Weather layers" closeLabel="Close layers">
      {#snippet leading()}<Layers size={19} class="text-(--mint)"/>{/snippet}
      <div class="space-y-3">
        {#each groupLayers as group}
          {@const observations = group.name === 'Observations'}
          {#if group.items.length || (observations && (observe || toggleLightning))}
            <div role="group" aria-label={group.name}>
              <div class="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-wider uppercase">
                {group.name}
                {#if !observations}<span class="text-[11px] font-medium normal-case tracking-normal opacity-75">Forecast</span>{/if}
              </div>
              <div class={['grid grid-cols-2 gap-1.5 [&_button]:flex [&_button]:items-center [&_button]:gap-2 [&_button]:rounded-xl [&_button]:px-2.5 max-[350px]:[&_button]:px-1.5 max-[350px]:[&_button]:gap-1 [&_button]:min-h-12 [&_button]:border-none [&_button]:text-inherit [&_button]:text-[15px] [&_button]:font-semibold [&_button]:bg-[#e1eae8] [.night_&_button]:bg-[#233f48] [&_button[aria-pressed=true]]:bg-(--mint)! [&_button[aria-pressed=true]]:text-(--ink)! [&_svg]:shrink-0', group.name === 'Sea' ? 'short:landscape:min-[680px]:grid-cols-4' : !observations && 'short:landscape:min-[560px]:grid-cols-3']}>
                {#each group.items as [key,name,Icon]}
                  <button type="button" aria-label={name} aria-pressed={!report && field===key} onclick={()=>{choose(key);open=false}}>
                    <Icon size={18}/>{name}
                    {#if !report && field===key}<Check size={16} class="ml-auto"/>{:else}<span class="ml-auto font-(family-name:--font-num) text-[11px] opacity-75 max-[365px]:hidden">{fields[key]}</span>{/if}
                  </button>
                {/each}
                {#if observations && observe}
                  {#each reports as [title,Symbol]}
                    <button type="button" aria-label={title} aria-pressed={report===title} onclick={()=>{observe?.(title);open=false}}>
                      <Symbol size={18}/>{title}{#if report===title}<Check size={16} class="ml-auto"/>{/if}
                    </button>
                  {/each}
                {:else if observations && toggleLightning}
                  <button aria-label="Lightning density" aria-pressed={lightning} onclick={()=>{toggleLightning?.();open=false}} class={!group.items.length ? 'col-span-2' : ''}>
                    <Zap size={18}/>Lightning<span class="ml-auto text-xs">{lightning?'On':'Off'}</span>
                  </button>
                {/if}
              </div>
              {#if observations && toggleLightning}
                <p class="text-xs leading-snug mt-2 mb-0">{#if group.items.length}{'Local radar uses the boat feed. '}{/if}Radar · RainViewer. Lightning · NOAA density. These layers request tiles for the map area. A blank map does not rule out a storm.</p>
              {/if}
            </div>
          {/if}
        {/each}
        {#if options.includes('wave') || options.includes('swell')}
          <p class="text-xs leading-snug m-0 border-t border-solid border-x-0 border-b-0 border-current/15 pt-2">Waves include local wind waves and swell. Swell has travelled beyond the wind that generated it. Arrows show travel; bearings say where waves come from.</p>
        {/if}
      </div>
  </WorkspaceMenu>
</Popover.Root>
<!-- Native selector keeps keyboard and assistive-technology navigation available. -->
<select aria-label={label} class="sr-only! focus:not-sr-only! focus:absolute! focus:z-10!" {disabled} value={field} onchange={e=>choose(e.currentTarget.value as Field)}>
  {#each groups as group}
    <optgroup label={group.name}>
      {#each group.items as [key]}
        <option value={key} disabled={!options.includes(key)}>{fieldNames[key]} · {fields[key]}{options.includes(key)?'':' · No feed'}</option>
      {/each}
    </optgroup>
  {/each}
</select>