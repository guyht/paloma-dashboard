import test from 'node:test';
import assert from 'node:assert/strict';
import { installChartSlots, mountWaters } from '../src/open-waters.ts';
import { showVector } from '../src/chartforge.ts';

const style = {
  sources: {
    seamap: {
      type: 'vector',
      url: 'https://tiles.openwaters.io/seamap/tiles.json',
    },
  },
  layers: ['seamark', 'land', 'light', 'sea_area'].map((name) => ({
    id: name,
    type: 'line',
    source: 'seamap',
    'source-layer': name,
  })),
};

function chart() {
  const layers = new Map();
  const sources = new Set();
  const order = [];
  const map = {
    addLayer(layer, before) {
      assert(!layers.has(layer.id));
      if (before) assert(layers.has(before));
      order.splice(before ? order.indexOf(before) : order.length, 0, layer.id);
      layers.set(layer.id, layer);
    },
    getLayer: (id) => layers.get(id),
    getLayersOrder: () => order,
    removeLayer(id) {
      assert(layers.delete(id));
      order.splice(order.indexOf(id), 1);
    },
    addSource(id) {
      assert(!sources.has(id));
      sources.add(id);
    },
    getSource: (id) => sources.has(id),
    removeSource(id) {
      assert(![...layers.values()].some((layer) => layer.source === id));
      assert(sources.delete(id));
    },
  };
  installChartSlots(map);
  map.addLayer({ id: 'weather' });
  map.addLayer({ id: 'watch-fill' });
  return { map, order, sources };
}
for (const sequence of [
  'base detail marks',
  'marks detail base',
  'detail base marks',
]) {
  test(
    'Open Waters, PMTiles and seamarks stack correctly when added as ' +
      sequence,
    () => {
      const { map, order, sources } = chart();
      const remove = {};
      for (const kind of sequence.split(' ')) {
        remove[kind] =
          kind === 'detail'
            ? showVector(map, {
                id: 'chartforge:panama.pmtiles',
                url: 'pmtiles://https://localhost/panama.pmtiles',
              })
            : mountWaters(map, style, kind);
      }
      assert.equal(sources.size, 2);
      assert.deepEqual(order.slice(0, 3), [
        'ow-base-land',
        'ow-base-sea_area',
        'base-end',
      ]);
      assert.deepEqual(order.slice(-6), [
        'detail-end',
        'ow-marks-seamark',
        'ow-marks-light',
        'marks-end',
        'weather',
        'watch-fill',
      ]);
      assert(
        order.indexOf('chartforge:panama.pmtiles-soundings') >
          order.indexOf('base-end'),
      );
      remove.base();
      assert.equal(sources.size, 2);
      remove.detail();
      assert.equal(sources.size, 1);
      remove.marks();
      assert.equal(sources.size, 0);
      assert.deepEqual(order, [
        'base-end',
        'detail-end',
        'marks-end',
        'weather',
        'watch-fill',
      ]);
    },
  );
}
test('reject other tile hosts without leaving a partial base', () => {
  const { map, order, sources } = chart();
  const previous = [...order];
  assert.throws(() =>
    mountWaters(
      map,
      {
        ...style,
        sources: {
          seamap: {
            type: 'vector',
            tiles: ['https://other.invalid/{z}/{x}/{y}'],
          },
        },
      },
      'base',
    ),
  );
  assert.deepEqual(order, previous);
  assert.equal(sources.size, 0);
});
