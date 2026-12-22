<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Map as Chart } from 'maplibre-gl';
  import { Flag, Play, Route } from '@lucide/svelte';
  import { Popover } from 'bits-ui';
  import WorkspaceMenu from './WorkspaceMenu.svelte';
  import { nearLongitude } from './navigation';
  import type { RouteChoice } from './chart-session.svelte';
  let {
    map,
    choices,
    choose,
    compact = false,
    showFlags = true,
  }: { compact?: boolean; showFlags?: boolean; map: Chart; choices: RouteChoice[]; choose: (id: string) => void } =
    $props();
  type RoutePin = { id: string; name: string; finish: boolean };
  let revision = $state(0), preview = $state('');
  let open = $state(false);
  let selection = $state.raw<{key: string; routes: RoutePin[]} | null>(null);
  let pinLayer: HTMLDivElement | undefined = $state();
  $effect(() => {
    if (!showFlags) return;
    const update = () => {
      untrack(() => revision++);
    };
    update();
    map.on('move', update);
    map.on('resize', update);
    return () => {
      map.off('move', update);
      map.off('resize', update);
    };
  });
  const projected = $derived.by(() => {
    void revision;
    const centre = map.getCenter().lng;
    return choices.map((route) => ({
      ...route,
      xy: (route.id === preview ? route.points :
        [route.points[0], route.points[route.points.length - 1]]).map(([lon, lat]) =>
        map.project([nearLongitude(lon, centre), lat]),
      ),
    }));
  });
  const clusters = $derived.by(() => {
    const { clientWidth: w, clientHeight: h } = map.getContainer().parentElement!;
    const groups: {
      x: number;
      y: number;
      routes: RoutePin[];
    }[] = [];
    for (const { xy, id, name } of projected) {
      for (const finish of [false, true]) {
        const { x, y } = xy[finish ? xy.length - 1 : 0];
        if (x < 0 || x > w || y < 0 || y > h) continue;
        const nearby = groups.find((g) => Math.hypot(x - g.x, y - g.y) < 44);
        const pin = { id, name, finish };
        if (!nearby) groups.push({ x, y, routes: [pin] });
        else if (!nearby.routes.some((r) => r.id === id))
          nearby.routes.push(pin);
      }
    }
    return groups;
  });
  // Only the passive saved-route layer competes with live chart targets.
  // Keep the leg at its true location and the full Find route picker intact.
  // MapLibre moves markers independently of the camera as reports arrive.
  let markerRevision = $state(0);
  const hasPins = $derived(showFlags && compact && clusters.length > 0);
  $effect(() => {
    if (!hasPins) return;
    const observer = new MutationObserver(() => markerRevision++);
    observer.observe(map.getCanvasContainer(), {
      subtree: true, childList: true, attributeFilter: ['style', 'inert'],
    });
    return () => observer.disconnect();
  });
  const visible = $derived.by(() => {
    if (!showFlags) return [];
    if (!hasPins) return clusters;
    void markerRevision;
    const area = map.getContainer().getBoundingClientRect();
    const markers = map.getCanvasContainer().querySelectorAll<HTMLElement>(
      '.ownship, .traffic-marker, .traffic-chart-label, .traffic-cluster, .selected-contact-label, .chart-note-pin',
    );
    const boxes = Array.from(markers, m => {
      const b = m.getBoundingClientRect();
      if (!m.matches('.traffic-marker:not([inert])') || !m.offsetWidth) return b;
      // AIS ::before extends 10px beyond the padding box. Both squares rotate
      // together, so their screen bounds have the same ratio at every heading.
      const scale = (m.clientWidth + 2 * 10) / m.offsetWidth;
      const dx = b.width * (scale - 1) / 2, dy = b.height * (scale - 1) / 2;
      return new DOMRect(b.left - dx, b.top - dy, b.width * scale, b.height * scale);
    }).filter(b => b.width && b.height);
    // The scaled flag has an enlarged touch target including its pseudo-element.
    return clusters.filter(group => {
      const x = area.left + group.x, y = area.top + group.y;
      return !boxes.some(b => x + 24 > b.left && x - 24 < b.right && y + 24 > b.top && y - 24 < b.bottom);
    });
  });
  const groupKey = (g: (typeof clusters)[number]) => JSON.stringify(g.routes.map(r => [r.id, r.finish]));
  $effect(() => {
    if (!compact) return;
    if (preview && !visible.some(g => g.routes.some(r => r.id === preview))) preview = '';
  });
</script>

{#if showFlags}
<div class="pins" class:compact bind:this={pinLayer}>
  {#each projected.filter((r) => r.id === preview) as route}
    <svg aria-hidden="true" width="100%" height="100%">
      <polyline
        points={route.xy.map((p) => p.x + ',' + p.y).join(' ')}
        stroke="#cc426d"
        stroke-width="4"
        fill="none"
      />
    </svg>
  {/each}
  {#each visible as group (groupKey(group))}
    {@const key = groupKey(group)}
    {@const first = group.routes[0]}
    {@const multiple = group.routes.length > 1}
    {@const label = multiple
      ? group.routes.length + ' routes here'
      : (first.finish ? 'Finish · ' : 'Start · ') + first.name}
    <button
      class="flag"
      class:end={first.finish}
      style:left={group.x + 'px'}
      style:top={group.y + 'px'}
      title={label}
      aria-label={label}
      aria-haspopup={multiple ? 'dialog' : undefined}
      aria-expanded={multiple ? open && selection?.key === key : undefined}
      data-cluster={multiple ? key : undefined}
      onpointerenter={() => (preview = first.id)}
      onpointerleave={() => (preview = '')}
      onclick={() => {
        if (!multiple) return choose(first.id);
        // Keep the tapped set while the live map reprojects or declutters its flags.
        selection = {key, routes: group.routes};
        preview = '';
        open = true;
      }}
    >
      {#if multiple}{group.routes.length}{:else if first.finish}<Flag
          size={18}
        />{:else}<Play size={16} />{/if}
    </button>
  {/each}
</div>
{/if}

<Popover.Root bind:open>
  <WorkspaceMenu title="Routes here" subtitle={selection ? `${selection.routes.length} saved routes` : undefined}
    onCloseAutoFocus={event => {
      event.preventDefault();
      const key = selection?.key;
      void tick().then(() => {
        const flag = key ? pinLayer?.querySelector<HTMLButtonElement>(`[data-cluster="${CSS.escape(key)}"]`) : null;
        (flag ?? map.getCanvas()).focus({preventScroll: true});
      });
    }}>
    {#snippet leading()}<Route size={19} class="text-(--mint)" aria-hidden="true"/>{/snippet}
    {#if selection}
      <div class="grid gap-1.5">
        {#each selection.routes as route (route.id)}
          <button class="helm-menu-action" onclick={() => {
            open = false;
            choose(route.id);
          }}>
            {#if route.finish}<Flag size={18} class="shrink-0" aria-hidden="true"/>
            {:else}<Play size={16} class="shrink-0" aria-hidden="true"/>{/if}
            <span class="min-w-0 flex-1 break-words">{route.name}</span>
            <small class="shrink-0">{route.finish ? 'Finish' : 'Start'}</small>
          </button>
        {/each}
      </div>
    {/if}
  </WorkspaceMenu>
</Popover.Root>

<style>
  .pins {
    z-index: 1;
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .flag {
    pointer-events: auto;
    min-height: 44px;
    cursor: pointer;
    position: absolute;
    transform: translate(-50%, -50%);
    display: grid;
    place-items: center;
    border: 3px solid white;
    border-radius: 50%;
    width: 44px;
    background: #136b69;
    color: white;
    box-shadow: 0 2px 5px #15283755;
  }
  .compact .flag {
    transform: translate(-50%, -50%) scale(.72);
    border-width: 2px;
  }
  .compact .flag::after {
    content: '';
    position: absolute;
    inset: -10px;
  }
  .end,
  .flag:hover {
    background: #bf3566;
  }
</style>
