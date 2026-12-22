<script lang="ts">
  import { untrack } from 'svelte';
  import { Play, Pause, History, CloudSun } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import { historyMinutes, liveEnd } from './glm';
  import { weatherTime } from './weather';
  let {
    session,
    now,
    lightning = false,
    close,
  }: {
    session: ChartSession;
    now: number;
    lightning?: boolean;
    close: () => void;
  } = $props();
  const name = $derived(lightning ? 'Lightning' : 'Radar');
  const times = $derived(session.scans.map((s) => s.time));
  const last = $derived(lightning ? historyMinutes : times.length - 1);
  const anchor = $derived(Math.floor(liveEnd(now) / 60000) * 60000);
  const selected = $derived(session.lightningCursor ?? liveEnd(now));
  const index = $derived(
    lightning ? Math.max(0, last - Math.ceil((anchor - selected) / 60000)) : session.scanIndex,
  );
  const atLive = $derived(session.lightningCursor === undefined);
  const label = $derived(
    lightning
      ? (atLive ? 'Live' : last - index + 'm ago') +
          ' · ' +
          new Date(selected).toISOString().slice(11, 16) +
          ' UTC'
      : index < 0
        ? 'Scan expired'
        : (index === last ? 'Latest' : 'Past scan') +
          ' · ' +
          Math.max(0, Math.floor((now - times[index]) / 60000)) +
          ' min ago',
  );
  let playing = $state(false);
  function seek(i: number, play = false) {
    playing = play && (!lightning || i < last);
    if (lightning) session.lightningCursor = i === last ? undefined : anchor - (last - i) * 60000;
    else session.scanIndex = i;
  }
  function toggle() {
    if (lightning && !playing && atLive) seek(last - 15, true);
    else playing = !playing;
  }
  $effect(() => {
    if (!playing || last < 1 || index < 0) return;
    if (lightning) {
      if (!session.flashes.active || session.flashes.pending || session.flashes.end !== selected) return;
      untrack(() => session.flashes.prefetch(Math.min(liveEnd(now), selected + 60000)));
    }
    const next = (index + 1) % (last + 1);
    const timer = setTimeout(() => seek(next, true), next === 0 ? 1300 : 700);
    return () => clearTimeout(timer);
  });
</script>

<section
  class="time-axis radar-axis flex! items-center gap-1 p-1! bg-(--ink)! text-white! [&_button]:size-11! [&_button]:rounded-xl! [&_button]:text-white! [&_button]:bg-white/10! [&_button]:border-0! [&_button]:grid! [&_button]:place-items-center! [&_button:disabled]:opacity-50"
  aria-label={name + ' history'}
>
  <button
    aria-label={(playing ? 'Pause ' : 'Play ') + name.toLowerCase()}
    disabled={last < 1}
    onclick={toggle}
  >
    {#if playing}<Pause size={19} />{:else}<Play size={19} />{/if}
  </button>
  <div class="relative flex-1 min-w-0 h-11">
    <span
      class="absolute inset-x-0 top-0 text-xs font-semibold truncate pointer-events-none"
      class:text-center={lightning}
    >
      {label}
    </span>
    {#if lightning}<span
        class="absolute left-0 top-0 text-xs text-white/65 pointer-events-none max-[359px]:hidden"
      >
        −2h
      </span>{/if}
    <input
      class="absolute inset-0 m-0! h-11! w-full! pt-3! bg-transparent! accent-(--mint) border-0!"
      type="range"
      min="0"
      max={last}
      value={Math.max(0, index)}
      disabled={last < 1}
      aria-label={name + ' scan'}
      aria-valuetext={lightning ? label : (weatherTime(times[index]) ?? 'Expired')}
      onpointerdown={() => (playing = false)}
      oninput={(e) => seek(e.currentTarget.valueAsNumber)}
    />
  </div>
  {#if lightning}
    <button
      aria-label="Live"
      aria-pressed={atLive}
      class="text-xs! font-bold! aria-pressed:text-(--mint)!"
      onclick={() => seek(last)}
    >
      Live
    </button>
  {:else}
    <button
      title="Latest"
      aria-label="Latest"
      disabled={index === last && !playing}
      onclick={() => seek(last)}
    >
      <History size={19} />
    </button>
  {/if}
  <button title="Return to forecast" aria-label="Forecast" onclick={close}>
    <CloudSun size={20} />
  </button>
</section>
