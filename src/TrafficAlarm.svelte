<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { playTrafficTone } from './alarm-sound';
  import type { BrowserAudio } from './browser-audio.svelte';
  import { formatTrafficDistance, type TrafficContact } from './traffic';
  import { TrafficIncidents, type TrafficIncident } from './traffic-incidents';
  import type { TrafficLogEvent } from './traffic-log';

  let {
    muted,
    contacts,
    vessel,
    now,
    anchorCritical,
    audio,
    basis,
    oninspect,
    onlog,
  }: {
    muted: boolean;
    contacts: TrafficContact[];
    vessel: string;
    now: number;
    anchorCritical: boolean;
    audio: BrowserAudio;
    basis: TrafficIncident['basis'];
    oninspect: (id: string) => void;
    onlog: (event: TrafficLogEvent) => void;
  } = $props();

  const tracker = new TrafficIncidents((event) => untrack(() => onlog(event)));
  let incidents = $state.raw<TrafficIncident[]>([]);
  $effect(() => {
    incidents = tracker.update(contacts, vessel, basis, now);
  });
  const pending = $derived(
    incidents.find(
      (item) => item.state === 'danger' && (item.silencedUntil ?? 0) <= now,
    ),
  );
  const incident = $derived(pending ?? incidents[0]);
  const audibleId = $derived(pending?.id);
  const silenced = $derived(
    incident?.silencedUntil !== undefined && now < incident.silencedUntil,
  );
  const canInspect = $derived(
    contacts.some((contact) => contact.target.id === incident?.id),
  );
  const status = $derived(
    incident?.state === 'danger'
      ? 'AIS danger'
      : incident?.state === 'cleared'
        ? 'AIS danger cleared'
        : 'AIS assessment unavailable',
  );
  const approach = $derived(
    incident?.basis === 'range'
      ? `${formatTrafficDistance(incident?.range)} range`
      : `CPA ${formatTrafficDistance(incident?.cpa)}${incident?.seconds === undefined ? '' : incident.seconds < 60 ? ' in <1 min' : ` in ${Math.round(incident.seconds / 60)} min`}`,
  );
  $effect(() => {
    const context = audio.context;
    if (muted || !context || !audio.running || anchorCritical || !audibleId) return;
    let stop = playTrafficTone(context);
    const repeat = setInterval(() => {
      stop();
      stop = playTrafficTone(context);
    }, 30_000);
    return () => {
      clearInterval(repeat);
      stop();
    };
  });
  onDestroy(() => audio.disable());
</script>

<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === 'visible' && !audio.running)
      void audio.resume();
  }}
/>

{#if incident && !anchorCritical && !muted}
  <section
    class="traffic-alarm tight:grid! tight:grid-cols-[minmax(0,1fr)_auto_auto]! tight:gap-x-1.5! tight:gap-y-0! tight:py-0!"
    data-state={incident.state}
    aria-label="AIS advisory"
  >
    <div class="incident tight:relative tight:items-start! tight:gap-x-1! tight:text-[13px] tight:[&_strong]:text-[11px]! tight:py-1!" role="alert">
      <strong>{status}</strong>
      {#if canInspect}
        <button class="inspect-incident tight:min-h-0! tight:after:absolute tight:after:inset-0" onclick={() => oninspect(incident.id)}>
          {incident.name}
        </button>
      {:else}<span>{incident.name}</span>{/if}
      {#if incident.state === 'danger'}<span class="approach tight:basis-full tight:text-[12px]!">{approach}</span>{/if}
    </div>
    {#if incidents.length > 1}<span class="other-incidents tight:col-start-2">+{incidents.length - 1}</span>{/if}
    <button
      class="tight:col-start-3 tight:text-[12px]! tight:max-w-[90px] tight:leading-tight!"
      type="button"
      disabled={silenced}
      onclick={() => (incidents = tracker.acknowledge(incident.id, now))}
    >
      {silenced ? 'Acknowledged' : 'Acknowledge AIS'}
    </button>
  </section>
{/if}

<style>
  .traffic-alarm {
    display: flex;
    align-items: center;
    gap: 6px 12px;
    flex-wrap: wrap;
    padding: 4px clamp(8px, 2vw, 18px);
    border-block: 2px solid #b46722;
    color: #ffeac9;
    background: #3c2a18;
  }
  .traffic-alarm[data-state='danger'] {
    border-color: #f4776a;
    background: #54251f;
    color: #fff1ef;
  }
  .incident {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0 8px;
    min-width: 0;
  }
  .incident strong {
    font-size: 0.82rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .approach,
  .other-incidents {
    font:
      600 0.79rem ui-monospace,
      monospace;
  }
  button {
    min-height: 44px;
    border-radius: 5px;
    padding: 0 8px;
    color: inherit;
    font: inherit;
  }
  .inspect-incident {
    border: 0;
    padding: 0;
    background: transparent;
    text-decoration: underline;
    overflow-wrap: anywhere;
  }
  .traffic-alarm > button {
    margin-left: auto;
    border: 1px solid currentColor;
    background: #ffffff16;
  }
  .traffic-alarm > button:disabled {
    opacity: 0.75;
  }
</style>
