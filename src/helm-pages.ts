import {
  CloudSun,
  Gauge,
  History,
  Map as MapIcon,
  MapPin,
  NotebookPen,
  Radar,
  Route,
  Waves,
} from '@lucide/svelte';

export const dockPages = [
  ['Chart', MapIcon],
  ['Weather', CloudSun],
  ['Traffic', Radar],
  ['Boat', Gauge],
] as const;

export const morePages = [
  ['Routes', Route],
  ['Tides', Waves],
  ['Waypoints', MapPin],
  ['History', History],
  ['Chart notes', NotebookPen],
] as const;

export type Destination = (typeof dockPages | typeof morePages)[number][0];
export type PageName = Exclude<Destination, 'Routes' | 'Traffic'>;
