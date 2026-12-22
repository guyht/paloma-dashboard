<script lang="ts">
  import { Sun, Moon, MapPin, Navigation } from '@lucide/svelte';
  import { getPosition } from 'suncalc';
  import type { Point } from './traffic';
  import type { Field } from './weather';
  type Tick = {
    h: number;
    valid?: string;
    clock: string;
    values: { value?: number | null; text: string }[];
  };
  let {
    rows,
    trend,
    selected,
    start,
    onhour,
    pinned,
    point,
    reference,
  }: {
    rows: [Field, string, number][];
    trend: Tick[];
    selected: number;
    start: number;
    onhour: (h: number) => void;
    pinned: boolean;
    point: Point;
    reference: number;
  } = $props();
  const colours = ['#61ebcc', '#f9c073', '#8ecaff'];
  const id = $props.id();
  const x = (i: number) => 8 + i * 34;
  const plots = $derived(
    rows.map(([key, label, precision], j) => {
      const values = trend.map((t) => t.values[j].value);
      const nums = values.filter((n): n is number => n != null);
      const min = Math.min(...nums),
        max = Math.max(...nums);
      const span = Math.max(
        max - min,
        key === 'pressure' ? 4 : precision ? 0.5 : 4,
      );
      const y = (n: number) => 23 - ((n - (min + max) / 2) / span) * 29;
      let stroke = '',
        fill = '',
        prev = '';
      values.forEach((v, i) => {
        if (v == null) {
          prev = '';
          return;
        }
        const coordinate = `${x(i)},${y(v)}`;
        stroke += (prev ? 'L' : 'M') + coordinate;
        if (prev) fill += `M${x(i - 1)},43L${prev}L${coordinate}L${x(i)},43Z`;
        prev = coordinate;
      });
      const range =
        nums.length === values.length
          ? min === max
            ? min.toFixed(precision)
            : `${min.toFixed(precision)}–${max.toFixed(precision)}`
          : nums.length
            ? 'Partial'
            : '—';
      return { key, label, values, y, stroke, fill, range, colour: colours[j] };
    }),
  );
  const days = $derived(
    trend.map(
      (t) =>
        getPosition(
          new Date(t.valid ?? reference + t.h * 3600000),
          point[1],
          point[0],
        ).altitude > 0,
    ),
  );
  const cursor = $derived(x((selected - start) / 3));
  const clock = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const title = $derived(clock.format(reference + selected * 3600000) + ' UTC');
</script>

<section
  class="deck:-order-1 rounded-xl bg-[#0c2833] text-[#ecf9f9] px-3 py-2.5 my-2 shadow-sm"
  aria-label="24 hour weather watch"
>
  <div
    class="flex items-center justify-between gap-1 text-[11px] font-semibold"
  >
    <span
      class="text-[#77e6d1] inline-flex gap-1 items-center uppercase tracking-wider"
    >
      {#if pinned}<MapPin size={14} />Pin{:else}<Navigation
          size={14}
        />Boat{/if} · 24h
    </span>
    <span>{title}</span>
  </div>
  <div class="relative watch-plot mt-1">
    {#each trend as tick}
      <span
        aria-hidden="true"
        class="absolute inset-0 pointer-events-none"
        data-valid={tick.valid}
      ></span>
    {/each}
    {#each plots as plot, j}
      <div
        class="flex items-baseline justify-between text-xs font-semibold"
        style:color={plot.colour}
      >
        <span>{plot.label}</span><span class="font-mono">{plot.range}</span>
      </div>
      <svg
        class="block w-full h-[34px] [@media(max-height:800px)]:h-6 deck:h-6"
        viewBox="0 0 288 44"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={id + 'g' + j} x2="0" y2="1">
            <stop stop-color={plot.colour} stop-opacity="0.38" /><stop
              offset="1"
              stop-color={plot.colour}
              stop-opacity="0.02"
            />
          </linearGradient>
        </defs>
        {#each trend as tick, i}
          <path
            d={`M${x(i)} 2V43`}
            stroke="white"
            opacity={i % 2 ? 0.065 : 0.16}
          />
          {@const value = plot.values[i]}
          {#if value != null}<circle
              cx={x(i)}
              cy={plot.y(value)}
              r="2.5"
              fill={plot.colour}
            />{/if}
        {/each}
        <path d={plot.fill} fill={`url(#${id}g${j})`} />
        <path
          data-series={plot.key}
          d={plot.stroke}
          fill="none"
          stroke={plot.colour}
          stroke-width="2"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
        />
        <path d={`M${cursor} 0V44`} stroke="#fff" stroke-width="2" />
      </svg>
    {/each}
    <div
      class="flex justify-between text-[11px] font-medium text-[#bbd5dd] mt-1"
    >
      {#each trend as tick, i}
        <span class="flex flex-col gap-0.5 items-center">
          {#if days[i]}<Sun size={12} color="#ffc16a" />{:else}<Moon
              size={12}
              color="#abbbdc"
            />{/if}
          {#if !(i % 2)}{tick.clock.slice(0, 2)}{/if}
        </span>
      {/each}
    </div>
    {#key start}
      <input
        aria-label="Explore 24 hour forecast"
        aria-valuetext={title}
        type="range"
        min={start}
        max={start + 24}
        step="1"
        value={selected}
        oninput={(e) => onhour(e.currentTarget.valueAsNumber)}
      />
    {/key}
  </div>
  <div class="mt-1 text-[11px] text-[#abc7cf]">
    3h samples · drag to explore
  </div>
</section>

<style>
  .watch-plot input {
    position: absolute;
    inset: 0;
    margin: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: ew-resize;
    touch-action: pan-y;
  }
  .watch-plot:focus-within {
    outline: 2px solid #f4bd73;
    outline-offset: 3px;
    border-radius: 4px;
  }
</style>
