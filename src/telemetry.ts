import { leg } from './routes.svelte';
import { signalK } from './signal-k';
import { energyPaths } from './house-energy';
import { aisRemoveAfter } from './ais-lifetime';

export const depthPath = 'environment.depth.belowKeel';
export const houseChargePath = 'electrical.batteries.house.capacity.stateOfCharge';
export const apparentAnglePath = 'environment.wind.angleApparent';
export const windDirectionPath = 'environment.wind.directionTrue';
export const solarOutput = /^electrical\.solar\.([^.]+)\.(power|panelPower)$/;
type InstrumentGroup = { title: string; channels: readonly (readonly [string, string, string])[] };

export const previousHumidityPath = 'environment.outside.humidity';
function climateGroup(humidityPath: string) {
  return {
    title: 'Climate',
    channels: [
      ['Air temperature', 'environment.outside.temperature', '°C'],
      ['Water temperature', 'environment.water.temperature', '°C'],
      ['Humidity', humidityPath, '%'],
    ],
  } as const;
}
export const instrumentGroups = [
  {
    title: 'Wind',
    channels: [
      ['True wind', 'environment.wind.speedTrue', 'kn'],
      ['Apparent wind', 'environment.wind.speedApparent', 'kn'],
      ['Wind from', windDirectionPath, '°T'],
      ['Apparent wind angle', apparentAnglePath, '° relative'],
    ],
  },
  {
    title: 'Navigation',
    channels: [
      ['Speed over ground', 'navigation.speedOverGround', 'kn'],
      ['Course over ground', 'navigation.courseOverGroundTrue', '°T'],
      ['Heading', 'navigation.headingTrue', '°T'],
    ],
  },
  {
    title: 'Water',
    channels: [
      ['Depth below keel', depthPath, 'm'],
    ],
  },
  {
    title: 'House power',
    channels: [
      ['House voltage', 'electrical.batteries.house.voltage', 'V'],
      ['Charge current', 'electrical.batteries.house.current', 'A'],
      ['Battery charge', houseChargePath, '%'],
    ],
  },
  climateGroup('environment.outside.relativeHumidity'),
] as const;
export function visibleInstrumentGroups(readings: Record<string, unknown>, includeControllers = true) {
  const groups: readonly InstrumentGroup[] = previousHumidityPath in readings && !('environment.outside.relativeHumidity' in readings)
    ? instrumentGroups.map(group => group.title === 'Climate' ? climateGroup(previousHumidityPath) : group)
    : instrumentGroups;
  const solar = !includeControllers ? [] : Object.keys(readings).sort().flatMap(path => {
    const match = solarOutput.exec(path);
    return match ? [[`${match[2] === 'panelPower' ? 'Panel' : 'Solar'} · ${match[1]}`, path, 'W'] as const] : [];
  });
  const visible = groups.filter(group =>
    group.title !== 'Climate' || group.channels.some(([, path]) => path in readings),
  );
  if (!solar.length) return visible;
  return visible.map(group => group.title === 'House power'
    ? { ...group, channels: [...group.channels, ...solar] }
    : group,
  );
}
export const positionPath = 'navigation.position';
export const crossTrackPaths = [
  ['Great circle', 'navigation.courseGreatCircle.crossTrackError'],
  ['Rhumb line', 'navigation.courseRhumbline.crossTrackError'],
] as const;
const paths = [
  'design.draft',
  'design.bowAnchorRollerHeight',
  'environment.outside.dewPointTemperature',
  previousHumidityPath,
  ...crossTrackPaths.map(([, path]) => path),
  positionPath,
  'electrical.batteries.house.power',
  ...energyPaths,
  ...instrumentGroups.flatMap((group) =>
    group.channels.map(([, path]) => path),
  ),
];
export interface Sample {
  source?: string;
  value: unknown;
  time: number;
}
export type Samples = Record<string, Sample>;
// Multiple receivers can publish own-ship motion. A different GPS may send a
// newer spike (or null) between two fixes. Prefer motion from the receiver
// providing the current position, including an explicitly unknown COG.
const motionPaths = ['navigation.speedOverGround', 'navigation.courseOverGroundTrue'];
export const trackEstimate = 'GPS track estimate';
export class FixMotion {
  private fixes: Sample[] = [];
  constructor(private readonly openPlotter = false) {}

  private sources = new Map<string, Samples>();
  record(path: string, sample: Sample) {
    if (!sample.source || !motionPaths.includes(path)) return;
    const values = this.sources.get(sample.source) ?? {};
    if (sample.time < (values[path]?.time ?? 0)) return;
    values[path] = sample;
    this.sources.set(sample.source, values);
  }
  select(samples: Samples, now: number) {
    const fix = samples[positionPath];
    const paired = fix?.source && this.sources.get(fix.source);
    if (!fix || now - fix.time >= 10000) return samples;
    for (const path of motionPaths) {
      const reading = paired && paired[path];
      if (reading && now - reading.time < 10000) samples[path] = reading;
    }
    // On Paloma's temporary OpenPlotter feed the Victron receiver sometimes
    // suppresses Pepwave SOG/COG entirely, even as Pepwave fixes continue.
    // In that case derive motion only from this same GPS track. Never apply
    // this receiver-specific fallback to other boats or to AIS targets.
    const here = coordinates(fix.value);
    if (!this.openPlotter || fix.source !== 'pepwave_gps.GP' || !here) {
      this.fixes = [];
      return samples;
    }
    const last = this.fixes.at(-1);
    if (!last || fix.time < last.time || fix.time - last.time > 4000) this.fixes = [];
    if (last?.time !== fix.time) {
      this.fixes.push(fix);
      while (this.fixes[0].time < fix.time - 8000) this.fixes.shift();
    }
    const [sog, cog] = motionPaths;
    const other = 'venus.com.victronenergy.gps.0';
    if (samples[sog]?.source !== other && samples[cog]?.source !== other) return samples;
    const first = this.fixes[0];
    const elapsed = (fix.time - first.time) / 1000;
    const measured = elapsed >= 3 ? leg(coordinates(first.value)!, here) : undefined;
    const speed = measured ? measured.nm * 1852 / elapsed : null;
    const estimate = (value: number | null) => ({time:fix.time, source:trackEstimate, value});
    if (samples[sog]?.source === other) samples[sog] = estimate(speed);
    if (samples[cog]?.source === other)
      samples[cog] = estimate(measured && speed !== null && speed >= 0.5 * 1852 / 3600
        ? measured.bearing * Math.PI / 180 : null);
    return samples;
  }
}

const trafficIdentityPaths = [
  'name',
  'mmsi',
  'design.length',
  'design.beam',
  'design.draft',
  'design.aisShipType',
  'sensors.ais.class',
  'communication.callsignVhf',
] as const;
const trafficPaths = new Set<string>([
  ...trafficIdentityPaths,
  'design.aisShipType.name',
  'navigation.state',
  'navigation.rateOfTurn',
  'navigation.destination.commonName',
  'navigation.destination.eta',
  'navigation.headingTrue',
  'navigation.position',
  'navigation.speedOverGround',
  'navigation.courseOverGroundTrue',
]);
const ownPaths = [
  ...new Set(paths.filter(path => !trafficPaths.has(path))),
  'electrical.solar.*.yieldToday',
  'electrical.solar.*.power',
  'electrical.solar.*.panelPower',
];

function subscription(context: string, requested: Iterable<string>) {
  return JSON.stringify({
    context,
    subscribe: Array.from(requested, path => ({ path, policy: 'instant' })),
  });
}

function trafficIdentity(body: unknown): Samples {
  const fields: Samples = {};
  for (const path of trafficIdentityPaths) {
    let node = body;
    for (const part of path.split('.')) {
      node = typeof node === 'object' && node && Object.hasOwn(node, part)
        ? (node as Record<string, unknown>)[part] : undefined;
    }
    if (node && typeof node === 'object' && Object.hasOwn(node, 'value'))
      node = (node as { value: unknown }).value;
    if (node !== undefined && node !== null) fields[path] = { value: node, time: 0 };
  }
  return fields;
}

function updateSource(update: { $source?: unknown; source?: { label?: unknown } }) {
  return [update.$source, update.source?.label].find(
    (value): value is string => typeof value === 'string' && !!value.trim(),
  )?.trim();
}

export function formatReading(value: unknown, unit: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (unit === '° relative') {
    if (Math.abs(value) > Math.PI) return '—';
    const degrees = Math.round(Math.abs(value) * 180 / Math.PI);
    if (degrees === 0 || degrees === 180) return degrees + '°';
    return degrees + (value < 0 ? '° P' : '° S');
  }
  if (unit === '°T')
    return String(((Math.round((value * 180) / Math.PI) % 360) + 360) % 360);
  if (unit === '°C') return value >= 0 ? (value - 273.15).toFixed(1) : '—';
  if (unit === '%') return value >= 0 && value <= 1 ? String(Math.round(value * 100)) : '—';
  if (unit === 'kn') return ((value * 3600) / 1852).toFixed(1);
  return unit ? value.toFixed(1) : String(value);
}
export function coordinates(value: unknown): [number, number] | undefined {
  const p = value as { latitude?: number; longitude?: number } | null;
  if (
    typeof p?.latitude === 'number' &&
    Math.abs(p.latitude) <= 90 &&
    typeof p.longitude === 'number' &&
    Math.abs(p.longitude) <= 180
  )
    return [p.longitude, p.latitude];
}
interface DeltaUpdate {
  timestamp: string;
  $source?: unknown;
  source?: { label?: unknown };
  values: { path: string; value: unknown }[];
}

function readDelta(data: unknown): { context: string; updates: DeltaUpdate[] } | undefined {
  if (typeof data !== 'string') return;
  let message;
  try {
    message = JSON.parse(data);
  } catch {
    return;
  }
  if (typeof message?.context !== 'string' || !Array.isArray(message.updates)) return;
  const updates: DeltaUpdate[] = [];
  for (const update of message.updates) {
    if (typeof update?.timestamp !== 'string' || !Array.isArray(update.values)) continue;
    const values = update.values.filter((field: { path?: unknown } | null) =>
      typeof field?.path === 'string' && Object.hasOwn(field, 'value'),
    );
    if (values.length) updates.push({ ...update, values });
  }
  if (updates.length) return { context: message.context, updates };
}

export function connect(
  onChange: (values: Samples, vessel: string) => void,
  onStatus: (s: string) => void,
  onTraffic: (values: Record<string, Samples>) => void,
  onSounding: (sample: Sample) => void,
) {
  let vesselId: string | undefined;
  let samples: Samples = {};
  let motion = new FixMotion(signalK.readOnly);
  let traffic: Record<string, Samples> = {};
  let identities = new Map<string, Samples>();
  let attemptedIdentities = new Set<string>();
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout>;
  let trafficFlush: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const signal = controller.signal;
  function accept(path: string, value: unknown, timestamp?: string, source?: string) {
    const time = Date.parse(timestamp ?? '');
    if (
      (paths.includes(path) || solarOutput.test(path) || /^electrical\.solar\.[^.]+\.yieldToday$/.test(path)) &&
      Number.isFinite(time) &&
      time <= Date.now() + 2000
    ) {
      const sample = { value, time, source };
      motion.record(path, sample);
      if (time < (samples[path]?.time ?? 0)) return;
      samples[path] = sample;
      if (path === depthPath) onSounding(samples[path]);
    }
  }
  function timeOfLatest(values: Samples) {
    return Math.max(0, ...Object.values(values).map((v) => v.time));
  }
  function publishTraffic() {
    if (trafficFlush !== undefined) return;
    trafficFlush = setTimeout(() => {
      trafficFlush = undefined;
      const now = Date.now();
      for (const [key, values] of Object.entries(traffic)) {
        const time = values['navigation.position']?.time ?? timeOfLatest(values);
        if (now - time >= aisRemoveAfter) delete traffic[key];
      }
      const frame = { ...traffic };
      for (const id of Object.keys(frame)) {
        const fields = identities.get(id);
        if (fields) frame[id] = { ...fields, ...frame[id] };
      }
      onTraffic(frame);
    }, 1000);
  }
  async function inspectContact(id: string) {
    if (!id.startsWith('vessels.') || id === vesselId || !Object.hasOwn(traffic, id) || attemptedIdentities.has(id)) return;
    const cache = identities;
    attemptedIdentities.add(id);
    const resource = encodeURIComponent(id.slice('vessels.'.length));
    try {
      const response = await signalK.request('/signalk/v1/api/vessels/' + resource, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      });
      if (!response.ok) return;
      const fields = trafficIdentity(await response.json());
      if (signal.aborted || cache !== identities || !Object.keys(fields).length) return;
      cache.set(id, fields);
      publishTraffic();
    } catch {
      // Streamed identity remains available when this optional resource fails.
    }
  }
  function reconnect() {
    if (signal.aborted) return;
    onStatus('Disconnected');
    retry = setTimeout(start, 1200);
  }
  async function start() {
    try {
      const res = await signalK.request('/signalk/v1/api/self', { signal });
      if (!res.ok) throw Error('Vessel unavailable');
      const self = await res.json();
      if (signal.aborted) return;
      if (typeof self !== 'string' || !self) throw Error('Vessel identity unavailable');
      if (vesselId !== self) {
        vesselId = self;
        samples = {};
        motion = new FixMotion(signalK.readOnly);
        traffic = {};
        identities = new Map();
        attemptedIdentities = new Set();
        clearTimeout(trafficFlush);
        trafficFlush = undefined;
        onChange({}, self);
        onTraffic({});
      }
      const connection = new WebSocket(signalK.stream(location.href));
      socket = connection;
      connection.onopen = () => {
        connection.send(subscription(self, ownPaths));
        connection.send(subscription('vessels.*', trafficPaths));
      };
      connection.onclose = reconnect;
      connection.onmessage = (event) => {
        const delta = readDelta(event.data);
        if (!delta) return;
        if (delta.context !== self) {
          if (
            typeof delta.context !== 'string' ||
            !delta.context.startsWith('vessels.')
          )
            return;
          let fields = traffic[delta.context] ?? {};
          let changed = false;
          for (const update of delta.updates) {
            const time = Date.parse(update.timestamp);
            const source = updateSource(update);
            for (const field of update.values) {
              if (
                !trafficPaths.has(field.path) ||
                !Number.isFinite(time) ||
                time > Date.now() + 2000 ||
                time < (fields[field.path]?.time ?? 0)
              )
                continue;
              if (!changed) {
                fields = { ...fields };
                changed = true;
              }
              fields[field.path] = { value: field.value, time, source };
            }
          }
          if (changed) {
            traffic[delta.context] = fields;
            publishTraffic();
          }
          return;
        }
        for (const update of delta.updates) {
          const source = updateSource(update);
          for (const field of update.values)
            accept(field.path, field.value, update.timestamp, source);
        }
        onStatus('Connected');
        onChange(motion.select({ ...samples }, Date.now()), self);
      };
    } catch {
      reconnect();
    }
  }
  start();
  function stop() {
    controller.abort();
    clearTimeout(retry);
    clearTimeout(trafficFlush);
    socket?.close();
  }
  return { inspectContact, stop };
}
