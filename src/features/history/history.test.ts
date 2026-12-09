import { describe, expect, it } from 'vitest';
import { align, historyUrl, parseHistory, parseSeries } from './history';

const T0 = Date.UTC(2026, 11, 8, 10, 0, 0);

describe('historyUrl', () => {
  it('carries the window, the step and the paths', () => {
    const url = new URL(historyUrl(['environment.wind.speedTrue'], T0, T0 + 3_600_000, 60), 'http://x');
    expect(url.pathname).toBe('/signalk/v2/api/history/values');
    expect(url.searchParams.get('from')).toBe('2026-12-08T10:00:00.000Z');
    expect(url.searchParams.get('step')).toBe('60');
    expect(url.searchParams.get('paths')).toBe('environment.wind.speedTrue');
  });

  it('joins several paths', () => {
    const url = new URL(historyUrl(['a.b', 'c.d'], T0, T0 + 1000, 5), 'http://x');
    expect(url.searchParams.get('paths')).toBe('a.b,c.d');
  });
});

describe('parseSeries', () => {
  it('reads [timestamp, value] pairs', () => {
    const s = parseSeries('wind', [
      ['2026-12-08T10:00:00.000Z', 12.5],
      ['2026-12-08T10:01:00.000Z', 13.1]
    ]);
    expect(s?.points).toHaveLength(2);
    expect(s?.points[0]).toEqual({ t: T0, v: 12.5 });
  });

  it('reads a values array of objects', () => {
    const s = parseSeries('wind', {
      values: [{ timestamp: '2026-12-08T10:00:00.000Z', value: 9.4 }]
    });
    expect(s?.points[0]).toEqual({ t: T0, v: 9.4 });
  });

  it('keeps gaps as null rather than inventing a reading', () => {
    const s = parseSeries('wind', [
      ['2026-12-08T10:00:00.000Z', null],
      ['2026-12-08T10:01:00.000Z', 4]
    ]);
    expect(s?.points[0].v).toBeNull();
  });

  it('sorts by time', () => {
    const s = parseSeries('wind', [
      ['2026-12-08T10:02:00.000Z', 3],
      ['2026-12-08T10:00:00.000Z', 1]
    ]);
    expect(s?.points.map((p) => p.v)).toEqual([1, 3]);
  });

  it('rejects shapes it does not understand', () => {
    expect(parseSeries('x', 'nonsense')).toBeNull();
    expect(parseSeries('x', [])).toBeNull();
    expect(parseSeries('x', [{ nothing: true }])).toBeNull();
  });
});

describe('parseHistory', () => {
  it('keeps the paths that parsed and drops the rest', () => {
    const body = {
      'environment.wind.speedTrue': [['2026-12-08T10:00:00.000Z', 12]],
      'broken.path': 'not a series'
    };
    const series = parseHistory(body);
    expect(series).toHaveLength(1);
    expect(series[0].path).toBe('environment.wind.speedTrue');
  });

  it('returns nothing for a malformed response', () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory([])).toEqual([]);
  });
});

describe('align', () => {
  it('unions the two time axes', () => {
    const a = { path: 'a', points: [{ t: 1, v: 10 }, { t: 2, v: 11 }] };
    const b = { path: 'b', points: [{ t: 2, v: 20 }, { t: 3, v: 21 }] };
    expect(align(a, b)).toEqual([
      { t: 1, a: 10, b: null },
      { t: 2, a: 11, b: 20 },
      { t: 3, a: null, b: 21 }
    ]);
  });
});

describe('multi-path tables', () => {
  it('splits one table into a series per column', async () => {
    const { parseHistory } = await import('./history');
    const body = {
      values: [{ path: 'a.power' }, { path: 'a.soc' }],
      data: [
        ['2026-12-08T00:00:00Z', 10, 0.9],
        ['2026-12-08T00:01:00Z', 20, 0.89],
        ['2026-12-08T00:02:00Z', null, 0.88]
      ]
    };
    const series = parseHistory(body);
    expect(series.map((s) => s.path)).toEqual(['a.power', 'a.soc']);
    expect(series[0].points).toHaveLength(2);
    expect(series[1].points).toHaveLength(3);
    expect(series[1].points[0].v).toBeCloseTo(0.9);
  });

  it('drops columns that contain nothing', async () => {
    const { parseHistory } = await import('./history');
    const body = { values: [{ path: 'a' }, { path: 'b' }], data: [['2026-12-08T00:00:00Z', 5, null]] };
    expect(parseHistory(body).map((s) => s.path)).toEqual(['a']);
  });
});
