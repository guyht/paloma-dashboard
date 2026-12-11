import { expect, test } from '@playwright/test';
import { placeTrafficChartLabels } from '../src/traffic-chart-labels';
import type { TrafficContact } from '../src/traffic';

const bounds = { left: 0, top: 0, right: 400, bottom: 200 };
const measure = (text: string) => text.length * 6;

function candidate(
  name: string,
  point: { x: number; y: number },
  assessment: TrafficContact['assessment'] = 'clear',
) {
  const contact: TrafficContact = {
    target: { id: name, name, position: [0, 0], time: 1000 },
    assessment,
    motion: 'Moving',
    metrics: { range: 1600, cpa: 300, seconds: 450 },
  };
  return { contact, point };
}

test('prioritise encounter labels and avoid own vessel and competing labels', () => {
  const clear = candidate('Launch', { x: 12, y: 45 });
  const caution = candidate('Pilot', { x: 12, y: 45 }, 'caution');
  const danger = candidate('Ferry', { x: 12, y: 45 }, 'danger');
  const placed = placeTrafficChartLabels(
    [clear, caution, danger],
    2,
    bounds,
    [],
    measure,
  );
  expect(placed.map((label) => label.text)).toEqual(['Ferry · CPA 0.16 nm']);

  const besideOwnBoat = candidate('Tug', { x: 200, y: 100 }, 'caution');
  const obstacle = { left: 218, right: 260, top: 80, bottom: 120 };
  const fallback = placeTrafficChartLabels(
    [besideOwnBoat],
    2,
    bounds,
    [obstacle],
    measure,
    true,
  );
  expect(fallback[0].offset[0]).toBeLessThan(0);
  expect(fallback[0].text).toBe('Tug · range 0.86 nm');
  const above = placeTrafficChartLabels(
    [besideOwnBoat],
    2,
    bounds,
    [{ left: 20, right: 380, top: 86, bottom: 114 }],
    measure,
  );
  expect(above[0].offset[1]).toBeLessThan(0);
  const belowOwnBoat = placeTrafficChartLabels(
    [besideOwnBoat], 2, bounds,
    [{ left: 20, right: 380, top: 46, bottom: 132 }], measure,
  );
  expect(belowOwnBoat[0].offset[1]).toBeGreaterThan(40);
});

test('show normal contact names only at their chart scale', () => {
  const classA = candidate('Cargo', { x: 80, y: 25 });
  const classB = candidate('Pilot', { x: 170, y: 80 });
  classB.contact.target.aisClass = 'B';
  const stationary = candidate('Moored', { x: 130, y: 130 });
  stationary.contact.motion = 'Stationary';
  const danger = candidate('Ferry', { x: 260, y: 170 }, 'danger');
  const options = [classA, classB, stationary, danger];
  const shown = (scale: number) =>
    placeTrafficChartLabels(options, scale, bounds, [], measure).map(
      (label) => label.contact.target.id,
    );
  expect(shown(0.9)).toEqual(['Ferry', 'Cargo', 'Moored', 'Pilot']);
  expect(shown(1.5)).toEqual(['Ferry', 'Cargo', 'Pilot']);
  expect(shown(3)).toEqual(['Ferry', 'Cargo']);
  expect(shown(10)).toEqual(['Ferry']);
});
