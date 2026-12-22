import {
  addProtocol,
  type LayerSpecification,
  type Map as ChartMap,
} from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';
import type { RasterChart } from './charts';

let installed = false;
const protocol = new Protocol();
export function chartArchive(chart: RasterChart) {
  const url = chart.url.slice('pmtiles://'.length);
  const existing = protocol.get(url);
  if (existing) return existing;
  const archive = new PMTiles(url);
  protocol.add(archive);
  return archive;
}
const base = 'chartforge';

// The server supplies the list beside the app, outside its offline shell.
// Accept only local PMTiles filenames. Never open arbitrary remote archives.
export async function chartforgeSources(
  signal: AbortSignal,
): Promise<RasterChart[]> {
  const response = await fetch('./chartforge.json', {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) return [];
  const entries: unknown = await response.json();
  if (!Array.isArray(entries)) return [];
  const charts: RasterChart[] = [];
  for (const item of entries) {
    if (
      typeof item?.file !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]*\.pmtiles$/.test(item.file) ||
      typeof item.name !== 'string' ||
      !item.name.trim()
    )
      continue;
    const id = 'chartforge:' + item.file;
    if (charts.some((chart) => chart.id === id)) continue;
    charts.push({
      id,
      name: item.name,
      url: 'pmtiles://' + new URL(item.file, location.href).href,
      description: 'Local vector chart · Experimental · Not for navigation',
    });
  }
  return charts;
}

// Z15 archives retain Z18 geometry. MapLibre evaluates this expression at
// the displayed integer zoom. Untagged features (including older charts) pass.
const detailFilter: NonNullable<Extract<LayerSpecification, { type: 'line' }>['filter']> =
  ['<=', ['coalesce', ['get', 'detail_z'], 0], ['zoom']];

const layers: LayerSpecification[] = [
  {
    id: base,
    type: 'fill',
    source: base,
    'source-layer': 'depare',
    paint: {
      'fill-color': [
        'case',
        ['has', 'band'],
        [
          'match',
          ['get', 'band'],
          0,
          '#347bab',
          1,
          '#4790bf',
          2,
          '#5da2cf',
          3,
          '#74b4da',
          4,
          '#89c3e4',
          5,
          '#9bcee9',
          6,
          '#aed9ed',
          7,
          '#bfe1f1',
          8,
          '#cee9f4',
          9,
          '#daedf6',
          '#e1f0f5',
        ],
        [
          'step',
          ['coalesce', ['get', 'drval1'], 10],
          '#a6d7ea',
          5,
          '#d7ebf5',
          10,
          '#e3f1f6',
          20,
          '#eff7fa',
          50,
          '#f7fbfc',
        ],
      ],
      'fill-antialias': false,
    },
  },
  ...(['surface_gap', 'drying', 'wetland', 'land'] as const).map(
    (kind, i): LayerSpecification => ({
      id: base + '-' + kind,
      type: 'fill',
      source: base,
      'source-layer': kind,
      paint: {
        'fill-color': ['#adb9bf', '#81bda3', '#9caf79', '#e9d39b'][i],
        'fill-antialias': false,
      },
    }),
  ),
  {
    id: base + '-contours',
    type: 'line',
    source: base,
    'source-layer': 'contours',
    filter: detailFilter,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': [
        'case',
        ['!', ['has', 'depth_m']],
        '#939fa9',
        ['==', ['%', ['get', 'depth_m'], 5], 0],
        '#285c77',
        '#6594aa',
      ],
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        0.4,
        15,
        0.8,
        18,
        1.15,
      ],
    },
  },
  {
    id: base + '-shore',
    type: 'line',
    source: base,
    'source-layer': 'coastline',
    paint: { 'line-width': 1.2, 'line-color': '#766441' },
  },
  {
    id: base + '-limits',
    type: 'line',
    source: base,
    'source-layer': 'limits',
    paint: { 'line-color': '#9e4a87', 'line-dasharray': [3, 3] },
  },
  {
    id: base + '-tides',
    type: 'line',
    source: base,
    'source-layer': 'tidal_stream',
    paint: { 'line-color': '#82397a', 'line-width': 1.3 },
  },
  {
    id: base + '-islets',
    type: 'circle',
    source: base,
    'source-layer': 'islets',
    paint: {
      'circle-color': '#e9d39b',
      'circle-radius': 3,
      'circle-stroke-width': 1,
      'circle-stroke-color': '#766441',
    },
  },
  {
    id: base + '-seamarks',
    type: 'circle',
    source: base,
    'source-layer': 'seamark',
    filter: detailFilter,
    paint: {
      'circle-color': '#274148',
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 1.5, 18, 3],
      'circle-stroke-width': 1,
      'circle-stroke-color': [
        'match',
        ['get', 'class'],
        'rock',
        '#e95753',
        'reef',
        '#c6da30',
        '#fff',
      ],
    },
  },
  ...(['names', 'current', 'soundings'] as const).map(
    (kind): LayerSpecification => ({
      id: base + '-' + kind,
      type: 'symbol',
      source: base,
      'source-layer': kind,
      ...(kind === 'soundings' ? { filter: detailFilter } : {}),
      layout: {
        'text-field':
          kind === 'soundings'
            ? ['to-string', ['get', 'depth_m']]
            : ['get', 'text'],
        'text-font': ['sans-serif'],
        'text-size': kind === 'soundings' ? 11 : 13,
        'text-padding': kind === 'soundings' ? 6 : 3,
        'text-max-width': 14,
      },
      paint: {
        'text-color': kind === 'current' ? '#82397a' : '#133f52',
        'text-halo-color': '#ffffff',
        'text-halo-width': 1.4,
      },
    }),
  ),
];

export function showVector(map: ChartMap, chart: RasterChart) {
  if (!installed) {
    addProtocol('pmtiles', protocol.tile);
    installed = true;
  }
  const source = chart.id;
  const id = (layer: LayerSpecification) =>
    source + layer.id.slice(base.length);
  const remove = () => {
    for (const layer of layers)
      if (map.getLayer(id(layer))) map.removeLayer(id(layer));
    if (map.getSource(source)) map.removeSource(source);
  };
  try {
    map.addSource(source, { type: 'vector', url: chart.url });
    for (const layer of layers) {
      if ('source' in layer)
        map.addLayer({ ...layer, id: id(layer), source }, 'detail-end');
    }
    return remove;
  } catch (error) {
    remove();
    throw error;
  }
}

export function dimVector(map: ChartMap, source: string, dim: boolean) {
  for (const layer of layers) {
    const id = source + layer.id.slice(base.length);

    const opacity =
      layer.type === 'symbol'
        ? 'text-opacity'
        : layer.type === 'circle'
          ? 'circle-opacity'
          : layer.type === 'line'
            ? 'line-opacity'
            : 'fill-opacity';
    const coastline = ['land', 'wetland', 'drying', 'shore'].includes(
      layer.id.slice(base.length + 1),
    );
    if (!coastline && map.getLayer(id))
      map.setPaintProperty(id, opacity, dim ? 0.28 : 1);
  }
}
