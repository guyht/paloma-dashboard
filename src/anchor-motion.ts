import { leg } from './routes.svelte';
import type { Point } from './traffic';

export interface WatchFix {
  time: number;
  position: Point;
}

const driftWindow = 10 * 60 * 1000;
const fixIntervalLimit = 10000;

export function appendWatchFix(fixes: WatchFix[], fix: WatchFix): WatchFix[] {
  const previous = fixes.at(-1);
  if (!previous) return [fix];
  if (fix.time <= previous.time) return fixes;
  if (fix.time - previous.time > fixIntervalLimit) return [fix];

  // Keep the last fix before the start of the window.
  const cutoff = fix.time - driftWindow;
  const firstInWindow = fixes.findIndex(point => point.time > cutoff);
  const start = firstInWindow < 0 ? fixes.length - 1 : Math.max(0, firstInWindow - 1);
  return [...fixes.slice(start), fix];
}

export function observedDrift(fixes: WatchFix[], now: number) {
  const first = fixes[0], last = fixes.at(-1);
  if (!first || !last || last.time - first.time < driftWindow ||
      now - last.time >= fixIntervalLimit || last.time - now > 2000) return;
  const { nm } = leg(first.position, last.position);
  return nm * 3600000 / (last.time - first.time);
}
