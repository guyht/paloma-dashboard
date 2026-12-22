<script lang="ts">
  import { WatchedTrafficLoss } from './watched-traffic-loss';
  import type { WatchedContact } from './watched-traffic';
  import type { Target } from './traffic';

  let {
    watched,
    targets,
    vessel,
    now,
    anchorCritical,
  }: {
    watched: WatchedContact[];
    targets: Target[];
    vessel: string;
    now: number;
    anchorCritical: boolean;
  } = $props();
  const tracker = new WatchedTrafficLoss();
  let alarms = $state.raw<ReturnType<WatchedTrafficLoss['update']>>([]);
  $effect(() => {
    alarms = tracker.update(watched, targets, vessel, now);
  });
  const alarm = $derived(alarms[0]);
</script>

{#if alarm && !anchorCritical}
  <section aria-label="Watched AIS advisory">
    <div role="alert">
      <strong>Watched contact lost</strong> <span>{alarm.name}</span>
    </div>
    <span class="age">
      Last reported {Math.floor((now - alarm.time) / 60_000)} min ago
    </span>
    {#if alarms.length > 1}<span class="age">+{alarms.length - 1}</span>{/if}
    <button onclick={() => (alarms = tracker.dismiss(alarm.id, now))}>
      Dismiss
    </button>
  </section>
{/if}

<style>
  section {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    padding: 3px clamp(8px, 2vw, 18px);
    border-bottom: 2px solid #c38a3d;
    background: #3c2a18;
    color: #ffeac9;
  }
  strong {
    margin-right: 4px;
    font-size: 0.81rem;
    text-transform: uppercase;
  }
  span {
    overflow-wrap: anywhere;
  }
  .age {
    font:
      600 0.79rem ui-monospace,
      monospace;
  }
  button {
    min-height: 44px;
    margin-left: auto;
    border: 1px solid currentColor;
    border-radius: 5px;
    padding: 0 9px;
    color: inherit;
    background: #ffffff16;
    font: inherit;
  }
</style>
