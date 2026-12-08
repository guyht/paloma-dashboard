import test from 'node:test';
import assert from 'node:assert/strict';
import { chartRequest } from '../src/chart-protocol.ts';

// MapLibre normalises a custom-scheme tile URL before it reaches the protocol
// handler. Chromium 124 on the helm delivered 'paloma-raster:/chart-1/12/1/2',
// where new URL(url).hostname is '' and the source id is lost: every tile then
// threw 'Chart source changed' and the chart never painted. Both spellings of
// the same tile must resolve to the same request.
test('both spellings of a tile URL resolve the source id and coordinates', () => {
  const expected = { id: 'chart-1', z: 12, x: 3440, y: 1700 };
  for (const url of [
    'paloma-raster://chart-1/12/3440/1700',
    'paloma-raster:/chart-1/12/3440/1700',
    'paloma-raster:chart-1/12/3440/1700',
    'paloma-raster:///chart-1/12/3440/1700',
  ]) assert.deepEqual(chartRequest(url), expected, url);
});

test('ids survive the round trip and stay case-sensitive', () => {
  assert.equal(chartRequest('paloma-raster:/chart-42/0/0/0').id, 'chart-42');
  assert.equal(chartRequest('paloma-raster:/Chart-7/3/1/2').id, 'Chart-7');
});

test('malformed tile URLs are rejected instead of fetching something', () => {
  for (const url of [
    'paloma-raster://chart-1/12/3440',        // truncated
    'paloma-raster://chart-1/a/3440/1700',     // non-numeric zoom
    'paloma-raster:///12/3440/1700',           // no id
    'paloma-raster://chart-1/',                // nothing after the id
    '',
  ]) assert.equal(chartRequest(url), null, url);
});
