<script lang="ts">
  let {
    offset,
    instant,
    onchange,
  }: { offset: number; instant?: number; onchange: (hours: number) => void } =
    $props();
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    hourCycle: 'h23',
  });
  let playing = $state(false);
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
    }, 900);
    return () => clearTimeout(t);
  });
</script>

<section class="time-axis" aria-label="Weather and history timeline">
  <label>
    Viewing time {offset === 0
      ? '· Now'
      : (offset > 0 ? '+' : '') + offset + ' h'}
    {#if instant !== undefined}
      <time datetime={new Date(instant).toISOString()}>
        {dateFormat.format(instant)} UTC
      </time>
    {/if}
    <input
      aria-label="Viewing time"
      aria-valuetext={offset === 0
        ? 'Now'
        : Math.abs(offset) + (offset < 0 ? ' hours ago' : ' hours ahead')}
      type="range"
      min="-24"
      max="48"
      step="1"
      value={offset}
      oninput={(event) => selectHour(event.currentTarget.valueAsNumber)}
    />
  </label>
  <div class="axis-scale">
    <span>−24 h</span><span>Now</span><span>+48 h</span>
  </div>
  <div class="plan-actions">
    <button onclick={() => (playing = !playing)}>
      {playing ? 'Pause' : 'Play'}
    </button>
    {#each [-6, 6, 24] as jump}
      <button
        disabled={jump < 0 ? offset === -24 : offset === 48}
        onclick={() => selectHour(offset + jump)}
      >
        {jump > 0 ? '+' : '−'}{Math.abs(jump)} h
      </button>
    {/each}
    {#if offset !== 0}<button onclick={() => selectHour(0)}>
        Back to now
      </button>{/if}
  </div>
</section>
