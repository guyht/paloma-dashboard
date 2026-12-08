import { mount } from 'svelte';
import VesselDetails from './VesselDetails.svelte';
import AisInspector from './AisInspector.svelte';
import ForecastCard from './ForecastCard.svelte';
import AverageCard from './AverageCard.svelte';
import type { Energy } from './energy';
import EnergyBank from './EnergyBank.svelte';
import type { Vessel, AisDetails } from './readings';
import WindCard from './WindCard.svelte';
import PowerCard from './PowerCard.svelte';
import ClimateCard from './ClimateCard.svelte';
import CourseCard from './CourseCard.svelte';
import WaypointCard from './WaypointCard.svelte';
import { missing, hours, type Wind, type Battery, type Solar, type Climate, type Course, type Waypoint, type HourBucket, type Hour } from './readings';

function container(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error('Missing instrument container ' + id);
  return target;
}

export function mountInstruments() {
  const wind = $state<{ reading: Wind; history: Hour[] }>({
    reading: { apparent: missing, direction: missing, trueSpeed: missing, trueDirection: missing, gust: null, apparentAngle: missing }, history: []
  });
  const battery = $state<{ reading: Battery; history: Hour[] }>({
    reading: { soc: missing, secondary: missing, volts: missing, amps: missing, power: missing }, history: []
  });
  const solar = $state<{ reading: Solar }>({
    reading: { watts: missing, amps: missing, yieldWh: null, states: [], arrays: Array.from({length: 3}, () => ({watts: missing, amps: missing})) }
  });
  const climate = $state<{ reading: Climate }>({
    reading: { inside: missing, humidity: missing, outside: missing, outsideHumidity: missing, water: missing, status: 'Waiting for sensors' }
  });
  const course = $state<{ reading: Course; history: Hour[] }>({
    reading: { cog: missing, sog: missing, vmg: missing }, history: []
  });
  const waypoint = $state<{ reading: Waypoint }>({
    reading: { name: '', distance: null, bearing: null, eta: null, following: null, age: 2 }
  });
  const vessel = $state<{ reading: Vessel }>({
    reading: { name: 'VESSEL', mmsi: null, type: null, callsign: null, length: null, beam: null, draft: null, airDraft: null, waterline: null, bow: null, chain: null }
  });
  const ais = $state<{ reading: AisDetails }>({
    reading: { title: '', meta: '', range: null, bearing: null, speedKn: null, course: null }
  });
  const power = $state<{ reading: Battery; solar: Solar }>({ reading: battery.reading, solar: solar.reading });
  mount(VesselDetails, { target: container('vesselDetails'), props: vessel });
  mount(AisInspector, { target: container('aisInspect'), props: ais });
  const energy = $state<{ reading: Energy }>({ reading: { solar: missing, load: missing, analysis: null, busy: true } });
  mount(ForecastCard, { target: container('energyForecast'), props: energy });
  mount(AverageCard, { target: container('energyAverages'), props: energy });
  mount(EnergyBank, { target: container('energyBank'), props: battery });
  mount(WindCard, { target: container('windCard'), props: wind });
  mount(PowerCard, { target: container('houseGauge'), props: power });
  mount(CourseCard, { target: container('courseCard'), props: course });
  mount(ClimateCard, { target: container('climateCard'), props: climate });
  mount(WaypointCard, { target: container('waypointCard'), props: waypoint });
  return {
    vessel(reading: Vessel) { vessel.reading = reading; },
    energy(reading: Energy) { energy.reading = reading; },
    ais(reading: AisDetails) { ais.reading = reading; },
    wind(reading: Wind) { wind.reading = reading; },
    battery(reading: Battery) { battery.reading = reading; power.reading = reading; },
    solar(reading: Solar) { solar.reading = reading; power.solar = reading; },
    climate(reading: Climate) { climate.reading = reading; },
    course(reading: Course) { course.reading = reading; },
    waypoint(reading: Waypoint) { waypoint.reading = reading; },
    history(buckets: Record<number, HourBucket>, now: number) {
      wind.history = hours('gust', buckets, now);
      battery.history = hours('soc', buckets, now);
      course.history = hours('sog', buckets, now);
    }
  };
}
