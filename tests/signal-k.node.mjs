import assert from 'node:assert/strict';
import test from 'node:test';
import { vesselConnection } from '../src/signal-k.ts';

const helm = 'https://paloma-server.manee-beaufort.ts.net/paloma-dashboard/';
const boat = 'https://paloma.manee-beaufort.ts.net:3000';
test('OpenPlotter uses one read-only origin for REST, watch and subscriptions', async t => {
  const sk = vesselConnection(true);
  const get = t.mock.method(globalThis, 'fetch', async () => new Response());
  assert.equal(sk.stream(helm).href, 'wss://paloma.manee-beaufort.ts.net:3000/signalk/v1/stream?subscribe=none');
  const signal = new AbortController().signal;
  for (const path of ['/signalk/v1/api/self','/signalk/v2/api/history/values?resolution=10','/plugins/hoekens-anchor-alarm/sessions']) {
    await sk.request(path, {signal, headers:{Authorization:'unused'}});
    const [url, options] = get.mock.calls.at(-1).arguments;
    assert.equal(url.href, boat + path);
    assert.equal(options.signal, signal);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers,undefined);
  }
  for (const method of ['PUT','DELETE','post','PATCH']) {
    await assert.rejects(sk.request('/signalk/v2/api/resources/routes', {method}), /read-only/);
  }
  for (const path of ['//other.invalid/signalk/','/weather/manifest.json','/signalk/../other']) {
    await assert.rejects(sk.request(path), /endpoint/);
  }
  assert.equal(get.mock.callCount(),3);
});
test('normal builds preserve same-origin requests and local simulator streaming', async t => {
  const sk = vesselConnection(false);
  const get = t.mock.method(globalThis,'fetch', async () => new Response());
  assert.equal(sk.stream('http://localhost:5173/').href,'ws://localhost:5173/signalk/v1/stream?subscribe=none');
  assert.equal(sk.stream(helm).hostname, new URL(helm).hostname);
  const path='/signalk/v2/api/resources/waypoints/demo';
  await sk.request(path, {method:'PUT'});
  assert.deepEqual(get.mock.calls[0].arguments,[path,{method:'PUT'}]);
});
