export interface Sensor {
  path: string;
  value: unknown;
  unit: string;
  time: number;
}
// Standard Signal K battery leaves may arrive without inline metadata.
const batteryUnits = new Map(
  Object.entries({
    voltage: 'V',
    power: 'W',
    current: 'A',
    'capacity.stateOfCharge': 'ratio',
  }),
);

const solarUnits = new Map(
  Object.entries({
    power: 'W',
    panelPower: 'W',
    current: 'A',
    yieldToday: 'J',
  }),
);

export function equipmentSession(sensor: Sensor) {
  const watermaker = sensor.path === 'tanks.freshWater.watermaker.session';
  if (!watermaker && sensor.path !== 'propulsion.generator.session') return;
  if (!sensor.value || typeof sensor.value !== 'object') return;
  const session = sensor.value as Record<string, unknown>;
  const state =
    session.running === true
      ? 'Running'
      : session.complete === true
        ? 'Completed'
        : session.running === false
          ? 'Stopped'
          : undefined;
  const amount = session.amountLitres;
  const quantity =
    typeof amount === 'number' && Number.isFinite(amount) && amount >= 0
      ? prettyValue(amount, 'L') + (watermaker ? ' produced' : ' fuel used')
      : undefined;
  return [state, quantity].filter(Boolean).join(' · ');
}

function electricalUnit(path: string) {
  if (['electrical.venus.totalPanelPower','electrical.venus.dcPower','electrical.inverters.house.power'].includes(path)) return 'W';
  if (path === 'electrical.venus.totalPanelCurrent') return 'A';
  const match = /^electrical\.(batteries|solar)\.[^.]+\.(.+)$/.exec(path);
  if (!match) return '';
  const units = match[1] === 'solar' ? solarUnits : batteryUnits;
  return units.get(match[2]) ?? '';
}

export function sensorList(tree: Record<string, unknown>): Sensor[] {
  const list: Sensor[] = [];
  function walk(node: unknown, path: string) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const item = node as Record<string, unknown>;
    if ('value' in item && typeof item.timestamp === 'string') {
      const meta = item.meta as { units?: string } | undefined;
      list.push({
        path,
        value: item.value,
        unit: meta?.units || electricalUnit(path),
        time: Date.parse(item.timestamp),
      });
      return;
    }
    for (const [key, child] of Object.entries(item))
      if (key !== 'meta' && !key.startsWith('$'))
        walk(child, path + '.' + key);
  }
  for (const key of ['electrical', 'tanks', 'propulsion', 'environment']) {
    walk(tree[key], key);
  }
  return list.sort((a, b) => a.path.localeCompare(b.path));
}
export function houseReading(
  sensors: Sensor[],
  now: number,
  field: string,
  unit: string,
) {
  return numericReading(
    sensors,
    now,
    'electrical.batteries.house.' + field,
    unit,
  );
}

export function numericReading(
  sensors: Sensor[],
  now: number,
  path: string,
  unit: string,
) {
  const sensor = sensors.find((item) => item.path === path);
  if (
    !sensor ||
    sensor.unit !== unit ||
    !Number.isFinite(sensor.time) ||
    sensor.time > now ||
    now - sensor.time >= 10000 ||
    typeof sensor.value !== 'number' ||
    !Number.isFinite(sensor.value)
  )
    return;
  return sensor.value;
}

export function prettyValue(value: unknown, unit: string) {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  let displayed = value,
    label = unit;
  switch (unit) {
    case 'K':
      displayed = value - 273.15;
      label = '°C';
      break;
    case 'C':
      displayed = value / 3600;
      label = 'Ah';
      break;
    case 'J':
      displayed = value / 3600000;
      label = 'kWh';
      break;
  }
  return (
    displayed.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
    (label ? ' ' + label : '')
  );
}
