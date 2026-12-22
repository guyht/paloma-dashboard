<script lang="ts">
  import { Popover } from 'bits-ui';
  import WorkspaceMenu from './WorkspaceMenu.svelte';
  import { attachScrubbing, cursorUTC } from './timelineScrub';
  import { Play, Pause, RotateCcw, SlidersHorizontal } from '@lucide/svelte';
  import { onMount } from 'svelte';
  let {
    offset,
    now,
    instant,
    forecastHours = 48,
    continuous = false,
    buffering = false,
    playing = $bindable(false),
    onchange,
  }: {
    offset: number;
    now: number;
    instant?: number;
    forecastHours?: number;
    continuous?: boolean;
    buffering?: boolean;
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
  const cursor = $derived(cursorUTC(instant ?? now));
  const selectedDate = $derived(instant === undefined ? '' : dateFormat.format(instant) + ' UTC');
  const period = $derived(offset < 0 ? 'History' : 'Forecast');
  const hourCount = $derived(Number(Math.abs(offset).toFixed(2)));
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
  let reduced = $state(false);
  let hidden = $state(false);
  let playbackDelay = $state(playbackPaces[0].delay);
  onMount(() => {
    try {
      const saved = Number(localStorage.getItem(playbackKey));
      if (playbackPaces.some(pace => pace.delay === saved)) playbackDelay = saved;
    } catch {}
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { reduced = preference.matches; hidden = document.hidden; };
    update();
    preference.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    const detach = attachScrubbing(bar, slider, () => { playing = false; });
    return () => {
      preference.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
      detach();
    };
  });
  const dayFormat = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', timeZone: 'UTC',
  });
  const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
  // Use the same reference instant as the cursor while inspecting a frame.
  const start = $derived(Math.round(instant === undefined ? now : instant - offset * hourMs) - dayMs);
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
      segments.push({ day, date: new Date(day).getUTCDate(), duration: span, label: span >= (longRange ? 18 : 8) * hourMs ? format.format(day) : '' });
    }
    return segments;
  });
  let tools = $state(false);
  let bar: HTMLElement;
  let slider: HTMLInputElement;

  function selectHour(hours: number) {
    playing = false;
    onchange(Math.max(-24, Math.min(endHour, hours)));
  }

  $effect(() => {
    if (offset > endHour) selectHour(endHour);
    // Native step=1 rounds the thumb but leaves the application cursor alone.
    else if (!continuous && !Number.isInteger(offset)) selectHour(Math.round(offset));
  });

  $effect(() => {
    if (!playing || hidden || buffering) return;
    const end = endHour;
    const delay = playbackDelay;
    if (continuous && !reduced) {
      let previous = performance.now();
      let frame = requestAnimationFrame(advance);
      function advance(time: number) {
        const elapsed = Math.min(80, Math.max(0, time - previous));
        previous = time;
        const step = offset < 0 ? 1 : longRange && offset >= 48 ? 6 : 3;
        const next = offset >= end ? 0 :
          Math.min(offset < 0 ? 0 : end, offset + step * elapsed / delay);
        if (offset < 0 && next === 0) playing = false;
        onchange(next);
        if (playing) frame = requestAnimationFrame(advance);
      }
      return () => cancelAnimationFrame(frame);
    }
    const hours = offset;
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

<section bind:this={bar} class="time-axis" aria-label="Weather and history timeline">
  <button type="button" class="play" disabled={endHour===0 && offset===0} aria-label={playing ? 'Pause' : 'Play'} onclick={() => (playing = !playing)}>
    {#if playing}<Pause size={18} fill="currentColor"/>{:else}<Play size={18} fill="currentColor"/>{/if}
  </button>
  <div class="rail">
    <div class="cursor" class:past={offset < 0}>
      <strong>{offset === 0 ? 'Now' : (offset > 0 ? '+' : '−') + hourCount + 'h'}</strong>
      {#if instant === undefined}
        <span><span class="date">{cursor.day} </span>{cursor.clock}</span>
      {:else}
        <time datetime={cursor.iso} title={selectedDate}><span class="date">{cursor.day} </span>{cursor.clock}</time>
      {/if}
    </div>
    <div class="scale" style:--now={2400 / (24 + endHour) + '%'}>
      <div class="axis-hours" class:daily={longRange} role="group" aria-label="Timeline hours in UTC">
        {#each hourTicks as tick}
          <span style:left={tick.percent + '%'}>{tick.label}</span>
        {/each}
      </div>
      <div class="axis-days" role="group" aria-label="Timeline dates in UTC">
        {#each days as segment (segment.day)}
          <span style:flex-grow={segment.duration / dayMs}>
            {#if segment.label}<b data-day={segment.date}>{segment.label}</b>{/if}
          </span>
        {/each}
      </div>
      <input bind:this={slider} aria-label="Viewing time" aria-valuetext={accessibleTime}
        type="range" min="-24" max={endHour} step={continuous ? 'any' : 1} value={offset}
        oninput={event => selectHour(event.currentTarget.valueAsNumber)} />
    </div>
  </div>
  <!-- Keep the rail fixed while the cursor crosses Now. -->
  {#if offset !== 0}
    <button type="button" class="now" aria-label="Back to now" title="Back to now"
      onclick={() => { selectHour(0); slider.focus({ preventScroll: true }); }}>
      <RotateCcw size={16}/>Now
    </button>
  {:else}
    <span class="horizon" title={endHour ? 'Forecast horizon' : 'Recorded history'}>{endHour ? '+'+endHour+'h' : 'Past'}</span>
  {/if}
  <Popover.Root bind:open={tools}>
    <Popover.Trigger aria-label="Timeline options" title="Timeline options"
      class="grid size-11 place-items-center rounded-xl border-0 bg-white/10 text-inherit aria-expanded:bg-[#125f60]">
      <SlidersHorizontal size={19}/>
    </Popover.Trigger>
    <WorkspaceMenu title="Timeline options" closeLabel="Close playback settings" class="timeline-options">
        {#snippet leading()}<SlidersHorizontal size={19} class="text-(--mint)"/>{/snippet}
        <div class="space-y-2">
          <label class="flex items-center gap-2 pl-1 text-sm font-semibold">Playback pace
            <select class="min-h-11 min-w-0 flex-1 rounded-xl border-0 px-2 bg-(--tile) text-inherit text-base [.night_&]:scheme-dark"
              aria-label="Timeline playback pace" value={playbackDelay} onchange={event => {
                playbackDelay = Number(event.currentTarget.value);
                try { localStorage.setItem(playbackKey, String(playbackDelay)); } catch {}
              }}>
              {#each playbackPaces as pace (pace.delay)}
                <option value={pace.delay}>{pace.label}</option>
              {/each}
            </select>
          </label>
          <div role="group" aria-label="Jump to time"
            class="grid grid-cols-4 gap-1.5 [&_button]:min-h-11 [&_button]:rounded-xl [&_button]:border-0 [&_button]:bg-(--tile) [&_button]:text-inherit [&_button]:text-sm! [&_button]:font-semibold! [&_button]:px-1 [&_button:disabled]:opacity-45">
            {#each endHour ? [-6, 6, 24] : [-24,-6,-1,1] as jump}
              <button type="button" disabled={jump < 0 ? offset === -24 : offset === endHour}
                onclick={() => selectHour(offset + jump)}>{jump > 0 ? '+' : '−'}{Math.abs(jump)} h</button>
            {/each}
            {#if endHour>=48}<button type="button" disabled={offset === 48 || endHour < 48} onclick={() => selectHour(48)} title="Jump to 48 hours from now">48 h</button>{/if}
          </div>
        </div>
    </WorkspaceMenu>
  </Popover.Root>
</section>

<style>
  .time-axis {
    container: timeline / inline-size;
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 44px 44px;
    align-items: center;
    gap: 4px;
    inset: 0;
    width: 100%;
    height: 56px;
    margin: 0;
    padding: 0 6px;
    border-radius: 16px;
    background: var(--ink);
    color: #f3fbfc;
    box-shadow: var(--lift), inset 0 0 0 1px #ffffff24;
    user-select: none;
    touch-action: manipulation;
  }
  .play, .now {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: none;
  }
  .play { background: var(--mint); color: var(--ink); border-radius: 50%; }
  .now {
    align-content: center;
    gap: 2px;
    background: #79ebd21a;
    color: var(--mint);
    border-radius: 12px;
    font: 600 12px/1 var(--font-ui);
  }
  .horizon { text-align: center; font: 600 12px var(--font-num); color: #bdd6da; }
  .rail { position: relative; min-width: 0; }
  .cursor {
    position: absolute;
    inset: 1px 2px auto;
    display: flex;
    justify-content: space-between;
    white-space: nowrap;
    font: 600 12px/17px var(--font-num);
    pointer-events: none;
  }
  .cursor strong { color: var(--mint); }
  .cursor.past strong { color: #f5ba61; }
  .cursor time { font: inherit; }
  .cursor .date { margin-right: 0.45em; }
  .scale { position: relative; height: 54px; }
  /* Match the centre travel of the native 16px thumb. */
  .scale::before, .scale::after {
    content: '';
    position: absolute;
    inset: 24px 8px;
    border-radius: 4px;
    background: linear-gradient(to right, #b48748 var(--now), #3e948b var(--now));
  }
  .scale::after {
    inset-block: 21px;
    background: linear-gradient(to right, transparent calc(var(--now) - 1px), var(--mint) 0 calc(var(--now) + 1px), transparent 0);
  }
  .time-axis input[type=range] {
    position: absolute;
    inset: 0;
    z-index: 1;
    appearance: none;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    background: transparent;
    border: none;
    cursor: ew-resize;
    touch-action: none;
  }
  input:focus-visible { outline: 2px solid #f5ba61; outline-offset: -1px; }
  input::-webkit-slider-runnable-track { height: 16px; background: transparent; }
  input::-moz-range-track { height: 16px; background: transparent; }
  input::-webkit-slider-thumb {
    appearance: none; width: 16px; height: 16px; border-radius: 50%; background: white;
    box-shadow: 0 0 0 2px var(--ink);
  }
  input::-moz-range-thumb {
    width: 16px; height: 16px; border: none; border-radius: 50%; background: white;
    box-shadow: 0 0 0 2px var(--ink);
  }
  .axis-hours, .axis-days {
    position: absolute;
    inset-inline: 8px;
    margin: 0;
    color: #bdd6da;
    font: 500 11px/14px var(--font-num);
  }
  .axis-hours { top: 32px; height: 4px; font-size: 0; line-height: 0; }
  .axis-hours span::before { height: 4px; margin: 0 auto; }
  .axis-days { bottom: 1px; height: 14px; }
  .axis-days span { container: day / inline-size; overflow: hidden; }
  .axis-days span + span { border: 0; box-shadow: inset 1px 0 #ffffff38; }
  .axis-days b { font-weight: 500; }
  @container day (width < 44px) {
    .axis-days b { font-size: 0; }
    .axis-days b::after { content: attr(data-day); font-size: 11px; }
  }
  @container day (width < 14px) {
    .axis-days b::after { content: none; }
  }
  @container timeline (width < 306px) {
    .cursor { font-size: 11px; inset-inline: 0; }
  }
  @container timeline (width < 326px) {
    .date { display: none; }
  }
  @container timeline (width < 240px) {
    .scale, input {height:44px}
    .scale::before, .scale::after {inset-block:19px}
    .axis-days, .axis-hours, .cursor strong {display:none}
    .cursor {justify-content:center;top:0}
  }
  @container timeline (min-width: 600px) {
    .rail { display: grid; grid-template-columns: 132px minmax(0, 1fr); align-items: center; }
    .cursor { position: static; display: grid; justify-content: center; gap: 3px; }
    .cursor strong { font-size: 15px; }
    .axis-hours:not(.daily) { top: 0; height: 21px; font-size: 11px; line-height: 15px; }
    .axis-hours:not(.daily) span::before { display: none; }
    .axis-hours:not(.daily) span::after { content: ''; display: block; width: 1px; height: 5px; background: currentColor; margin: 1px auto; }
  }
</style>