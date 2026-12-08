import { AnchorWatch, type Watch } from './watch';
import { signalk } from '../../lib/signalk/client';

const watch = new AnchorWatch();

/** Reactive mirror of the watch, so the band re-renders on every fix. */
export const anchor = $state<{ current: Watch; hasFix: boolean; rev: number }>({
  current: watch.snapshot,
  hasFix: false,
  rev: 0
});

function refresh() {
  anchor.current = watch.snapshot;
  anchor.hasFix = signalk.num('navigation.position.latitude') !== null;
  anchor.rev = signalk.revision;
}

signalk.subscribe(() => {
  const lat = signalk.num('navigation.position.latitude');
  const lon = signalk.num('navigation.position.longitude');
  const depth = signalk.num('environment.depth.belowKeel');
  if (lat !== null && lon !== null) {
    watch.update({ latitude: lat, longitude: lon }, depth);
  }
  refresh();
});

export function armHere(radius = watch.radius) {
  const lat = signalk.num('navigation.position.latitude');
  const lon = signalk.num('navigation.position.longitude');
  if (lat === null || lon === null) return false;
  watch.arm({ latitude: lat, longitude: lon }, radius);
  refresh();
  return true;
}

export function disarm() {
  watch.disarm();
  refresh();
}

export function setRadius(metres: number) {
  watch.setRadius(metres);
  refresh();
}

export function currentRadius(): number {
  return watch.radius;
}
