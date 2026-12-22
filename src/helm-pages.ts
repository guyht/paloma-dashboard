import { CloudSun, Gauge, History, Map as MapIcon, MapPin, Radar, Route, NotebookPen, Ship, Waves, Zap } from '@lucide/svelte';

export const pageGroups = [
  ['On the water', [['Chart', MapIcon], ['Weather', CloudSun], ['Traffic', Radar], ['Routes', Route], ['Tides', Waves]]],
  ['Chart tools', [['Waypoints', MapPin], ['Chart notes', NotebookPen], ['History', History]]],
  ['Instruments', [['Boat', Gauge], ['Energy', Zap], ['Vessel', Ship]]],
] as const;
export type Destination = (typeof pageGroups)[number][1][number][0];
export type PageName = Exclude<Destination, 'Routes' | 'Traffic'>;
export type Picker = 'Pages' | 'More';

export const pageIcons = Object.fromEntries(pageGroups.flatMap<readonly [Destination, typeof MapIcon]>(([, pages]) => pages)) as Record<Destination, typeof MapIcon>;
export const dockPages = ['Chart', 'Boat', 'Routes', 'Weather', 'Traffic'] as const satisfies readonly Destination[];
