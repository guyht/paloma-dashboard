export interface Sensor {
  path: string;
  value: unknown;
  unit: string;
  time: number;
  source: string;
}
// Standard Signal K battery leaves may arrive without inline metadata.
const batteryUnits = new Map(
  Object.entries({
    voltage: 'V',
    power: 'W',
    temperature: 'K',
    'capacity.consumedCharge': 'C',
    current: 'A',
    'capacity.nominal': 'J',
    'capacity.actual': 'J',
    'capacity.remaining': 'J',
    'capacity.dischargeLimit': 'J',
    'capacity.stateOfCharge': 'ratio',
    'capacity.stateOfHealth': 'ratio',
    'capacity.dischargeSinceFull': 'C',
    'capacity.timeRemaining': 's',
    lifetimeDischarge: 'C',
    lifetimeRecharge: 'C',
  }),
);

const solarUnits = new Map(
  Object.entries({
    power: 'W',
    panelPower: 'W',
    current: 'A',
    yieldToday: 'J',
    yieldYesterday: 'J',
  }),
);

const equipmentReadings = new Map<string, { label: string; unit?: string }>([
  ['tanks.freshWater.watermaker.state', { label: 'Watermaker state' }],
  [
    'tanks.freshWater.watermaker.runTimeHours',
    { label: 'Watermaker runtime', unit: 'h' },
  ],
  [
    'tanks.freshWater.watermaker.totalProduced',
    { label: 'Water produced', unit: 'L' },
  ],
  ['tanks.freshWater.watermaker.session', { label: 'Watermaker session' }],
  ['propulsion.generator.state', { label: 'Generator state' }],
  [
    'propulsion.generator.runTimeHours',
    { label: 'Generator runtime', unit: 'h' },
  ],
  [
    'propulsion.generator.fuelUsed',
    { label: 'Generator fuel used', unit: 'L' },
  ],
  ['propulsion.generator.session', { label: 'Generator session' }],
]);

export function equipmentLabel(path: string) {
  return equipmentReadings.get(path)?.label;
}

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
        unit:
          meta?.units ||
          equipmentReadings.get(path)?.unit ||
          electricalUnit(path),
        time: Date.parse(item.timestamp),
        source: String(item.$source ?? ''),
      });
      return;
    }
    for (const [key, child] of Object.entries(item))
      if (key !== 'meta' && !key.startsWith('$'))
        walk(child, path ? path + '.' + key : key);
  }
  walk(tree, '');
  return list.sort((a, b) => a.path.localeCompare(b.path));
}
export function houseReading(
  sensors: Sensor[],
  now: number,
  field: string,
  unit: string,
  live = true,
) {
  return numericReading(
    sensors,
    now,
    'electrical.batteries.house.' + field,
    unit,
    live,
  );
}

export function numericReading(
  sensors: Sensor[],
  now: number,
  path: string,
  unit: string,
  live = true,
) {
  const sensor = sensors.find((item) => item.path === path);
  if (
    !sensor ||
    sensor.unit !== unit ||
    !Number.isFinite(sensor.time) ||
    sensor.time > now ||
    (live && now - sensor.time >= 10000) ||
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
    case 'ratio':
      displayed = value * 100;
      label = '%';
      break;
    case 'm3':
      displayed = value * 1000;
      label = 'L';
      break;
    case 'rad':
      displayed = (value * 180) / Math.PI;
      label = '°';
      break;
    case 'm/s':
      displayed = (value * 3600) / 1852;
      label = 'kn';
      break;
    case 'rad/s':
      displayed = (value * 60) / (2 * Math.PI);
      label = 'rpm';
      break;
  }
  return (
    displayed.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
    (label ? ' ' + label : '')
  );
}

const alertStates = ['emergency', 'alarm', 'warn', 'alert'] as const;

export function vesselAlerts(sensors: Sensor[]) {
  const alerts = [];
  for (const sensor of sensors) {
    if (!sensor.path.startsWith('notifications.') || sensor.value == null)
      continue;
    const value = sensor.value as { state?: unknown; message?: unknown };
    if (value.state === 'normal') continue;
    const priority = alertStates.findIndex((state) => state === value.state);
    alerts.push({
      ...sensor,
      severity: priority < 0 ? 'Unknown state' : alertStates[priority],
      priority: priority < 0 ? alertStates.length : priority,
      message: typeof value.message === 'string' ? value.message.trim() : '',
    });
  }
  return alerts.sort(
    (a, b) =>
      a.priority - b.priority ||
      b.time - a.time ||
      a.path.localeCompare(b.path),
  );
}
