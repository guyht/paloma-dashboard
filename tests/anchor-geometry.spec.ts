import { expect, test } from '@playwright/test';
import { customBoundary } from '../src/anchor';

test('project custom watch geometry around its anchor', () => {
  const origin: [number, number] = [179.9999, 0];
  const sector = customBoundary(origin, {
    type: 'sector',
    startAngle: 315,
    endAngle: 45,
    radius: 60,
  });
  expect(sector?.name).toBe('Sector');
  const arc = sector!.ring.slice(1, -1);
  expect(arc[0][0]).toBeLessThan(origin[0]);
  expect(arc.at(-1)![0]).toBeGreaterThan(180);
  expect(arc.every(([, latitude]) => latitude > 0)).toBe(true);
  expect(sector!.ring[0]).toEqual(sector!.ring.at(-1));
  const vertices = [
    { bearing: 0, distance: 50 },
    { bearing: 90, distance: 50 },
    { bearing: 180, distance: 50 },
  ];
  const polygon = customBoundary(origin, { type: 'polygon', vertices });
  expect(polygon?.ring).toHaveLength(4);
  expect(polygon!.ring[0]).toEqual(polygon!.ring[3]);
  expect(polygon!.ring[2][1]).toBeLessThan(0);
  expect(
    customBoundary(origin, { type: 'polygon', vertices: vertices.slice(1) }),
  ).toBeUndefined();
  expect(
    customBoundary(origin, {
      type: 'sector',
      startAngle: 0,
      endAngle: 0,
      radius: 60,
    }),
  ).toBeUndefined();
});
