import type { Map } from 'maplibre-gl';

export function installChartLayers(chart: Map) {
  function addCollection(id: string) {
    chart.addSource(id, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  addCollection('watch-zone');
  chart.addLayer({
    id: 'watch-fill',
    type: 'fill',
    source: 'watch-zone',
    paint: { 'fill-color': ['case', ['==', ['get', 'outside'], true], '#cf4b39', '#db9335'], 'fill-opacity': 0.16 },
  });
  addCollection('watch-swing');
  chart.addLayer({
    id: 'watch-swing',
    type: 'fill',
    source: 'watch-swing',
    paint: { 'fill-color': '#198b7d', 'fill-opacity': 0.42 },
  });
  chart.addLayer({
    id: 'watch-line',
    type: 'line',
    source: 'watch-zone',
    paint: {
      'line-color': ['case', ['==', ['get', 'outside'], true], '#af3525', '#a76008'],
      'line-width': 2,
      'line-dasharray': [4, 3],
    },
  });
  addCollection('traffic-range-rings');
  chart.addLayer({
    id: 'traffic-range-rings',
    source: 'traffic-range-rings',
    type: 'line',
    paint: {
      'line-color': '#6a94a3',
      'line-opacity': 0.9,
      'line-width': 1.25,
      'line-dasharray': [4, 4],
    },
  });
  addCollection('lightning');
  chart.addLayer({
    id: 'lightning',
    type: 'circle',
    source: 'lightning',
    paint: {
      'circle-radius': 5,
      'circle-color': '#ffca4b',
      'circle-stroke-width': 2,
      'circle-stroke-color': '#52361d',
    },
  });
  addCollection('arrival-zone');
  chart.addLayer({
    id: 'arrival-boundary',
    type: 'line',
    source: 'arrival-zone',
    paint: {
      'line-color': '#a12f62',
      'line-width': 2,
      'line-dasharray': [3, 2],
    },
  });
  addCollection('saved-routes');
  chart.addLayer({
    id: 'saved-routes',
    type: 'line',
    source: 'saved-routes',
    paint: {
      'line-color': '#a73166',
      'line-opacity': 0.72,
      'line-width': 2.5,
      'line-dasharray': [3, 2],
    },
  });
  addCollection('route');
  chart.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'route',
    filter: ['==', '$type', 'LineString'],
    paint: { 'line-color': '#da4982', 'line-width': 4 },
  });
  chart.addLayer({
    id: 'route-points',
    type: 'circle',
    source: 'route',
    filter: ['==', '$type', 'Point'],
    paint: {
      'circle-color': '#da4982',
      'circle-radius': ['case', ['boolean', ['get', 'selected'], false], 11, 8],
      'circle-stroke-color': 'white',
      'circle-stroke-width': 2,
    },
  });
  addCollection('saved-track');
  chart.addLayer({
    id: 'saved-track-line',
    filter: ['==', ['geometry-type'], 'LineString'],
    source: 'saved-track',
    type: 'line',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'colour'], 'line-width': 5 },
  });
  chart.addLayer({
    id: 'saved-track-fix',
    source: 'saved-track',
    type: 'circle',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 5,
      'circle-color': ['get', 'colour'],
      'circle-stroke-width': 2,
      'circle-stroke-color': 'white',
    },
  });
  addCollection('recording');
  chart.addLayer({
    id: 'track-history',
    source: 'recording',
    type: 'line',
    filter: ['all', ['==', '$type', 'LineString'], ['!has', 'after']],
    paint: { 'line-color': '#338b83', 'line-width': 3 },
  });
  chart.addLayer({
    id: 'track-after-cursor',
    source: 'recording',
    type: 'line',
    filter: ['==', 'after', true],
    paint: {
      'line-color': '#338b83',
      'line-width': 2,
      'line-opacity': 0.55,
      'line-dasharray': [3, 3],
    },
  });
  chart.addLayer({
    id: 'track-cursor',
    source: 'recording',
    type: 'circle',
    filter: ['==', '$type', 'Point'],
    paint: {
      'circle-color': '#e8aa4a',
      'circle-radius': 7,
      'circle-stroke-color': 'white',
      'circle-stroke-width': 2,
    },
  });
  addCollection('measure');
  chart.addLayer({
    id: 'measure-casing',
    source: 'measure',
    type: 'line',
    filter: ['==', '$type', 'LineString'],
    paint: { 'line-color': '#fff', 'line-width': 4, 'line-opacity': 0.9 },
  });
  chart.addLayer({
    id: 'measure-line',
    source: 'measure',
    type: 'line',
    filter: ['==', '$type', 'LineString'],
    paint: {
      'line-color': '#283d49',
      'line-width': 2,
      'line-dasharray': [3, 2],
    },
  });
  chart.addLayer({
    id: 'measure-points',
    source: 'measure',
    type: 'circle',
    filter: ['==', '$type', 'Point'],
    paint: {
      'circle-radius': 5,
      'circle-color': '#253944',
      'circle-stroke-color': 'white',
      'circle-stroke-width': 2,
    },
  });
  addCollection('laylines');
  for (const tack of ['port', 'starboard']) {
    chart.addLayer({
      id: 'layline-' + tack,
      source: 'laylines',
      type: 'line',
      filter: ['==', 'tack', tack],
      paint: {
        'line-color': tack === 'port' ? '#98436c' : '#206d61',
        'line-width': 2.5,
        'line-dasharray': tack === 'port' ? [5, 2] : [1, 2],
      },
    });
  }
  addCollection('traffic-vectors');
  chart.addLayer({
    id: 'traffic-vectors',
    source: 'traffic-vectors',
    type: 'line',
    filter: ['==', 'kind', 'course'],
    paint: {
      'line-color': '#337f80',
      'line-width': 2.5,
    },
  });
  chart.addLayer({
    id: 'traffic-heading-vectors',
    source: 'traffic-vectors',
    type: 'line',
    filter: ['==', 'kind', 'heading'],
    paint: {
      'line-color': '#426270',
      'line-width': 2,
      'line-dasharray': [3, 2],
    },
  });
  chart.addLayer({
    id: 'traffic-vector-endpoints',
    source: 'traffic-vectors',
    type: 'circle',
    filter: ['==', 'kind', 'endpoint'],
    paint: {
      'circle-color': ['case', ['boolean', ['get', 'offScale'], false], 'rgba(0,0,0,0)', '#337f80'],
      'circle-radius': 3,
      'circle-stroke-color': ['case', ['boolean', ['get', 'offScale'], false], '#236365', '#daf1ec'],
      'circle-stroke-width': 1,
    },
  });
  addCollection('prediction');
  chart.addLayer({
    id: 'prediction',
    source: 'prediction',
    type: 'line',
    paint: {
      'line-color': '#173c44',
      'line-width': 2,
      'line-dasharray': [4, 3],
    },
  });
}
