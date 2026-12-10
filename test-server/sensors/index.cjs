// Fixed bench inputs complement the upstream simulator's moving voyage.
module.exports = (app) => {
  const id = 'paloma-test-sensors';
  let timer;
  const started = Date.now();
  function publish() {
    const now = Date.now();
    const elapsed = ((now - started) / 1000) % 480;
    const arrival = new Date(now + (480 - elapsed) * 1000).toISOString();
    app.handleMessage(id, {
      context: 'vessels.urn:mrn:imo:mmsi:999000001',
      updates: [
        {
          timestamp: new Date().toISOString(),
          values: [
            { path: 'name', value: 'Crossing simulator' },
            { path: 'sensors.ais.class', value: 'A' },
            { path: 'design.length', value: { overall: 38.5 } },
            { path: 'design.beam', value: 9.4 },
            { path: 'navigation.state', value: 'motoring' },
            { path: 'navigation.rateOfTurn', value: 0 },
            { path: 'navigation.destination.commonName', value: 'Big Bay' },
            {
              path: 'navigation.destination.eta',
              value: arrival,
            },
            { path: 'design.draft', value: { current: 3.2, maximum: 3.8 } },
            {
              path: 'navigation.position',
              value: {
                longitude: -79.888 - elapsed * 0.00004,
                latitude: 9.375,
              },
            },
            { path: 'navigation.speedOverGround', value: 4.4 },
            {
              path: 'navigation.courseOverGroundTrue',
              value: (3 * Math.PI) / 2,
            },
          ],
        },
      ],
    });
    if (process.env.PALOMA_MOORED_CONTACT === '1') {
      app.handleMessage(id, {
        context: 'vessels.urn:mrn:imo:mmsi:999000002',
        updates: [
          {
            timestamp: new Date(now).toISOString(),
            values: [
              { path: 'name', value: 'Harbour launch simulator' },
              { path: 'sensors.ais.class', value: 'B' },
              { path: 'navigation.state', value: 'moored' },
              {
                path: 'navigation.position',
                value: { longitude: -79.925, latitude: 9.361 },
              },
              { path: 'navigation.speedOverGround', value: 0 },
            ],
          },
        ],
      });
    }
    app.handleMessage(id, {
      updates: [
        {
          timestamp: new Date().toISOString(),
          values: [
            { path: 'environment.depth.belowKeel', value: 8.2 },
            { path: 'environment.outside.temperature', value: 297.95 },
            { path: 'environment.water.temperature', value: 307.55 },
            { path: 'environment.outside.relativeHumidity', value: 0.69 },
            { path: 'electrical.batteries.house.voltage', value: 28.2 },
            ...(process.env.PALOMA_POWER_SENSORS === '1' ? [
              { path: 'electrical.batteries.house.capacity.stateOfCharge', value: 1 },
              { path: 'electrical.solar.deck.power', value: 108 },
            ] : []),
          ],
        },
      ],
    });
  }
  return {
    id,
    registerWithRouter(router) {
      require('./weather.cjs')(router);
      require('./tides.cjs')(router);
    },
    name: 'Paloma bench inputs',
    description: 'Simulated depth, climate, house voltage and AIS traffic',
    schema: { type: 'object', properties: {} },
    start() {
      publish();
      timer = setInterval(publish, 1000);
    },
    stop() {
      clearInterval(timer);
    },
  };
};
