// Harmonic fixture for the Colón simulator. All heights use one synthetic datum.
const station = {
  id: 'bench/colon',
  name: 'Colón · simulated station',
  longitude: -79.9,
  latitude: 9.36,
  predictions: true,
  attribution: 'Paloma simulator · synthetic tide prediction',
};
const interval = 15 * 60000;
const halfPeriod = 6 * 3600000;
const height = (time) => 1.6 + 1.1 * Math.cos((Math.PI * time) / halfPeriod);

module.exports = function tideRoutes(router) {
  const base = '/weather/tides/stations';
  router.get(base, (_req, res) => res.json([station]));
  router.get(base + '/bench/colon/:resource', (req, res) => {
    const start = Date.parse(req.query.start),
      end = Date.parse(req.query.end);
    if (
      req.query.units !== 'meters' ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      end - start > 72 * 3600000
    )
      return res.sendStatus(400);
    const result = { station, units: 'meters', datum: 'Simulated chart datum' };
    if (req.params.resource === 'timeline') {
      const timeline = [];
      for (
        let time = Math.floor(start / interval) * interval;
        time <= Math.ceil(end / interval) * interval;
        time += interval
      )
        timeline.push({
          time: new Date(time).toISOString(),
          level: height(time),
        });
      return res.json({ ...result, timeline });
    }
    if (req.params.resource === 'extremes') {
      const extremes = [];
      for (
        let time = Math.ceil(start / halfPeriod) * halfPeriod;
        time <= end;
        time += halfPeriod
      ) {
        const high = (time / halfPeriod) % 2 === 0;
        extremes.push({
          time: new Date(time).toISOString(),
          level: height(time),
          high,
          low: !high,
        });
      }
      return res.json({ ...result, extremes });
    }
    res.sendStatus(404);
  });
};
