<script lang="ts">
  import { Play, Pause, RotateCcw } from '@lucide/svelte';
  import { onMount } from 'svelte';
  let {
    offset,
    now,
    instant,
    forecastHours = 48,
    playing = $bindable(false),
    onchange,
  }: {
    offset: number;
    now: number;
    instant?: number;
    forecastHours?: number;
    playing?: boolean;
    onchange: (hours: number) => void;
  } = $props();
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    hourCycle: 'h23',
  });
  const selectedDate = $derived(instant === undefined ? '' : dateFormat.format(instant) + ' UTC');
  const period = $derived(offset < 0 ? 'History' : 'Forecast');
  const hourCount = $derived(Math.abs(offset));
  const accessibleTime = $derived(
    offset === 0 ? 'Now' :
      period + ', ' + hourCount + (hourCount === 1 ? ' hour' : ' hours') +
      (offset < 0 ? ' ago, ' : ' ahead, ') + selectedDate,
  );
  const hourMs = 3600000;
  const dayMs = 24 * hourMs;
  const endHour = $derived(forecastHours);
  const longRange = $derived(endHour > 84);
  const duration = $derived((24 + endHour) * hourMs);
  const playbackPaces = [
    { label: 'Standard', delay: 900 },
    { label: '48 h in 12 s', delay: 750 },
    { label: '48 h in 24 s', delay: 1500 },
    { label: '48 h in 48 s', delay: 3000 },
  ];
  const playbackKey = 'paloma-timeline-pace';
  let playbackDelay = $state(playbackPaces[0].delay);
  onMount(() => {
    try {
      const saved = Number(localStorage.getItem(playbackKey));
      if (playbackPaces.some(pace => pace.delay === saved)) playbackDelay = saved;
    } catch {}
  });
  const dayFormat = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', timeZone: 'UTC',
  });
  const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
  // Use the same reference instant as the cursor while inspecting a frame.
  const start = $derived((instant === undefined ? now : instant - offset * hourMs) - dayMs);
  const hourTicks = $derived.by(() => {
    const interval = (longRange ? 24 : 6) * hourMs;
    const ticks = [];
    for (let time = Math.ceil(start / interval) * interval; time < start + duration; time += interval) {
      const percent = 100 * (time - start) / duration;
      // Allow room at both ends for the centered two-digit labels.
      if (percent >= 2 && percent <= 98) {
        ticks.push({ percent, label: String(new Date(time).getUTCHours()).padStart(2, '0') });
      }
    }
    return ticks;
  });
  const days = $derived.by(() => {
    const end = start + duration;
    const segments = [];
    for (let day = Math.floor(start / dayMs) * dayMs; day < end; day += dayMs) {
      const span = Math.min(end, day + dayMs) - Math.max(start, day);
      const format = longRange ? weekdayFormat : dayFormat;
      segments.push({ day, duration: span, label: span >= (longRange ? 18 : 8) * hourMs ? format.format(day) : '' });
    }
    return segments;
  });
  let slider: HTMLInputElement;
  let drag: { hour: number; time: number; precise: boolean } | undefined;

  function scrubInput(input: HTMLInputElement, time: number) {
    const rawHour = input.valueAsNumber;
    let hour = rawHour;
    if (drag) {
      const distance = Math.abs(rawHour - drag.hour);
      if (distance) {
        // A deliberate drag takes at least 90 ms to travel one timeline hour.
        drag.precise = time - drag.time >= 90 * distance;
        drag.hour = rawHour;
        drag.time = time;
      }
      if (!drag.precise) {
        const step = longRange && rawHour > 48 ? 6 : 3;
        hour = Math.min(endHour, Math.round(rawHour / step) * step);
      }
      input.valueAsNumber = hour;
    }
    if (hour !== offset) selectHour(hour);
  }

  function endDrag() {
    drag = undefined;
  }

  function selectHour(hours: number) {
    playing = false;
    onchange(Math.max(-24, Math.min(endHour, hours)));
  }

  $effect(() => {

    if (offset > endHour) selectHour(endHour);
  });

  $effect(() => {
    if (!playing) return;
    const hours = offset;
    const end = endHour;
    const t = setTimeout(() => {
      const next =
        hours < 0
          ? Math.min(0, hours + 1)
          : hours >= end
            ? 0
            : Math.min(end, hours + (longRange && hours >= 48 ? 6 : 3));
      if (hours < 0 && next === 0) playing = false;
      onchange(next);
    }, playbackDelay);
    return () => clearTimeout(t);
  });
</script>

<svelte:window onpointerup={endDrag} onpointercancel={endDrag} />

<section class="time-axis" aria-label="Weather and history timeline">
  <div class="rail" style:--now={2400 / (24 + endHour) + '%'}>
  <label>
    <span class="cursor" class:recorded={offset < 0}>
    {offset === 0 ? 'Viewing time · Now' : period + ' · ' + (offset > 0 ? '+' : '') + offset + ' h'}
    {#if instant !== undefined}
      <time datetime={new Date(instant).toISOString()}>
        {selectedDate}
      </time>
    {/if}
    </span>
    <input
      bind:this={slider}
      aria-label="Viewing time"
      aria-valuetext={accessibleTime}
      type="range"
      min="-24"
      max={endHour}
      step="1"
      value={offset}
      onpointerdown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        playing = false;
        drag = { hour: offset, time: event.timeStamp, precise: false };
      }}
      onlostpointercapture={endDrag}
      onblur={endDrag}
      onkeydown={endDrag}
      oninput={(event) => scrubInput(event.currentTarget, event.timeStamp)}
    />
  </label>
  <div class="axis-scale">
    <span>−24 h</span><span style:left={2400 / (24 + endHour) + '%'}>Now</span><span>+{endHour} h</span>
  </div>
  <div class="axis-hours" role="group" aria-label="Timeline hours in UTC">
    {#each hourTicks as tick}
      <span style:left={tick.percent + '%'}>{tick.label}</span>
    {/each}
  </div>
  <div class="axis-days" role="group" aria-label="Timeline dates in UTC">
    {#each days as segment (segment.day)}
      <span style:flex-grow={segment.duration / dayMs}>{segment.label}</span>
    {/each}
  </div>
  </div>
  <button class="play" aria-label={playing ? 'Pause' : 'Play'} onclick={() => (playing = !playing)}>
    {#if playing}<Pause size={18} fill="currentColor"/>{:else}<Play size={18} fill="currentColor"/>{/if}
  </button>
  <div class="plan-actions">
    <select aria-label="Timeline playback pace" value={playbackDelay} onchange={event => {
      playbackDelay = Number(event.currentTarget.value);
      try { localStorage.setItem(playbackKey, String(playbackDelay)); } catch {}
    }}>
      {#each playbackPaces as pace (pace.delay)}
        <option value={pace.delay}>{pace.label}</option>
      {/each}
    </select>
    {#each [-6, 6, 24] as jump}
      <button
        disabled={jump < 0 ? offset === -24 : offset === endHour}
        onclick={() => selectHour(offset + jump)}
      >
        {jump > 0 ? '+' : '−'}{Math.abs(jump)} h
      </button>
    {/each}
    <button disabled={offset === 48} onclick={() => selectHour(48)} title="Jump to 48 hours from now">48 h</button>
    {#if offset !== 0}<button class="now" aria-label="Back to now"
        onclick={() => {
          selectHour(0);
          slider.focus();
        }}
      >
        <RotateCcw size={15}/> <span><span class="back">Back to&nbsp;</span>now</span>
      </button>{/if}
  </div>
</section>

<style>
  .time-axis {
    display:grid;grid-template-columns:44px minmax(0,1fr) minmax(424px,32%);
    align-items:center;gap:16px;padding:10px 16px;background:#101e24;color:#d6e4e5;
    border-block:1px solid #35454b;
  }
  .rail {grid-column:2;min-width:0}
  .time-axis .play {grid-row:1;grid-column:1;border:0;border-radius:50%;background:#f7fbfb;color:#102229;display:grid;place-items:center;width:44px;height:44px}
  .time-axis label {display:block;color:inherit;margin:0}
  .cursor {display:flex;align-items:center;gap:10px;flex-wrap:wrap;font:600 12px var(--font-mono);color:#71e0ca}
  .recorded {color:#f5ba61}
  .cursor time {font-size:11px;color:#d7e3e2}
  .time-axis input[type=range] {display:block;appearance:none;min-height:34px;margin:0;background:transparent;border:none;cursor:ew-resize;touch-action:none}
  input::-webkit-slider-runnable-track {height:7px;background:linear-gradient(to right,#887044 var(--now),#34786f var(--now));border-radius:6px}
  input::-webkit-slider-thumb {appearance:none;background:white;width:18px;height:18px;border-radius:50%;margin-top:-6px;box-shadow:0 0 8px #7fffea73}
  input::-moz-range-track {height:7px;background:linear-gradient(to right,#887044 var(--now),#34786f var(--now))}
  .axis-scale,.axis-days {margin-bottom:2px;font-size:11px}
  .axis-scale span:nth-child(2) {color:#71e0ca}
  .axis-hours {color:#adc0c7;height:17px;font-size:10px}
  .plan-actions {
    display:grid;
    grid-template-columns:minmax(94px, 1.9fr) repeat(4,minmax(46px,1fr)) 116px;
    gap:5px;
  }
  .time-axis .plan-actions :is(select,button) {border:1px solid #42555d;border-radius:8px;background:#1a2c33;color:inherit;min-height:44px;min-width:0;padding:0 4px;font-size:12px;white-space:nowrap}
  .time-axis .plan-actions .now {color:#72e2cc;border-color:#3b9787;display:flex;align-items:center;justify-content:center;gap:5px}
  .time-axis button:disabled {opacity:.45}
  @media(min-width:851px) and (max-width:1199px) {
    .time-axis {grid-template-columns:44px minmax(0,1fr) 252px}
    .plan-actions {grid-template-columns:repeat(4,1fr)}
    .plan-actions select {grid-area:1 / 1 / 2 / 3}
    .plan-actions button {grid-row:2}
    .plan-actions .now {grid-area:1 / 3 / 2 / 5}
  }
  @media(max-width:850px) {
    .time-axis {grid-template-columns:44px minmax(0,1fr);padding:6px 10px;gap:5px 12px}
    .plan-actions {grid-column:1/-1}
    .axis-days {margin-bottom:0}
    .cursor {gap:4px;font-size:11px}
    .cursor time {font-size:10px}
    .axis-hours {display:none}
  }
  @media(max-width:460px) {
    .plan-actions {grid-template-columns:84px repeat(4,1fr) 62px;gap:3px}
    .back {display:none}
    .now span {text-transform:capitalize}
    .time-axis .plan-actions :is(select,button){padding:0 2px}
  }
  @media(max-width:360px) {
    .plan-actions {grid-template-columns:80px repeat(4,1fr) 42px}
    .now span {display:none}
    .time-axis .plan-actions button {font-size:11px}
  }
</style>
