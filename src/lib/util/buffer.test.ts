import { describe, expect, it } from 'vitest';
import { SampleBuffer } from './buffer';

const MIN = 60_000;

describe('SampleBuffer', () => {
  it('throttles to the interval', () => {
    const b = new SampleBuffer(60 * MIN, 30_000);
    expect(b.push(0, 5)).toBe(true);
    expect(b.push(10_000, 6)).toBe(false);
    expect(b.push(31_000, 7)).toBe(true);
    expect(b.values()).toEqual([5, 7]);
  });

  it('drops samples older than the window', () => {
    const b = new SampleBuffer(60 * MIN, 0);
    b.push(0, 1);
    b.push(61 * MIN, 2);
    expect(b.values()).toEqual([2]);
  });

  it('reports the minimum it has seen', () => {
    const b = new SampleBuffer(60 * MIN, 0);
    [4.2, 3.1, 5.0].forEach((v, i) => b.push(i * MIN, v));
    expect(b.min()).toBe(3.1);
  });

  it('has no minimum and no coverage before data', () => {
    const b = new SampleBuffer(60 * MIN, 0);
    expect(b.min()).toBeNull();
    expect(b.coverage(0)).toBe(0);
  });

  it('reports partial coverage rather than claiming the full window', () => {
    const b = new SampleBuffer(60 * MIN, 0);
    b.push(0, 3);
    b.push(15 * MIN, 3);
    expect(b.coverage(15 * MIN)).toBeCloseTo(0.25, 5);
  });

  it('ignores non-finite readings', () => {
    const b = new SampleBuffer(60 * MIN, 0);
    expect(b.push(0, NaN)).toBe(false);
    expect(b.values()).toEqual([]);
  });
});
