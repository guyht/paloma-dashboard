import { getTimes } from 'suncalc';
import type { Point } from './traffic';

export function arrivalDaylight(eta: number, [longitude, latitude]: Point) {
  const { sunrise, sunset, alwaysUp, alwaysDown } = getTimes(
    new Date(eta),
    latitude,
    longitude,
  );
  let summary: string;
  if (alwaysUp) summary = 'Polar day';
  else if (alwaysDown) summary = 'Polar night';
  else if (sunrise && eta < sunrise.getTime()) summary = 'Before sunrise';
  else if (sunset && eta >= sunset.getTime()) summary = 'After sunset';
  else if (sunset) {
    const minutes = Math.floor((sunset.getTime() - eta) / 60000);
    summary =
      minutes < 1
        ? '<1 min'
        : minutes < 60
          ? minutes + ' min'
          : Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min';
  } else summary = 'No sunset today';
  return { summary, sunrise, sunset };
}
