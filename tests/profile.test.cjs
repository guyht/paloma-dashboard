const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const config = require('../public/boat.default.json');
const schema = require('../public/boat.schema.json');

test('profile covers exactly the supported items and bindings', () => {
  assert.deepEqual(Object.keys(config.items), schema.properties.items.required);
  for (const [name, item] of Object.entries(config.items)) {
    const signals = schema.properties.items.properties[name].properties.signals;
    assert.deepEqual(Object.keys(item.signals), signals.required);
    for (const signal of Object.values(item.signals)) {
      assert.match(signal.path, new RegExp(schema.$defs.signal.properties.path.pattern));
    }
  }
});

test('disabled, wrong-source and ambiguous readings do not satisfy a pinned binding', () => {
  const ctx = vm.createContext({BoatProfile:{bindings:{depth:{path:'navigation.example',source:'fixture.depth'}}}});
  vm.runInContext(fs.readFileSync(require.resolve('../public/bindings.js'),'utf8'),ctx);
  assert.equal(ctx.Paloma.accept('solarW','fixture.depth'),false);
  assert.equal(ctx.Paloma.accept('depth','other'),false);
  assert.equal(ctx.Paloma.accept('depth','fixture.depth'),true);
  const now = Date.now(), timestamp = new Date(now).toISOString();
  assert.equal(ctx.Paloma.snapshot('depth',{value:20,timestamp,$source:'other'},now),null);
  assert.equal(ctx.Paloma.snapshot('depth',{values:{'fixture.depth':{value:7,timestamp}}},now).v,7);
});
