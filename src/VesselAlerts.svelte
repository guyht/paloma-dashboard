<script lang="ts">
  import { vesselAlerts, type Sensor } from './systems';
  let {
    sensors,
    received,
    unavailable,
  }: { sensors: Sensor[]; received: number | null; unavailable: boolean } =
    $props();
  const alerts = $derived(vesselAlerts(sensors));
  const clock = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
  });
</script>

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
{#each alerts as alert (alert.path)}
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
