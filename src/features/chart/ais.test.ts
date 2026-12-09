import { describe, expect, it } from 'vitest';
import { parseVessels } from './AisLayer';

const vessel = (lat: number, lon: number, extra: Record<string, unknown> = {}) => ({
  name: 'CONTACT',
  mmsi: '123456789',
  navigation: { position: { latitude: lat, longitude: lon }, speedOverGround: 2.5, courseOverGroundTrue: 1.2 },
  ...extra
});

describe('parseVessels', () => {
  it('skips self', () => {
    const targets = parseVessels({ self: vessel(9.3, -79.9), '123': vessel(9.4, -79.8) });
    expect(targets).toHaveLength(1);
  });

  it('drops contacts with no fix', () => {
    const noFix = { name: 'GHOST', navigation: { position: {} } };
    expect(parseVessels({ a: noFix })).toEqual([]);
  });

  it('keeps speed and course when published', () => {
    const [t] = parseVessels({ a: vessel(9.4, -79.8) });
    expect(t.sog).toBeCloseTo(2.5);
    expect(t.cog).toBeCloseTo(1.2);
  });

  it('classifies A and B, and admits when it cannot tell', () => {
    expect(parseVessels({ a: vessel(9.4, -79.8, { sensors: { aisClass: 'A' } }) })[0].kind).toBe('classA');
    expect(parseVessels({ a: vessel(9.4, -79.8, { sensors: { aisClass: 'B' } }) })[0].kind).toBe('classB');
    expect(parseVessels({ a: vessel(9.4, -79.8) })[0].kind).toBe('unknown');
  });

  it('survives a malformed document', () => {
    expect(parseVessels(null)).toEqual([]);
    expect(parseVessels({ a: 'nonsense' })).toEqual([]);
  });
});
