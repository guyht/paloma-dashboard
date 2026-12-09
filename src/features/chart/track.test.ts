import { describe, expect, it } from 'vitest';
import { parseTrack, trackQuery, trackResolution } from './TrackLayer';

const iso = (t: number) => new Date(t).toISOString();
const FROM = Date.UTC(2026, 11, 8, 10, 0, 0);
const TO = FROM + 60 * 60_000;

const payload = (coords: number[][][], times: string[][]) => ({ type: 'MultiLineString', coordinates: coords, times });

describe('trackResolution', () => {
  it('asks for roughly one sample per 1500 seconds', () => {
    expect(trackResolution(60 * 60_000)).toBe(3); // 3600/1500 = 2.4 -> 3
  });

  it('rounds to fives above five', () => {
    expect(trackResolution(24 * 60 * 60_000)).toBe(60); // 57.6 -> 60
  });

  it('never asks for less than one', () => {
    expect(trackResolution(1000)).toBe(1);
  });
});

describe('trackQuery', () => {
  it('carries the window, times and resolution', () => {
    const q = new URLSearchParams(trackQuery(FROM, TO));
    expect(q.get('from')).toBe(iso(FROM));
    expect(q.get('times')).toBe('true');
    expect(q.get('resolution')).toBe('3');
  });
});

describe('parseTrack', () => {
  it('keeps a clean segment', () => {
    const segs = parseTrack(payload([[[-79.9, 9.3], [-79.8, 9.4]]], [[iso(FROM), iso(TO)]]), FROM, TO);
    expect(segs).toHaveLength(1);
    expect(segs[0].points).toEqual([[-79.9, 9.3], [-79.8, 9.4]]);
  });

  it('splits on a bad timestamp instead of drawing through it', () => {
    const times = [iso(FROM), 'not-a-time', iso(TO)];
    const segs = parseTrack(payload([[[-79.9, 9.3], [-79.85, 9.35], [-79.8, 9.4]]], [times]), FROM, TO);
    // two single-point runs collapse to nothing: no segment is invented
    expect(segs).toEqual([]);
  });

  it('drops samples outside the window', () => {
    const times = [iso(FROM - 60_000), iso(FROM), iso(TO + 60_000)];
    const segs = parseTrack(payload([[[-79.9, 9.3], [-79.85, 9.35], [-79.8, 9.4]]], [times]), FROM, TO);
    expect(segs).toEqual([]);
  });

  it('starts a new segment when time goes backwards', () => {
    const times = [iso(FROM), iso(TO), iso(FROM + 30 * 60_000)];
    const segs = parseTrack(payload([[[-79.9, 9.3], [-79.8, 9.4], [-79.7, 9.5]]], [times]), FROM, TO);
    expect(segs).toHaveLength(1);
    expect(segs[0].points).toHaveLength(2);
  });

  it('rejects payloads that are not own-vessel multilines', () => {
    expect(parseTrack({ type: 'LineString', coordinates: [], times: [] }, FROM, TO)).toEqual([]);
    expect(parseTrack({ type: 'MultiLineString', coordinates: [[]], times: [] }, FROM, TO)).toEqual([]);
    expect(parseTrack(null, FROM, TO)).toEqual([]);
  });
});
