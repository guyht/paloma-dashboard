import { nightSpans } from './night-spans';
import type { Sensor } from './systems';
import type { Point } from './traffic';

export function sunriseCharge(
  sensors: Sensor[],
  position: Point | undefined,
  now: number,
) {
  if (!position) return { message: 'Awaiting a current position' };
  const horizon = now + 86400000;
  const [night] = nightSpans(now, horizon, position[1], position[0]);
  if (night?.start !== now)
    return { message: 'Estimate available after sunset' };
  if (night.end === horizon) return { message: 'No sunrise within 24 hours' };

  function reading(field: string, unit: string, live = true) {
    const sensor = sensors.find(
      (s) => s.path === 'electrical.batteries.house.' + field,
    );
    if (
      !sensor ||
      sensor.unit !== unit ||
      !Number.isFinite(sensor.time) ||
      sensor.time > now ||
      (live && now - sensor.time >= 10000) ||
      typeof sensor.value !== 'number' ||
      !Number.isFinite(sensor.value)
    )
      return;
    return sensor.value;
  }
  const charge = reading('capacity.stateOfCharge', 'ratio');
  const amps = reading('current', 'A');
  // Convert standard energy capacity (J) to charge (C) using measured voltage.
  // Some shunts report charge capacity directly on extension paths.
  const joules =
    reading('capacity.actual', 'J', false) ??
    reading('capacity.nominal', 'J', false);
  const volts = reading('voltage', 'V');
  const coulombs =
    reading('capacity.actualCapacity', 'C', false) ??
    reading('capacity.nominalCapacity', 'C', false);
  const capacity =
    coulombs ??
    (joules !== undefined && volts !== undefined && volts > 0
      ? joules / volts
      : undefined);
  if (
    charge === undefined ||
    charge < 0 ||
    charge > 1 ||
    amps === undefined ||
    capacity === undefined ||
    capacity <= 0
  )
    return {
      message:
        'Requires fresh house charge and current, and bank capacity (with fresh voltage for energy capacity)',
    };
  const seconds = (night.end - now) / 1000;
  const percent = Math.min(
    100,
    Math.max(0, 100 * (charge + (amps * seconds) / capacity)),
  );
  return {
    percent,
    sunrise: night.end,
    amps,
    volts: coulombs === undefined ? volts : undefined,
  };
}
