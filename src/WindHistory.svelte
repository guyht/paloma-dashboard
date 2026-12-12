<script lang="ts">
  import { windBins, loadWind } from './wind-history';
  import { formatReading } from './telemetry';
  import type { NumericRow } from './numeric-history';
  let { vessel }: { vessel: string } = $props();
  let relative = $state(false),
    hours = $state(2),
    selected = $state(11);
  let rows = $state.raw<NumericRow[]>([]),
    end = $state(Date.now());
  const clock = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  $effect(() => {
    const id = vessel;
    rows = [];
    if (!id) return;
    const abort = new AbortController();
    async function refresh() {
      const now = Date.now();
      const data = await loadWind(
        id,
        now,
        AbortSignal.any([abort.signal, AbortSignal.timeout(6500)]),
      );
      if (!abort.signal.aborted) {
        rows = data;
        end = now;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  });
  const bins = $derived(windBins(rows, end, relative).slice(-hours * 6));
  const maximum = $derived(Math.max(1, ...bins.map((bin) => bin.speed ?? 0)));
  function describe(bin: (typeof bins)[number]) {
    const time = clock.format(bin.start);
    if (bin.speed === undefined) return time + ' · No samples';
    const direction =
      bin.angle === undefined
        ? '—'
        : relative
          ? formatReading(bin.angle, '° relative')
          : formatReading(bin.angle, '°T') + '°T';
    return time + ' · ' + formatReading(bin.speed, 'kn') + ' kn · ' + direction;
  }
</script>

<div class="wind-history">
  <div class="settings">
    <button
      onclick={() => (relative = !relative)}
      title="Switch wind reference"
    >
      {relative ? 'Apparent' : 'True'} · 10 min
    </button>
    <button
      onclick={() => {
        hours = hours === 2 ? 1 : 2;
        selected = hours * 6 - 1;
      }}
      title="Switch time window"
    >
      {hours} h
    </button>
    <output>{describe(bins[selected])}</output>
  </div>
  <div
    class="columns"
    role="group"
    aria-label="Wind from · ten-minute averages"
  >
    {#each bins as bin, i}
      <button
        aria-label={describe(bin)}
        aria-pressed={selected === i}
        onpointerenter={() => (selected = i)}
        onclick={() => (selected = i)}
      >
        {#if bin.angle !== undefined}
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            aria-hidden="true"
            style:transform={'rotate(' + bin.angle + 'rad)'}
          >
            <path d="M8 1L14 15L8 11L2 15Z" fill="currentColor" />
          </svg>
        {/if}
        {#if bin.speed !== undefined}<i
            style:height={Math.max(2, (bin.speed / maximum) * 30) + 'px'}
          ></i>{:else}<span>·</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .wind-history {
    grid-column: 1/-1;
    border-top: 1px solid #86989b44;
    margin-top: 7px;
    padding-top: 4px;
  }
  .settings,
  .columns {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  button {
    padding: 0;
    background: none;
    color: inherit;
    border: none;
    font: inherit;
    cursor: pointer;
  }
  .settings {
    font: 11px var(--font-ui);
    flex-wrap: wrap;
  }
  .settings button {
    padding: 7px 5px;
    background: #68969020;
    border-radius: 5px;
  }
  output {
    margin-left: auto;
    font: 10px var(--font-mono);
  }
  .columns button {
    flex: 1;
    height: 52px;
    position: relative;
    border-radius: 4px;
    display: flex;
    justify-content: center;
    align-items: end;
  }
  .columns button:hover,
  .columns button[aria-pressed='true'] {
    background: #68b3af29;
  }
  svg {
    position: absolute;
    top: 3px;
  }
  i {
    width: 70%;
    background: #379d93;
    border-radius: 2px 2px 0 0;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .wind-history {
      order: -1;
      background: #142328;
      padding: 6px 10px;
      margin: 0;
    }
    :global(.readings:not(.sensors-open)) .wind-history {
      display: none;
    }
  }
</style>
