<script lang="ts">
  import { onMount } from 'svelte';
  import { vesselAlerts, type Sensor } from './systems';
  let {
    sensors,
    received,
    unavailable,
  }: { sensors: Sensor[]; received: number | null; unavailable: boolean } =
    $props();
  const alerts = $derived(vesselAlerts(sensors));
  const filters = [
    'All active',
    'Warnings and higher',
    'Alarms and emergencies',
  ] as const;
  type Filter = (typeof filters)[number];
  let filter = $state<Filter>('All active');
  function isFilter(value: string | null): value is Filter {
    return filters.some((option) => option === value);
  }
  onMount(() => {
    try {
      const saved = localStorage.getItem('paloma-vessel-alert-filter');
      if (isFilter(saved)) filter = saved;
    } catch {}
  });
  function choose(value: string) {
    if (!isFilter(value)) return;
    filter = value;
    try {
      localStorage.setItem('paloma-vessel-alert-filter', value);
    } catch {}
  }
  const visible = $derived(
    alerts.filter(
      (alert) =>
        filter === 'All active' ||
        alert.priority <= (filter === 'Warnings and higher' ? 2 : 1),
    ),
  );
  const clock = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
  });
</script>

<label>
  Show vessel alerts
  <select
    value={filter}
    onchange={(event) => choose(event.currentTarget.value)}
  >
    {#each filters as option}<option>{option}</option>{/each}
  </select>
</label>
{#if visible.length < alerts.length}
  <p>{visible.length} of {alerts.length} active alerts shown</p>
{/if}
{#if unavailable}
  <p role="status">
    Alert updates unavailable{received !== null
      ? ' · last checked ' + clock.format(received) + ' UTC'
      : ''}
  </p>
{:else if received === null}
  <p role="status">Checking vessel alerts…</p>
{:else if !alerts.length}
  <p role="status">No active alerts</p>
{/if}
{#each visible as alert (alert.path)}
  <article class="instrument-group" data-severity={alert.severity}>
    <strong>{alert.severity === 'warn' ? 'Warning' : alert.severity}</strong>
    <h3>{alert.message || alert.path.slice('notifications.'.length)}</h3>
    <small>{alert.path} {alert.source ? '· ' + alert.source : ''}</small>
    {#if Number.isFinite(alert.time)}<small>
        Updated {clock.format(alert.time)} UTC
      </small>{/if}
  </article>
{/each}

<style>
  article {
    border-inline-start: 3px solid #70858b;
    overflow-wrap: anywhere;
  }
  article[data-severity='warn'] {
    border-inline-start-color: #b27713;
  }
  article[data-severity='alarm'],
  article[data-severity='emergency'] {
    border-inline-start-color: #c94336;
  }
  strong {
    text-transform: uppercase;
    font-size: 0.8rem;
    letter-spacing: 0.04em;
  }
</style>
