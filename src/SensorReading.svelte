<script lang="ts">
  import { coordinates } from './telemetry';
  import { equipmentSession, prettyValue, type Sensor } from './systems';
  let { sensor, now, label }: { sensor: Sensor; now: number; label?: string } =
    $props();
  const position = $derived(
    sensor.path === 'navigation.position'
      ? coordinates(sensor.value)
      : undefined,
  );
  const session = $derived(equipmentSession(sensor));
  const structured = $derived(
    sensor.value !== null && typeof sensor.value === 'object',
  );
  const age = $derived(Math.floor((now - sensor.time) / 1000));
</script>

<article class="instrument-group">
  <h3>{label ?? sensor.path.split('.').join(' / ')}</h3>
  {#if position}
    <b>
      {position[1].toFixed(5)}° latitude · {position[0].toFixed(5)}° longitude
    </b>
  {:else if sensor.path === 'navigation.position'}
    <b>Position unavailable</b>
  {:else if sensor.path.startsWith('notifications.')}
    <b>{(sensor.value as { message?: string } | null)?.message ?? '—'}</b>
  {:else if session}
    <b>{session}</b>
  {:else if !structured}
    <b>{prettyValue(sensor.value, sensor.unit)}</b>
  {/if}
  {#if structured}
    <details>
      <summary>Reported fields</summary>
      <pre>{JSON.stringify(sensor.value, null, 2)}</pre>
    </details>
  {/if}
  <small>
    {sensor.source ? sensor.source + ' · ' : ''}
    {Number.isFinite(age)
      ? age < 0
        ? 'Timestamp ahead of clock'
        : 'updated ' + age + ' s ago'
      : 'Update time unavailable'}
  </small>
</article>

<style>
  summary {
    cursor: pointer;
    padding: 0.5rem 0;
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.85rem;
  }
  h3,
  b,
  small {
    overflow-wrap: anywhere;
  }
</style>
