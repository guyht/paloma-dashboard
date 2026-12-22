// Deterministic regional forecast grid for the simulator only.
const fields = [
  'wind',
  'gust',
  'wave',
  'wavePeriod',
  'waveDirection',
  'swell',
  'swellPeriod',
  'swellDirection',
  'pressure',
  'precip',
  'temp',
  'sst',
  'cloud',
  'current',
];
module.exports = function weatherRoutes(router) {
  const issued = Math.floor(Date.now() / 10800000) * 10800000;
  router.get('/weather/manifest.json', (_req, res) => {
    const layers = {};
    for (const field of fields)
      layers[field] = {
        bounds: [-81, 8.8, -79, 10.2],
        width: 20,
        height: 16,
        run: new Date(issued).toISOString(),
        frames: Array.from({ length: 17 }, (_, i) => ({
          valid: new Date(issued + i * 10800000).toISOString(),
          url: field + '/' + i + '.json',
        })),
      };
    const observed = Math.floor(Date.now() / 60000) * 60000;
    layers.lightning = {
      bounds: [-81, 8.8, -79, 10.2],
      frames: Array.from({ length: 97 }, (_, index) => {
        const time = observed - (96 - index) * 900000;
        return { valid: new Date(time).toISOString(), url: 'observations/' + time + '.json' };
      }),
    };
    const scan = Math.floor(observed / 600000) * 600000;
    layers.radar = {
      bounds: [-81, 8.8, -79, 10.2],
      width: 20,
      height: 16,
      maxAgeMinutes: 30,
      frames: [{ valid: new Date(scan).toISOString(), url: 'radar/' + scan + '.json' }],
    };
    layers.satellite = {
      bounds: [-81, 8.8, -79, 10.2],
      minzoom: 7,
      maxzoom: 7,
      maxAgeMinutes: 30,
      attribution: 'Simulated cloud imagery',
      frames: [
        {
          valid: new Date(scan).toISOString(),
          url: 'satellite/' + scan + '/{z}/{x}/{y}.png',
        },
      ],
    };
    res.json({
      v: 1,
      source: 'Simulated coastal forecast',
      maxAgeMinutes: 720,
      layers,
    });
  });
  router.get('/weather/satellite/:scan/:z/:x/:y.png', (req, res) => {
    const { scan, z, x, y } = req.params;
    if (
      !/^\d{13}$/.test(scan) ||
      Number(scan) > Date.now() ||
      Date.now() - Number(scan) > 1800000 ||
      z !== '7' ||
      x !== '35' ||
      y !== '60'
    )
      return res.sendStatus(404);
    res.sendFile(require('node:path').join(__dirname, 'satellite.png'));
  });
  router.get('/weather/observations/:time.json', (req, res) => {
    const observed = Number(req.params.time);
    if (
      !Number.isSafeInteger(observed) ||
      observed < Date.now() - 86400000 - 900000 ||
      observed > Date.now()
    )
      return res.sendStatus(404);
    res.json({
      points: [
        [-79.969, 9.422, new Date(observed - 180000).toISOString()],
        [-79.843, 9.405, new Date(observed - 60000).toISOString()],
      ],
    });
  });
  router.get('/weather/radar/:scan.json', (req, res) => {
    const scan = Number(req.params.scan);
    const age = Date.now() - scan;
    if (!Number.isSafeInteger(scan) || age < 0 || age >= 1800000)
      return res.sendStatus(404);
    const values = Array.from({ length: 320 }, (_, i) =>
      Math.max(0, 48 - 8 * Math.hypot(i % 20 - 10, Math.floor(i / 20) - 8)),
    );
    res.json({ values });
  });
  router.get('/weather/:field/:frame.json', (req, res) => {
    const { field, frame } = req.params;
    if (!fields.includes(field) || !/^([0-9]|1[0-6])$/.test(frame))
      return res.sendStatus(404);
    const values = Array.from({ length: 320 }, (_, i) => {
      const t =
        (Math.sin((i % 20) / 7 + Number(frame) / 3) +
          Math.cos(Math.floor(i / 20) / 5) +
          2) /
        4;
      return {
        wind: 6 + 24 * t,
        gust: 10 + 30 * t,
        wave: 0.3 + 2 * t,
        wavePeriod: 4 + 2 * t,
        waveDirection: 230 + 35 * t,
        swell: 0.2 + 1.4 * t,
        swellPeriod: 8 + 4 * t,
        swellDirection: 275 + 20 * t,
        pressure: 1005 + 15 * t,
        precip: 5 * t,
        temp: 24 + 7 * t,
        sst: 27 + 2 * t,
        cloud: 100 * t,
        current: 1.5 * t,
      }[field];
    });
    res.json(
      field === 'wind' || field === 'current'
        ? { values, north: values.map((v) => v * 0.35) }
        : { values },
    );
  });
};
