export const aisStaleAfter = 3 * 60_000;
export const aisLostAfter = 6 * 60_000;
export const aisRemoveAfter = 12 * 60_000;

export function aisFixIsFresh(time: number, now: number) {
  const age = now - time;
  return age >= -2000 && age < aisStaleAfter;
}

export function aisPositionState(time: number, now: number) {
  const age = now - time;
  if (age >= aisRemoveAfter) return 'expired';
  if (age >= aisLostAfter) return 'lost';
  return aisFixIsFresh(time, now) ? 'fresh' : 'stale';
}
