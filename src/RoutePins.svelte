<script lang="ts">
  import { untrack } from 'svelte';
  import type { Map as Chart } from 'maplibre-gl';
  import { Flag, Play } from '@lucide/svelte';
  import { nearLongitude } from './navigation';
  import type { RouteChoice } from './chart-session.svelte';
  let {
    map,
    choices,
    choose,
    compact = false,
  }: { compact?: boolean; map: Chart; choices: RouteChoice[]; choose: (id: string) => void } =
    $props();
  let revision = $state(0),
    opened = $state(''),
    preview = $state('');
  $effect(() => {
    const update = () => {
      untrack(() => revision++);
    };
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
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const groups: {
      x: number;
      y: number;
      routes: { id: string; name: string; finish: boolean }[];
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
</script>

<div class="pins" class:compact>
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
  {#each clusters as group}
    {@const key = JSON.stringify(group.routes.map((r) => [r.id, r.finish]))}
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
      onpointerenter={() => (preview = first.id)}
      onpointerleave={() => (preview = '')}
      onclick={() => {
        if (multiple) opened = opened === key ? '' : key;
        else choose(first.id);
      }}
    >
      {#if multiple}{group.routes.length}{:else if first.finish}<Flag
          size={18}
        />{:else}<Play size={16} />{/if}
    </button>
    {#if opened === key}
      <div
        class="choices"
        style:left={'clamp(6px,' + group.x + 'px - 100px,100% - 212px)'}
        style:top={'clamp(6px,' + group.y + 'px + 22px,100% - 170px)'}
      >
        <button onclick={() => (opened = '')}>Routes here · Close</button>
        {#each group.routes as route}
          <button
            onpointerenter={() => (preview = route.id)}
            onpointerleave={() => (preview = '')}
            onclick={() => choose(route.id)}
          >
            {route.name}
          </button>
        {/each}
      </div>
    {/if}
  {/each}
</div>

<style>
  .pins {
    z-index: 1;
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  button {
    pointer-events: auto;
    min-height: 44px;
    border: 0;
    cursor: pointer;
  }
  .flag {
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
  .choices {
    position: absolute;
    width: 206px;
    max-height: 160px;
    overflow: auto;
    z-index: 2;
    pointer-events: auto;
    box-shadow: 0 4px 12px #0014;
    border-radius: 10px;
  }
  .choices button {
    width: 100%;
    text-align: left;
    padding: 8px 12px;
    background: #112229;
    color: white;
    border-bottom: 1px solid #fff3;
  }
  .choices button:hover {
    background: #216f70;
  }
</style>
