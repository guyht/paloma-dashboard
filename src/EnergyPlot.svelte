<script lang="ts">
  import { panamaMidnight, type EnergyRow } from './house-energy';

  let {
    cursor = $bindable(),
    rows,
    end,
    hours,
    interval,
    series,
    dual = false,
  }: {
    cursor?: number;
    rows: EnergyRow[];
    end: number;
    hours: number;
    interval: number;
    series: {
      label: string;
      path: string;
      convert?: (value: number) => number;
    }[];
    dual?: boolean;
  } = $props();
  const hour = 3600000;
  const width = $derived(hours * hour);
  const start = $derived(end - width);
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Panama',
    hour: '2-digit',
    minute: '2-digit',
  });
  const colours = ['var(--bd-accent)', 'var(--bd-warn)', 'var(--bd-dim)'];
  function inspect(event:PointerEvent & {currentTarget:HTMLDivElement}) {
    const rect = event.currentTarget.getBoundingClientRect();
    cursor = Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
    if(event.type==='pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
  }
  const instant=$derived(start+(cursor??0)*width);
  const sample=$derived.by(()=>{
    if(cursor===undefined)return;
    let nearest:EnergyRow|undefined;
    let distance=interval/2+1;
    for(const row of rows){
      const delta=Math.abs(row.time-instant);
      if(row.time>=start && row.time<=end && delta<distance){distance=delta;nearest=row}
    }
    return nearest;
  });
  const nights = $derived.by(() => {
    const spans = [];
    for (let t = panamaMidnight(start) - hour; t < end; t += 24 * hour) {
      const left = Math.max(start, t);
      const right = Math.min(end, t + 8 * hour);
      if (right > left)
        spans.push({
          x: (100 * (left - start)) / width,
          size: (100 * (right - left)) / width,
        });
    }
    return spans;
  });
  const lines = $derived.by(() => {
    const data = series.map((item) =>
      rows.flatMap((row) => {
        const raw = row.readings[item.path];
        if (row.time < start || row.time > end || !Number.isFinite(raw))
          return [];
        return [
          { time: row.time, value: item.convert ? item.convert(raw) : raw },
        ];
      }),
    );
    return data.map((points) => {
      const values = (dual ? points : data.flat()).map((p) => p.value);
      if (!points.length) return;
      let min = Infinity,
        max = -Infinity;
      for (const v of values) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
      if (min === max) {
        min -= 0.5;
        max += 0.5;
      }
      const path = points
        .map(({ time, value }, index) => {
          const command =
            !index || time - points[index - 1].time > interval * 1.5
              ? 'M'
              : 'L';
          return (
            command +
            ((100 * (time - start)) / width).toFixed(3) +
            ',' +
            ((100 * (max - value)) / (max - min)).toFixed(2)
          );
        })
        .join(' ');
      return { min, max, path };
    });
  });
</script>

<div class="legend">
  {#each series as item, i}<span style:color={colours[i]}>
      {item.label}
    </span>{/each}
</div>
{#if lines.some(Boolean)}
  <div role="group" aria-label="Inspect readings" class="plot" class:dual onpointermove={inspect} onpointerdown={inspect}
    onpointerleave={e=>{if(e.pointerType==='mouse') cursor=undefined}}>
    {#if cursor!==undefined}
      <div class="plot-line" style:left={cursor*100+'%'}></div>
      <div class="plot-value" class:flip={cursor>.5}>
        {clock.format(sample?.time??instant)}
        {#each series as item}
          {@const v = sample?.readings[item.path]}
          <div>{item.label} <b>{v===undefined?'—':(item.convert?.(v)??v).toFixed(2)}</b></div>
        {/each}
      </div>
    {/if}
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-label={series.map((item) => item.label).join(' and ') + ' history'}
      role="img"
    >
      {#each nights as night}<rect
          x={night.x}
          width={night.size}
          height="100"
          fill="currentColor"
          opacity=".09"
        />{/each}
      {#each lines as line, i}
        {#if line}<path
            d={line.path}
            stroke={colours[i]}
            stroke-width="1.6"
            fill="none"
            vector-effect="non-scaling-stroke"
          />{/if}
      {/each}
    </svg>
    {#each lines as line, i}
      {#if line && (dual || i === lines.findIndex(Boolean))}
        <div class="axis" class:right={dual && i === 1}>
          {#each [line.max, (line.max + line.min) / 2, line.min] as tick}<span>
              {Number(tick.toFixed(2))}
            </span>{/each}
        </div>
      {/if}
    {/each}
    <div class="time">
      {#each [start, start + width / 2, end] as t}<span>
          {clock.format(t)}
        </span>{/each}
    </div>
  </div>
{:else}
  <p>No recorded samples</p>
{/if}

<style>
  .legend,
  .time,
  .axis,
  p {
    display: flex;
    justify-content: space-between;
    font: 10px var(--font-mono);
    color: var(--bd-dim);
  }
  .legend {
    justify-content: space-around;
    margin: 1px 0;
  }
  .plot-line,.plot-value {position:absolute;top:0;pointer-events:none;z-index:2}
  .plot-line {height:100%;width:2px;background:var(--bd-accent)}
  .plot-value {left:0;padding:5px;border-radius:5px;background:#091720ef;color:white;font:11px var(--font-mono)}
  .plot-value:not(.flip){left:auto;right:0}
  .plot {touch-action:pan-y;cursor:crosshair;
    position: relative;
    flex: 1;
    min-height: 30px;
    margin: 6px 4px 20px 40px;
    border-block: 1px solid var(--bd-rule);
    background: linear-gradient(
      transparent 49%,
      var(--bd-rule) 50%,
      transparent 51%
    );
  }
  .dual {
    margin-right: 40px;
  }
  svg {
    position: absolute;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .axis {
    position: absolute;
    right: calc(100% + 5px);
    flex-direction: column;
    top: -6px;
    bottom: -6px;
    text-align: right;
  }
  .right {
    left: calc(100% + 5px);
    right: auto;
    text-align: left;
  }
  .time {
    position: absolute;
    inset: calc(100% + 5px) 0 auto;
  }
  p {
    margin: auto;
  }
</style>
