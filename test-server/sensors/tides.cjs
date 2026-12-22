// Harmonic fixture for the Colón simulator. All heights use one synthetic datum.
const station = {
  id: 'bench/colon',
  name: 'Colón · simulated station',
  longitude: -79.9,
  latitude: 9.36,
  predictions: true,
  attribution: 'Paloma simulator · synthetic tide prediction',
};
const stations = [
  station,
  {
    ...station,
    id: 'bench/portobelo',
    name: 'Portobelo · simulated station',
    longitude: -79.65,
    latitude: 9.55,
  },
];
const interval = 15 * 60000;
const halfPeriod = 6 * 3600000;
const height = (time) => 1.6 + 1.1 * Math.cos((Math.PI * time) / halfPeriod);

module.exports = function tideRoutes(router) {
  const base = '/weather/tides/stations';
  router.get(base, (_req, res) => res.json(stations));
  router.get(base + '/bench/:site/:resource', (req, res) => {
    const station = stations.find((s) => s.id === 'bench/' + req.params.site);
    if (!station) return res.sendStatus(404);
    const offset = station.id === 'bench/portobelo' ? 3600000 : 0;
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
          level: height(time - offset),
        });
      return res.json({ ...result, timeline });
    }
    if (req.params.resource === 'extremes') {
      const extremes = [];
      for (
        let time =
          Math.ceil((start - offset) / halfPeriod) * halfPeriod + offset;
        time <= end;
        time += halfPeriod
      ) {
        const high = ((time - offset) / halfPeriod) % 2 === 0;
        extremes.push({
          time: new Date(time).toISOString(),
          level: height(time - offset),
          high,
          low: !high,
        });
      }
      return res.json({ ...result, extremes });
    }
    res.sendStatus(404);
  });
};
