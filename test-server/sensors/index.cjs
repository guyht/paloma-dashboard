// Fixed bench inputs complement the upstream simulator's moving voyage.
module.exports = (app) => {
  const id = 'paloma-test-sensors';
  let timer;
  function publish() {
    app.handleMessage(id, {
      updates: [
        {
          timestamp: new Date().toISOString(),
          values: [
            { path: 'environment.depth.belowKeel', value: 8.2 },
            { path: 'electrical.batteries.house.voltage', value: 28.2 },
          ],
        },
      ],
    });
  }
  return {
    id,
    name: 'Paloma bench inputs',
    description: 'Simulated sounder and house voltage',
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
