<script lang="ts">
  let {
    offset,
    onchange,
  }: { offset: number; onchange: (hours: number) => void } = $props();
  let playing = $state(false);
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
      if (next === 0) playing = false;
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
      oninput={(event) => {
        playing = false;
        onchange(event.currentTarget.valueAsNumber);
      }}
    />
  </label>
  <div class="axis-scale">
    <span>−24 h</span><span>Now</span><span>+48 h</span>
  </div>
  <div class="plan-actions">
    <button onclick={() => (playing = !playing)}>
      {playing ? 'Pause' : 'Play'}
    </button>
    <button
      onclick={() => {
        playing = false;
        onchange(0);
      }}
    >
      Back to now
    </button>
  </div>
</section>
