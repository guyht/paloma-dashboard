<script lang="ts">
  import {
    frameAt,
    forecastRunsDiffer,
    loadFrame,
    sample,
    weatherNumber,
    type Grid,
    type Layer,
  } from './weather';
  import type { Point } from './traffic';

  let {
    layer,
    valid,
    run,
    stale,
    point,
    label,
    unit,
  }: {
    layer: Layer;
    valid: string;
    run?: string;
    stale: boolean;
    point: Point;
    label: string;
    unit: string;
  } = $props();
  let grid = $state.raw<Grid>();
  let loading = $state(false);
  const value = $derived(grid ? sample(layer, grid, point) : null);
  $effect(() => {
    grid = undefined;
    loading = false;
    if (forecastRunsDiffer(run, layer.run)) return;
    const index = frameAt(layer, valid);
    if (index < 0) return;
    const cancel = new AbortController();
    loading = true;
    loadFrame(
      layer,
      index,
      AbortSignal.any([cancel.signal, AbortSignal.timeout(8000)]),
    )
      .catch(() => undefined)
      .then((result) => {
        if (cancel.signal.aborted) return;
        grid = result;
        loading = false;
      });
    return () => cancel.abort();
  });
</script>

<p>
  {label} · {value !== null
    ? weatherNumber(value, unit) + (unit === '°' ? '' : ' ') + unit
    : loading
      ? 'Loading…'
      : 'Unavailable'}{value !== null && stale ? ' · Stale run' : ''}{grid?.cached ? ' · cached' : ''}
</p>
