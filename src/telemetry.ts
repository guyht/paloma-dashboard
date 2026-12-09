export const instrumentGroups = [
  {
    title: 'Wind',
    channels: [
      ['True wind', 'environment.wind.speedTrue', 'kn'],
      ['Apparent wind', 'environment.wind.speedApparent', 'kn'],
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
      ['Depth below keel', 'environment.depth.belowKeel', 'm'],
      ['Wave height', 'environment.water.waves.significantHeight', 'm'],
    ],
  },
  {
    title: 'House power',
    channels: [
      ['House voltage', 'electrical.batteries.house.voltage', 'V'],
      ['Charge current', 'electrical.batteries.house.current', 'A'],
    ],
  },
  {
    title: 'Position fix',
    channels: [['Satellites', 'navigation.gnss.satellites', '']],
  },
] as const;
export const positionPath = 'navigation.position';
const paths = [
  positionPath,
  ...instrumentGroups.flatMap((group) =>
    group.channels.map(([, path]) => path),
  ),
];
export interface Sample {
  value: unknown;
  time: number;
}
export type Samples = Record<string, Sample>;
export function formatReading(value: unknown, unit: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (unit === '°T')
    return String(((Math.round((value * 180) / Math.PI) % 360) + 360) % 360);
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
export function connect(
  onChange: (values: Samples) => void,
  onStatus: (s: string) => void,
) {
  let samples: Samples = {};
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout>;
  const controller = new AbortController();
  const signal = controller.signal;
  function accept(path: string, value: unknown, timestamp?: string) {
    const time = Date.parse(timestamp ?? '');
    if (
      paths.includes(path) &&
      Number.isFinite(time) &&
      time >= (samples[path]?.time ?? 0)
    )
      samples[path] = { value, time };
  }
  function reconnect() {
    if (signal.aborted) return;
    onStatus('Disconnected');
    retry = setTimeout(start, 1200);
  }
  async function start() {
    try {
      const res = await fetch('/signalk/v1/api/self', { signal });
      if (!res.ok) throw Error('Vessel unavailable');
      const self = await res.json();
      if (signal.aborted) return;
      const url = new URL('/signalk/v1/stream?subscribe=self', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(url);
      socket.onclose = reconnect;
      socket.onmessage = (event) => {
        const delta = JSON.parse(event.data);
        if (delta.context !== self) return;
        for (const update of delta.updates ?? [])
          for (const field of update.values ?? [])
            accept(field.path, field.value, update.timestamp);
        onStatus('Connected');
        onChange({ ...samples });
      };
    } catch {
      reconnect();
    }
  }
  start();
  return () => {
    controller.abort();
    clearTimeout(retry);
    socket?.close();
  };
}
