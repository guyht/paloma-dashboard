<script lang="ts">
  /**
   * Recorded history for a pair of paths, drawn on one axis.
   *
   * History comes from the Signal K history provider only — nothing is
   * reconstructed locally, so a gap in the record is shown as a gap.
   */
  import uPlot from 'uplot';
  import 'uplot/dist/uPlot.min.css';
  import { historyUrl, parseHistory, align, type Series } from './history';

  let {
    paths = ['environment.wind.speedTrue', 'navigation.speedOverGround'] as string[],
    labels = [] as string[],
    title = 'History',
    transform,
    hours = 24,
    server = ''
  }: {
    paths?: string[];
    labels?: string[];
    title?: string;
    /** Convert raw Signal K units before drawing - kelvin to celsius, ratio to percent. */
    transform?: (value: number) => number | null;
    hours?: number;
    server?: string;
  } = $props();

  let host: HTMLDivElement;
  let chart: uPlot | null = null;
  const queue: number[] = [];
  let state = $state<'loading' | 'ready' | 'empty' | 'failed'>('loading');
  let series = $state<Series[]>([]);

  function draw() {
    if (!host || series.length < 1) return;
    const [a, b] = series;
    const rows = b ? align(a, b) : a.points.map((p) => ({ t: p.t, a: p.v, b: null }));
    const tx = (v: number | null) => {
      if (v === null) return NaN as number;
      if (!transform) return v;
      const converted = transform(v);
      return converted === null ? (NaN as number) : converted;
    };

    const data = [
      rows.map((r) => r.t / 1000),
      rows.map((r) => tx(r.a)),
      rows.map((r) => tx(r.b))
    ] as uPlot.AlignedData;

    const opts: uPlot.Options = {
      width: host.clientWidth || 320,
      height: 108,
      legend: { show: false },
      cursor: { show: false },
      scales: {
        x: { time: true },
        // Anchor the vertical range at zero and give it a little headroom; a
        // single spike otherwise compresses a day's trace into the baseline.
        y: { range: (_u, _min, max) => (max > 0 ? [0, max * 1.15] : [-1, 1]) }
      },
      axes: [
        { stroke: '#69738a', grid: { stroke: 'rgba(0,0,0,.06)' }, ticks: { show: false } },
        {
          stroke: '#69738a',
          grid: { stroke: 'rgba(0,0,0,.06)' },
          ticks: { show: false },
          size: 46,
          font: '10px ui-monospace, SFMono-Regular, monospace',
          // Three fixed splits: a chart 108 px tall has no room for more, and the
          // default spacing left only the zero label visible.
          splits: (_u, _i, min, max) => {
            if (!(max > min)) return [min];
            const mid = min + (max - min) / 2;
            return [min, mid, max];
          },
          values: (_u, vals) =>
            vals.map((v) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v))))
        }
      ],
      series: [
        {},
        { label: a.path, stroke: '#0a9e96', width: 1.5, spanGaps: false },
        { label: b?.path ?? '', stroke: '#d97e0b', width: 1.5, spanGaps: false }
      ]
    };

    if (!chart) chart = new uPlot(opts, data, host);
    else chart.setData(data);

    const ro = new ResizeObserver(() => chart?.setSize({ width: host.clientWidth, height: 108 }));
    ro.observe(host);
    return () => ro.disconnect();
  }

  $effect(() => {
    if (state === 'ready') draw();
  });

  $effect(() => () => { chart?.destroy(); chart = null; });

  async function load() {
    state = 'loading';
    try {
      // Several panels share one page, and the history provider answers them one
      // at a time - three at once left every chart on 'loading' forever. Stagger
      // the starts, and fail visibly rather than hanging indefinitely.
      const slot = (queue.length % 4) * 350;
      queue.push(1);
      if (slot) await new Promise((resolve) => setTimeout(resolve, slot));
      const to = Date.now();
      const from = to - hours * 3_600_000;
      const controller = new AbortController();
      // The provider can take half a minute on a busy Pi; 15 s aborted requests
      // that would have succeeded.
      const timer = setTimeout(() => controller.abort(), 45_000);
      const res = await fetch(`${server}${historyUrl(paths, from, to, 600)}`, {
        credentials: 'same-origin',
        signal: controller.signal
      }).finally(() => clearTimeout(timer));
      if (!res.ok) throw new Error(String(res.status));
      series = parseHistory(await res.json());
      state = series.length ? 'ready' : 'empty';
    } catch {
      state = 'failed';
    }
  }

  load();
</script>

<section class="flex flex-col gap-2 rounded-xl border border-rule bg-panel p-3" aria-label="Recorded history">
  <header class="flex items-baseline justify-between">
    <h3 class="text-[10px] font-semibold uppercase tracking-[.14em] text-ink-dim">{title} · last {hours} h</h3>
    <span class="font-mono text-[10px] text-ink-dim">
      {series.map((s, i) => labels[i] ?? s.path.split('.').at(-1)).join(' · ') || '—'}
    </span>
  </header>

  {#if state === 'ready'}
    <div bind:this={host} class="w-full" style="height:108px"></div>
  {:else}
    <p class="py-4 text-center text-[12px] text-ink-dim">
      {state === 'loading' ? 'Loading recorded history…' : state === 'empty' ? 'No recorded history for this window' : 'History provider unavailable'}
    </p>
  {/if}
</section>
