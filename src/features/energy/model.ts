/**
 * Energy model.
 *
 * Built against the paths this boat actually publishes: a Victron smart shunt,
 * a house bank with a BMS, three MPPT solar controllers (davits, port,
 * starboard) and a Venus device that aggregates them. Paths that do not exist
 * here - a separate start bank, an alternator, a consumption meter - are absent
 * on purpose rather than rendered as zeros, because a zero reads as a healthy
 * reading and a missing one should not pretend to be data.
 */

export const HOUSE = 'electrical.batteries.house';
export const SHUNT = 'electrical.batteries.smartshunt';
export const VENUS = 'electrical.venus';

export interface SolarCharger {
  id: string;
  label: string;
  power: string;
  current: string;
  voltage: string;
  today: string;
  yesterday: string;
  mode: string;
}

export const SOLAR: SolarCharger[] = [
  {
    id: 'davits',
    label: 'Davits',
    power: 'electrical.solar.davits.panelPower',
    current: 'electrical.solar.davits.current',
    voltage: 'electrical.solar.davits.voltage',
    today: 'electrical.solar.davits.yieldToday',
    yesterday: 'electrical.solar.davits.yieldYesterday',
    mode: 'electrical.solar.davits.controllerMode'
  },
  {
    id: 'port',
    label: 'Port',
    power: 'electrical.solar.port.panelPower',
    current: 'electrical.solar.port.current',
    voltage: 'electrical.solar.port.voltage',
    today: 'electrical.solar.port.yieldToday',
    yesterday: 'electrical.solar.port.yieldYesterday',
    mode: 'electrical.solar.port.controllerMode'
  },
  {
    id: 'starboard',
    label: 'Starboard',
    power: 'electrical.solar.starboard.panelPower',
    current: 'electrical.solar.starboard.current',
    voltage: 'electrical.solar.starboard.voltage',
    today: 'electrical.solar.starboard.yieldToday',
    yesterday: 'electrical.solar.starboard.yieldYesterday',
    mode: 'electrical.solar.starboard.controllerMode'
  }
];

/** State of charge arrives as a ratio on some paths and a percentage on others. */
export function asPercent(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const pct = value <= 1 ? value * 100 : value;
  return Math.max(0, Math.min(100, pct));
}

/** Sum the values that exist; null only when none do. */
export function sum(values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
}

/**
 * Seconds still available at the present discharge.
 *
 * Signal K signs battery current negative while discharging on this boat, so a
 * positive reading means the bank is filling and there is no time to run out.
 */
export function secondsRemaining(current: number | null, capacityAh: number | null, soc: number | null): number | null {
  if (current === null || capacityAh === null || soc === null) return null;
  if (current >= 0) return null;
  const usableAh = capacityAh * (soc / 100);
  if (usableAh <= 0) return null;
  return Math.round((usableAh / Math.abs(current)) * 3600);
}

/** "6 h 20 m", or null when there is nothing to count down. */
export function formatDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} m`;
  return `${hours} h ${String(minutes).padStart(2, '0')} m`;
}

/** The shunt's remaining-time field is seconds, so it formats like the rest. */
export function shuntRemaining(value: number | null): string | null {
  return formatDuration(value);
}

/** Signal K reports temperature in kelvin; a helm reads celsius. */
export function toCelsius(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  // Anything above 200 cannot be celsius on a boat, so it is kelvin.
  return value > 200 ? value - 273.15 : value;
}

/** Signal K charge values are coulombs; a helm thinks in amp-hours. */
export function coulombsToAh(coulombs: number | null): number | null {
  if (coulombs === null || !Number.isFinite(coulombs)) return null;
  return Math.abs(coulombs) / 3600;
}

/** Signal K energy values are joules. */
export function joulesToKwh(joules: number | null): number | null {
  if (joules === null || !Number.isFinite(joules)) return null;
  return joules / 3_600_000;
}

/** Today's yield across controllers, reported in joules, as kWh. */
export function solarTodayKwh(values: Array<number | null>): number | null {
  const joules = sum(values);
  return joules === null ? null : joules / 3_600_000;
}

/** One controller's yield, in Wh, from its joule reading. */
export function joulesToWh(joules: number | null): number | null {
  if (joules === null || !Number.isFinite(joules)) return null;
  return joules / 3600;
}
