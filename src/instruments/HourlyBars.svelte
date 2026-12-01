<script lang="ts">
  import { range, type Hour, type HistoryKind } from './readings';
  let { kind, history }: { kind: HistoryKind; history: Hour[] } = $props();
  let gust = $derived(kind === 'gust'), height = $derived(gust ? 78 : 56);
  let clientWidth = $state(0), clientHeight = $state(0);
  let width = $derived(clientHeight && clientWidth ? Math.max(140, Math.round(clientWidth * height / clientHeight)) : 240);
  let scale = $derived(range(kind, history)), slot = $derived((width - 32) / (gust ? 12 : 24));
  let yTop = $derived(gust ? 20 : 4), yBottom = $derived(yTop + 38);
</script>

<svg id={gust ? 'gustChart' : 'socChart'} bind:clientWidth bind:clientHeight viewBox="0 0 {width} {height}" style={gust ? 'width:100%;height:64px' : 'width:100%;height:42px;margin-top:2px'}>
  {#if scale}
    <line x1="30" x2={width - 2} y1={yTop} y2={yTop} stroke="var(--grid)" stroke-dasharray="3 4"/>
    <line x1="30" x2={width - 2} y1={yBottom} y2={yBottom} stroke="var(--grid)"/>
    <text x="1" y={yTop + 3} class="ctxt">{scale.top}</text>
    <text x="1" y={yTop + 12} class="ctxt">{gust ? 'KN' : '%'}</text>
    <text x="1" y={yBottom + 2} class="ctxt">{scale.bottom}</text>
    {#each history as row, i (row.hour)}
      {@const x = 30 + (i + .5) * slot}
      {@const barWidth = gust ? Math.min(12, slot * .62) : slot - 2}
      {@const hour = new Date(row.hour * 3600000).getHours()}
      {#if row.value !== null && (!gust || row.value > 0)}
        {@const barHeight = Math.max(2, Math.min(38, 38 * (row.value - scale.bottom) / (scale.top - scale.bottom)))}
        <rect x={x - barWidth / 2} y={yBottom - barHeight} width={barWidth} height={barHeight} rx="1"
          fill={gust ? 'var(--am)' : row.value < 20 ? 'var(--red)' : row.value < 40 ? 'var(--am)' : 'var(--cy)'} opacity={i === history.length - 1 ? 1 : .6}/>
      {/if}
      {#if row.bearing !== null}
        <path d="M0 -5 L3.6 4 L0 2 L-3.6 4 Z" fill="var(--cy)" transform="translate({x} 9) rotate({Math.round(row.bearing)})"/>
      {/if}
      {#if hour % (gust ? 3 : 6) === 0}
        <text x={Math.min(x, width - 12)} y={gust ? 74 : 53} text-anchor="middle" class="ctxt">{hour % 12 || 12}{hour < 12 ? 'AM' : 'PM'}</text>
      {/if}
    {/each}
  {/if}
</svg>
