<script lang="ts">
  import { loadStrikes, strikeWindowMs, type Strike } from './lightning';
  import { recentFrame, type ObservationLayer } from './observations';
  import { weatherTime } from './weather';
  import type { Point } from './traffic';
  let {
    layer,
    enabled,
    onchange,
    now,
    instant,
    onpoints,
  }: {
    layer?: ObservationLayer;
    enabled: boolean;
    onchange: (enabled: boolean) => void;
    now: number;
    instant?: number;
    onpoints: (points: Point[]) => void;
  } = $props();
  const frame = $derived(
    instant === undefined || instant <= now
      ? recentFrame(layer, instant ?? now, strikeWindowMs)
      : undefined,
  );
  let status = $state('');
  let observations = $state.raw<Strike[]>([]);
  let replayTime = $state<number>();
  $effect(() => {
    const visible =
      replayTime === undefined
        ? observations
        : observations.filter((strike) => strike.time <= replayTime!);
    onpoints(visible.map((strike) => strike.position));
    return () => onpoints([]);
  });
  $effect(() => {
    if (replayTime === undefined || !frame) return;
    const cursor = replayTime,
      end = frame.valid;
    const timer = setTimeout(() => {
      replayTime = cursor >= end ? undefined : Math.min(cursor + 60_000, end);
    }, 600);
    return () => clearTimeout(timer);
  });
  $effect(() => {
    observations = [];
    replayTime = undefined;
    status = '';
    if (!enabled || !layer || !frame) return;
    const controller = new AbortController();
    status = 'Loading strike observations';
    loadStrikes(
      layer,
      frame,
      AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    )
      .then((points) => {
        if (controller.signal.aborted) return;
        observations = points;
        status = points.length
          ? points.length +
            (points.length === 1 ? ' reported strike' : ' reported strikes')
          : 'No strikes reported in this frame';
      })
      .catch(() => {
        if (!controller.signal.aborted)
          status = 'Strike observations unavailable';
      });
    return () => {
      controller.abort();
    };
  });
</script>

<label>
  <input
    type="checkbox"
    checked={enabled}
    disabled={!layer}
    onchange={(e) => onchange(e.currentTarget.checked)}
  /> <span class="strike-key" aria-hidden="true"></span> Observed lightning
</label>
{#if !layer}<small>No lightning feed configured</small>
{:else if enabled}<p role="status">
    {instant !== undefined && instant > now
      ? 'No lightning observations for a future time'
      : !frame
        ? instant === undefined ? 'No recent strike observations' : 'No strike report for this time'
        : status}
  </p>
  {#if frame}<small>
      15 min ending {weatherTime(frame.valid)}
    </small>{/if}
  {#if frame && observations.length}
    <button
      onclick={() =>
        (replayTime =
          replayTime === undefined ? frame.valid - strikeWindowMs : undefined)}
    >
      {replayTime === undefined ? 'Replay strikes' : 'Stop replay'}
    </button>
    {#if replayTime !== undefined}<small>
        Strike replay · {weatherTime(replayTime)}
      </small>{/if}
  {/if}
{/if}

<style>
  .strike-key {
    display: inline-block;
    border: 2px solid #52361d;
    border-radius: 50%;
    width: 10px;
    height: 10px;
    background: #ffca4b;
  }
</style>
