import { describe, expect, it } from 'vitest';
import {
  catalogue, normalize, paintCeiling, persistable, resolvePair, safeToSave, tileURL,
  type Chart
} from './catalog';

const SERVER = 'https://paloma.test:3000';

const rasterInput = {
  name: 'C-MAP',
  type: 'tilelayer',
  format: 'image/png',
  projection: 'EPSG:3857',
  scheme: 'xyz',
  minzoom: 6,
  maxzoom: 18,
  url: '/signalk/chart-tiles/cmap/{z}/{x}/{y}.png'
};

describe('paintCeiling', () => {
  it('stops below the Navionics watermark preview', () => {
    expect(paintCeiling('https://x/chart-tiles/navionics/1/2/3.png', 18)).toBe(16);
    expect(paintCeiling('https://x/chart-tiles/navionics-sonar/1/2/3.png', 18)).toBe(16);
  });

  it('leaves other providers alone', () => {
    expect(paintCeiling('https://x/tiles/cmap/1/2/3.png', 18)).toBe(18);
    expect(paintCeiling('not a url', 15)).toBe(15);
  });
});

describe('safeToSave', () => {
  it('accepts a tile URL with only known parameters', () => {
    expect(safeToSave('https://x/tiles/{z}/{x}/{y}.png?v=2&format=png&styles=sea')).toBe(true);
  });

  it('refuses credentials, fragments and unknown parameters', () => {
    expect(safeToSave('https://user:pw@x/{z}/{x}/{y}.png')).toBe(false);
    expect(safeToSave('https://x/{z}/{x}/{y}.png#frag')).toBe(false);
    expect(safeToSave('https://x/{z}/{x}/{y}.png?token=abc')).toBe(false);
  });
});

describe('normalize', () => {
  it('accepts a server-cached raster chart', () => {
    const c = normalize('cmap', rasterInput, SERVER);
    expect(c.available).toBe(true);
    expect(c.kind).toBe('raster');
    expect(c.serverCached).toBe(true);
    expect(c.url).toContain('{z}');
  });

  it('unwraps a Signal K resource value envelope', () => {
    const c = normalize('cmap', { value: { ...rasterInput, url: 'https://x/{z}/{x}/{y}.png' } }, SERVER);
    expect(c.available).toBe(true);
  });

  it('accepts a MapLibre style document but never caches it', () => {
    const c = normalize('style', { type: 'mapstyleJSON', url: 'https://x/style.json' }, SERVER);
    expect(c.kind).toBe('style');
    expect(c.available).toBe(true);
    expect(c.cacheable).toBe(false);
  });

  it('rejects charts it cannot paint, with a reason', () => {
    expect(normalize('a', { ...rasterInput, projection: 'EPSG:27700' }, SERVER).reason).toMatch(/Web Mercator/);
    expect(normalize('b', { ...rasterInput, format: 'image/tiff' }, SERVER).reason).toMatch(/raster image/);
    expect(normalize('c', { ...rasterInput, url: 'https://x/tiles.png' }, SERVER).reason).toMatch(/XYZ/);
    expect(normalize('d', { ...rasterInput, minzoom: 14, maxzoom: 10 }, SERVER).reason).toMatch(/zoom/);
    expect(normalize('e', { ...rasterInput, bounds: [10, 10, 5, 5] }, SERVER).reason).toMatch(/bounds/);
    expect(normalize('f', { ...rasterInput, url: 'https://x/{z}/{x}/{y}.png?api_key=secret' }, SERVER).available).toBe(true);
  });

  it('caps the paint depth of a Navionics chart', () => {
    const c = normalize('nav', { ...rasterInput, url: 'https://x/chart-tiles/navionics/{z}/{x}/{y}.png' }, SERVER);
    expect(c.paintMax).toBe(16);
  });
});

describe('catalogue', () => {
  it('maps every resource and keeps failures visible', () => {
    const rows = catalogue({ cmap: rasterInput, bad: { type: 'tilelayer' } }, SERVER);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === 'cmap')?.available).toBe(true);
    expect(rows.find((r) => r.id === 'bad')?.available).toBe(false);
  });

  it('returns nothing for a malformed catalogue', () => {
    expect(catalogue(null, SERVER)).toEqual([]);
    expect(catalogue([], SERVER)).toEqual([]);
  });
});

describe('tileURL', () => {
  const chart = normalize('cmap', rasterInput, SERVER);

  it('substitutes z, x and y', () => {
    expect(tileURL(chart, 10, 300, 400)).toContain('/10/300/400.png');
  });

  it('flips y for tms and for {-y}', () => {
    const shallow = { ...rasterInput, minzoom: 0, maxzoom: 18 };
    const tms = normalize('tms', { ...shallow, scheme: 'tms', url: 'https://x/{z}/{x}/{y}.png' }, SERVER);
    expect(tileURL(tms, 2, 1, 0)).toBe('https://x/2/1/3.png');

    const flipped = normalize('flip', { ...shallow, url: 'https://x/{z}/{x}/{-y}.png' }, SERVER);
    expect(tileURL(flipped, 2, 1, 0)).toBe('https://x/2/1/3.png');
  });

  it('refuses tiles outside the chart depth it can actually paint', () => {
    expect(tileURL(chart, 4, 0, 0)).toBeNull();
    expect(tileURL(chart, 19, 0, 0)).toBeNull();
    expect(tileURL(chart, 10, 99999, 0)).toBeNull();
    const nav = normalize('nav', { ...rasterInput, url: 'https://x/chart-tiles/navionics/{z}/{x}/{y}.png' }, SERVER);
    expect(tileURL(nav, 17, 1, 1)).toBeNull();
  });
});

describe('resolvePair', () => {
  /* paintMax is fixed when a chart is normalised, so a fixture that only
     changes maxzoom would leave the effective depth untouched. */
  const chart = (id: string, serverCached: boolean, maxzoom = 18): Chart =>
    ({ ...normalize(id, rasterInput, SERVER), id, serverCached, maxzoom, paintMax: maxzoom });

  it('prefers the charts the boat already has', () => {
    const rows = [chart('online', false), chart('cached', true)];
    expect(resolvePair(rows, ['online'], 'online')).toContain('cached');
  });

  it('fills to two entries and survives ids that no longer exist', () => {
    expect(resolvePair([chart('only', true)], ['gone'], 'gone')).toEqual(['only', 'only']);
    expect(resolvePair([], ['gone'])).toEqual([]);
  });

  it('picks the deepest chart when nothing is named', () => {
    expect(resolvePair([chart('shallow', true, 12), chart('deep', true, 18)], null)).toEqual(['deep', 'shallow']);
  });
});

describe('persistable', () => {
  it('keeps only charts that are available and safe to store', () => {
    const rows = [
      normalize('ok', { ...rasterInput, url: 'https://x/{z}/{x}/{y}.png' }, SERVER),
      normalize('secret', { ...rasterInput, url: 'https://x/{z}/{x}/{y}.png?token=1' }, SERVER),
      normalize('bad', { type: 'nope' }, SERVER)
    ];
    expect(persistable(rows).map((c) => c.id)).toEqual(['ok']);
  });
});
