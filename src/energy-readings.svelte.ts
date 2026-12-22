import { loadEnergy, type EnergyRow } from './house-energy';
import { readRecordingWindow } from './records';

export function energyReadings(vessel: () => string, daysBack = 7) {
  let rows = $state.raw<EnergyRow[]>([]);
  let remote = $state(false);
  $effect(() => {
    const id = vessel();
    rows = [];
    remote = false;
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const end = Date.now();
      let history: EnergyRow[] = [];
      try {
        history = await loadEnergy(
          id,
          end,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
          daysBack,
        );
      } catch {
        if (controller.signal.aborted) return;
      }
      const server = history.length > 0;
      if (!server)
        history = await readRecordingWindow(
          id,
          end - Math.max(1, daysBack) * 86400000,
          end,
        ).catch(() => []);
      if (controller.signal.aborted) return;
      rows = history;
      remote = server;
      timer = setTimeout(refresh, server ? 300000 : 60000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
  return {
    get rows() {
      return rows;
    },
    get remote() {
      return remote;
    },
  };
}
