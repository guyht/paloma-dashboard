/** Helm-wide UI state. Runes, so any component can read it without a store. */
export const helm = $state({
  mode: 'sail' as 'plan' | 'sail' | 'anchor',
  page: 'chart' as 'chart' | 'energy' | 'vessel',
  connected: false,
  theme: 'day' as 'day' | 'night',
  fullChart: false,
  clock: '--:--'
});

export function tick(now = new Date()) {
  helm.clock = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
