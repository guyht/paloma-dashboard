import type { TrafficContact } from './traffic';

export const trafficRanges = [0, 3, 6, 12] as const;
export interface TrafficFilterSettings {
  range: (typeof trafficRanges)[number];
  movingOnly: boolean;
  threatsOnly: boolean;
}

export const defaultTrafficFilters: Readonly<TrafficFilterSettings> = {
  range: 0,
  movingOnly: false,
  threatsOnly: false,
};

export function readTrafficFilters(
  saved: string | null,
): TrafficFilterSettings {
  try {
    const settings: Partial<TrafficFilterSettings> | null =
      saved && JSON.parse(saved);
    return {
      range: trafficRanges.find((range) => range === settings?.range) ?? 0,
      movingOnly: settings?.movingOnly === true,
      threatsOnly: settings?.threatsOnly === true,
    };
  } catch {
    return { ...defaultTrafficFilters };
  }
}

export function filterTraffic(
  contacts: TrafficContact[],
  settings: TrafficFilterSettings,
) {
  return contacts.filter(
    ({ metrics, motion, assessment }) =>
      (!settings.range ||
        (metrics && metrics.range <= settings.range * 1852)) &&
      (!settings.movingOnly || motion === 'Moving') &&
      (!settings.threatsOnly ||
        assessment === 'danger' ||
        assessment === 'caution'),
  );
}
