import type {
  Map as ChartMap,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { RasterChart } from './charts';

export const openWaters: RasterChart = {
  id: 'open-waters-seamap',
  name: 'Open Waters',
  url: 'https://tiles.openwaters.io/seamap/style.json',
};

// Fixed insertion points keep late arrivals below weather, routes and traffic.
// A transparent background has no tiles or geometry of its own.
export function installChartSlots(map: ChartMap) {
  for (const id of ['base-end', 'detail-end', 'marks-end']) {
    map.addLayer({
      id,
      type: 'background',
      paint: { 'background-opacity': 0 },
    });
  }
}

const trusted = (url: string) =>
  /^https:\/\/tiles\.(?:openwaters\.io|versatiles\.org)\//.test(url);

export async function loadOpenWaters(signal: AbortSignal) {
  const response = await fetch(openWaters.url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw Error('Open Waters style unavailable');
  const style: StyleSpecification = await response.json();
  if (
    style.version !== 8 ||
    !Array.isArray(style.layers) ||
    !style.sources?.seamap
  )
    throw Error('Invalid Open Waters style');
  return style;
}

// Seamap already styles OpenSeaMap features. Split those layers out rather
// than superimposing a second copy of the buoys, lights and restricted areas.
export function isMark(layer: LayerSpecification) {
  return (
    'source' in layer &&
    layer.source === 'seamap' &&
    'source-layer' in layer &&
    ['seamark', 'light'].includes(layer['source-layer'] ?? '')
  );
}

export function mountWaters(
  map: ChartMap,
  style: StyleSpecification,
  group: 'base' | 'marks',
) {
  const mounted: string[] = [];
  const sources = new Set<string>();
  const remove = () => {
    for (const id of mounted) if (map.getLayer(id)) map.removeLayer(id);
    // Land and marks share one Seamap tile pyramid. Retain it if the other
    // group still uses it, including when switching the base to a raster.
    const used = new Set(
      map.getLayersOrder().map((id) => map.getLayer(id)?.source),
    );
    for (const id of sources)
      if (!used.has(id) && map.getSource(id)) map.removeSource(id);
  };
  try {
    if (Array.isArray(style.sprite)) {
      for (const { id, url } of style.sprite) {
        if (trusted(url) && !map.getSprite().some((s) => s.id === id))
          map.addSprite(id, url);
      }
    }
    for (const layer of style.layers) {
      if (
        isMark(layer) !== (group === 'marks') ||
        layer.layout?.visibility === 'none'
      )
        continue;
      const id = 'ow-' + group + '-' + layer.id;
      if (layer.type === 'background') {
        map.addLayer({ ...layer, id }, 'base-end');
      } else {
        if (!('source' in layer) || typeof layer.source !== 'string') continue;
        const spec = style.sources[layer.source];
        if (!spec || (spec.type !== 'vector' && spec.type !== 'raster-dem'))
          continue;
        if (
          (spec.url && !trusted(spec.url)) ||
          spec.tiles?.some((url) => !trusted(url))
        )
          throw Error('Unsupported Open Waters tile host');
        const source = 'ow-source-' + layer.source;
        if (!map.getSource(source)) map.addSource(source, spec);
        sources.add(source);
        map.addLayer({ ...layer, id, source }, group + '-end');
      }
      mounted.push(id);
    }
    if (!sources.size) throw Error('No matching Open Waters data');
    return remove;
  } catch (error) {
    remove();
    throw error;
  }
}
