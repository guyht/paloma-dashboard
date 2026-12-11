<script lang="ts">
  import { formatTrafficDistance } from './traffic';
  import type { TrafficLogEntry } from './traffic-log';
  let {
    entries,
    sessionOnly,
  }: { entries: TrafficLogEntry[]; sessionOnly: boolean } = $props();
  const utc = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
</script>

{#if entries.length}
  <details>
    <summary>Recent AIS alerts <span>{entries.length}</span></summary>
    {#if sessionOnly}<p role="status">
        Session only · local storage unavailable
      </p>{/if}
    <ol aria-label="Recent AIS alerts">
      {#each entries as entry (entry.key)}
        <li>
          <strong>{entry.name}</strong>
          <time datetime={new Date(entry.startedAt).toISOString()}>
            {utc.format(entry.startedAt)}
          </time>
          <span>
            {entry.basis === 'range'
              ? `${formatTrafficDistance(entry.range)} range`
              : `CPA ${formatTrafficDistance(entry.cpa)}${entry.seconds === undefined ? '' : ` · ${Math.round(entry.seconds / 60)} min`}`}
          </span>
          <span>
            {entry.acknowledgedAt === undefined
              ? 'Unacknowledged'
              : `Acknowledged ${utc.format(entry.acknowledgedAt)}`}
          </span>
        </li>
      {/each}
    </ol>
  </details>
{/if}

<style>
  details {
    margin: 8px 0;
    border-block: 1px solid #78939860;
  }
  summary {
    min-height: 44px;
    padding: 11px 0;
    cursor: pointer;
    font-weight: 650;
  }
  summary span {
    float: right;
  }
  ol {
    display: grid;
    gap: 6px;
    padding: 0;
    margin: 0 0 8px;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 3px 8px;
    padding-block: 4px;
    border-bottom: 1px solid #78939860;
  }
  li span,
  time {
    font-size: 0.78rem;
  }
  li span:last-child {
    text-align: right;
  }
</style>
