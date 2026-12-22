import { boatPublisher } from './forecast-schedule';
import type { Field, Grid } from './weather';

// Paloma's v1 feed.mjs applies the wind "from" convention to both fields.
// Its speed_unit=kn query also returns km/h for ocean_current_velocity.
// Open-Meteo Marine reports set (toward). Other publishers, including the
// public fallback, already supply east/north in knots. Mark converted grids
// so a replay or a saved forecast can never apply the correction twice.
export function decodeBoatGrid(origin: { source: string; field: Field } | undefined, grid: Grid): Grid {
  if (origin?.field !== 'current' || origin.source !== boatPublisher ||
      grid.currentEncoding === 'toward-kn' || !grid.north) return grid;
  const component = (v: number | null) => v == null || v === 0 ? v : -v / 1.852;
  return {
    ...grid, values: grid.values.map(component), north: grid.north.map(component),
    currentEncoding: 'toward-kn',
  };
}
