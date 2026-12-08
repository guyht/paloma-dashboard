<script lang="ts">
  /** 24 h sparkline. uPlot does the drawing; we pass it numbers. */
  import uPlot from 'uplot';
  import 'uplot/dist/uPlot.min.css';

  let { values = [], height = 34 }: { values?: (number | null)[]; height?: number } = $props();

  let host: HTMLDivElement;
  let chart: uPlot | null = null;

  function series(v: (number | null)[]): uPlot.AlignedData {
    const ys = v.map((n) => (n === null ? (NaN as number) : n));
    return [[...Array(ys.length).keys()].map((i) => i), ys];
  }

  $effect(() => {
    if (!host || values.length < 2) return;
    const opts: uPlot.Options = {
      width: host.clientWidth || 260,
      height,
      legend: { show: false },
      cursor: { show: false },
      scales: { x: { time: false } },
      axes: [{ show: false }, { show: false }],
      series: [{}, { stroke: '#0a9e96', width: 1.5, fill: 'rgba(10,158,150,.10)', spanGaps: true }]
    };
    if (!chart) chart = new uPlot(opts, series(values), host);
    else chart.setData(series(values));

    const ro = new ResizeObserver(() => chart?.setSize({ width: host.clientWidth, height }));
    ro.observe(host);
    return () => ro.disconnect();
  });

  $effect(() => () => { chart?.destroy(); chart = null; });
</script>

<div bind:this={host} class="w-full" style="height:{height}px" aria-hidden="true"></div>
