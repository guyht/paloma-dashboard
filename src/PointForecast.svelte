<script lang="ts">
  import type { Point } from './traffic';
  import {
    cellAt,
    intensity,
    loadFrame,
    weatherNumber,
    weatherTime,
    type Layer,
  } from './weather';

  let {
    layer,
    index,
    point,
    unit,
    stale,
    load = loadFrame,
  }: { layer: Layer; index: number; point: Point; stale: boolean; unit: string; load?: typeof loadFrame } = $props();
  let hours = $state(12);
  let open = $state(false);
  let readings =
    $state.raw<{ time: string; value: number | null; cached: boolean }[]>();
  const cell = $derived(cellAt(layer, point));
  const showBars = $derived(['kn', 'm', 's', 'mm/h', '%'].includes(unit));
  const maximum = $derived(
    Math.max(0, ...(readings ?? []).map((row) => row.value ?? 0)),
  );
  $effect(() => {
    const source = layer,
      start = index,
      limit = hours,
      location = cell;
    readings = undefined;
    if (!open || location === null) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function read(cellIndex: number) {
      const origin = Date.parse(source.frames[start].valid);
      const rows = [];
      let lastHour = -1;
      for (let i = start + 1; i < source.frames.length; i++) {
        const time = source.frames[i].valid;
        const hours = (Date.parse(time) - origin) / 3600000;
        if (hours > limit || signal.aborted) break;
        // Show one real frame per hour at most, including shorter final windows.
        const hour = Math.ceil(hours);
        if (hour === lastHour || hours <= 0) continue;
        lastHour = hour;
        const grid = await load(
          source,
          i,
          AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        ).catch(() => undefined);
        rows.push({
          time,
          value: grid ? intensity(grid, cellIndex) : null,
          cached: !!grid?.cached,
        });
        if (!signal.aborted) readings = [...rows];
      }
      if (!rows.length && !signal.aborted) readings = [];
    }
    void read(location);
    return () => controller.abort();
  });
</script>

<details bind:open>
  <summary>Next {hours} hours{#if stale} <span class="forecast-age-note">· Stale run</span>{/if}</summary>
  <div class="window" role="group" aria-label="Point forecast duration">
    {#each [12,24] as duration}
      <button aria-pressed={hours === duration} onclick={() => hours = duration}>{duration} h</button>
    {/each}
  </div>
  {#if cell === null}<p>No coverage at this point</p>
  {:else if !readings}<p role="status">Loading forecast…</p>
  {:else if !readings.length}<p>No later frames in this forecast window</p>
  {:else}
    <table aria-label="Point forecast for the next {hours} hours">
      <thead>
        <tr>
          <th>Valid time</th>{#if showBars}<td></td>{/if}<th>{unit}</th>
        </tr>
      </thead>
      <tbody>
        {#each readings as row}<tr>
            <td>
              <time datetime={row.time}>
                {weatherTime(row.time)}
              </time>
            </td>
            {#if showBars}<td class="magnitude" aria-hidden="true">
                {#if row.value !== null && maximum > 0}<span
                    style:width={(100 * Math.max(0, row.value)) / maximum + '%'}
                  ></span>{/if}
              </td>{/if}
            <td>
              {row.value !== null
                ? weatherNumber(row.value, unit)
                : 'Unavailable'}{row.cached ? ' · cached' : ''}
            </td>
          </tr>{/each}
      </tbody>
    </table>
  {/if}
</details>

<style>
  .window {display:flex;gap:6px;margin-block:8px}
  .window button {min-height:44px;flex:1}
  .window button[aria-pressed=true] {background:#185f59;color:white}

  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: 0.25rem 0.35rem;
    text-align: left;
  }
  .magnitude {
    width: 40%;
  }
  .magnitude span {
    display: block;
    height: 0.4rem;
    border-radius: 0.2rem;
    background: currentColor;
    color: var(--teal, #398e83);
  }
  th:last-child,
  td:last-child {
    text-align: right;
  }
</style>
