<script lang="ts">
  import { energyNumber, type Average, type Energy } from './energy';
  let { reading }: { reading: Energy } = $props();
  const periods = [{ key: 'one', id: 'avgOne', label: 'Previous day' }, { key: 'seven', id: 'avgSeven', label: 'Previous 7 days' }] as const;
  const fields = [{ id: 'Day', value: 'dayKWh', coverage: 'dayCoverage' }, { id: 'Night', value: 'nightKWh', coverage: 'nightCoverage' }, { id: 'Total', value: 'totalKWh', coverage: 'coverage' }] as const;
  function coverage(avg: Average | undefined) {
    if (!avg) return 'No eligible history';
    if (avg.complete === false) return 'Previous day recorded · ' + Math.round(avg.coverage * 100) + '% coverage';
    return avg.days + (avg.days === 1 ? ' eligible day' : ' eligible days');
  }
</script>

<div class="lbl">AVERAGE CONSUMPTION <span class="sub">KWH / DAY</span></div>
<table class="consumption-table"><thead><tr><th>Period</th><th>Day</th><th>Night</th><th>Total</th></tr></thead><tbody>
  {#each periods as period}
    {@const avg = reading.analysis?.averages[period.key]}
    <tr><th>{period.label}</th>
      {#each fields as field}
        <td id={period.id + field.id} title={avg?.complete === false ? 'Recorded subtotal; gaps are excluded. ' + Math.round(avg[field.coverage] * 100) + '% coverage' : ''}>{energyNumber(avg?.[field.value])}</td>
      {/each}
    </tr>
  {/each}
</tbody></table>
<div class="sensor-note">Night 23:00–07:00 · <span id="avgOneCoverage">{coverage(reading.analysis?.averages.one)}</span> / <span id="avgSevenCoverage">{coverage(reading.analysis?.averages.seven)}</span></div>
