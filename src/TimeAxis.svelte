<script lang="ts">
  import { onMount } from 'svelte';
  let {
    offset,
    now,
    instant,
    playing = $bindable(false),
    onchange,
  }: {
    offset: number;
    now: number;
    instant?: number;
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
  // Use the same reference instant as the cursor while inspecting a frame.
  const start = $derived((instant === undefined ? now : instant - offset * hourMs) - dayMs);
  const hourTicks = $derived.by(() => {
    const interval = 6 * hourMs;
    const duration = 3 * dayMs;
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
    const end = start + 3 * dayMs;
    const segments = [];
    for (let day = Math.floor(start / dayMs) * dayMs; day < end; day += dayMs) {
      const duration = Math.min(end, day + dayMs) - Math.max(start, day);
      segments.push({ day, duration, label: duration >= 8 * hourMs ? dayFormat.format(day) : '' });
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
      if (!drag.precise) hour = Math.round(rawHour / 3) * 3;
      input.valueAsNumber = hour;
    }
    if (hour !== offset) selectHour(hour);
  }

  function endDrag() {
    drag = undefined;
  }

  function selectHour(hours: number) {
    playing = false;
    onchange(Math.max(-24, Math.min(48, hours)));
  }

  $effect(() => {
    if (!playing) return;
    const hours = offset;
    const t = setTimeout(() => {
      const next =
        hours < 0
          ? Math.min(0, hours + 1)
          : hours >= 48
            ? 0
            : Math.min(48, hours + 3);
      if (hours < 0 && next === 0) playing = false;
      onchange(next);
    }, playbackDelay);
    return () => clearTimeout(t);
  });
</script>

<svelte:window onpointerup={endDrag} onpointercancel={endDrag} />

<section class="time-axis" aria-label="Weather and history timeline">
  <label>
    {offset === 0 ? 'Viewing time · Now' : period + ' · ' + (offset > 0 ? '+' : '') + offset + ' h'}
    {#if instant !== undefined}
      <time datetime={new Date(instant).toISOString()}>
        {selectedDate}
      </time>
    {/if}
    <input
      bind:this={slider}
      aria-label="Viewing time"
      aria-valuetext={accessibleTime}
      type="range"
      min="-24"
      max="48"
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
    <span>−24 h</span><span>Now</span><span>+48 h</span>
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
  <div class="plan-actions">
    <button onclick={() => (playing = !playing)}>
      {playing ? 'Pause' : 'Play'}
    </button>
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
        disabled={jump < 0 ? offset === -24 : offset === 48}
        onclick={() => selectHour(offset + jump)}
      >
        {jump > 0 ? '+' : '−'}{Math.abs(jump)} h
      </button>
    {/each}
    <button disabled={offset === 48} onclick={() => selectHour(48)}>48 h</button>
    {#if offset !== 0}<button
        onclick={() => {
          selectHour(0);
          slider.focus();
        }}
      >
        Back to now
      </button>{/if}
  </div>
</section>

<style>
  select {
    min-height: 44px;
    padding: 0 0.75rem;
    border: 1px solid #829397;
    border-radius: 6px;
    background: #142329;
    color: #e7f2ef;
  }
</style>
