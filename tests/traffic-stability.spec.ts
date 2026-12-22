import { expect, test } from '@playwright/test';
import { FixMotion } from '../src/telemetry';
import {
  assessTrafficContacts,
  TrafficAlertStability,
  TrafficMotion,
  type Target,
  type TrafficPreset,
} from '../src/traffic';

const metresPerDegree = (Math.PI * 6371008.8) / 180;

function makeStationaryContact(range: number, now: number): Target {
  return {
    id: 'one',
    name: 'Contact',
    position: [0, range / metresPerDegree],
    speed: 0,
    time: now,
  };
}

test('hold an alert until both the distance allowance and the continuous release time are met', () => {
  const stability = new TrafficAlertStability();
  function report(range: number, time: number) {
    const contacts = assessTrafficContacts(
      [makeStationaryContact(range, time)],
      time,
      [0, 0],
      0,
      undefined,
      'anchor',
    );
    return stability.update(contacts, time, 'boat', 'anchor', 0)[0];
  }

  expect(report(150, 1000).assessment).toBe('danger');
  expect(report(230, 2000).holdingAlert).toBe(true);
  expect(report(230, 34000).assessment).toBe('danger');
  expect(report(300, 35000).assessment).toBe('danger');
  expect(report(230, 57000).assessment).toBe('danger');
  expect(report(300, 58000).assessment).toBe('danger');
  expect(report(300, 87999).assessment).toBe('danger');
  expect(report(300, 88000).assessment).toBe('caution');
  expect(report(150, 89000).assessment).toBe('danger');
});

test('reset holds for missing motion, removed contacts and changed vessel or preset', () => {
  const stability = new TrafficAlertStability();
  function report(
    contact: Target,
    vessel = 'boat',
    preset: TrafficPreset = 'anchor',
  ) {
    const contacts = assessTrafficContacts(
      [contact],
      contact.time,
      [0, 0],
      0,
      undefined,
      preset,
    );
    return stability.update(contacts, contact.time, vessel, preset, 0)[0]
      .assessment;
  }
  expect(report(makeStationaryContact(150, 1000))).toBe('danger');
  expect(
    report({ ...makeStationaryContact(150, 2000), speed: undefined }),
  ).toBe('unknown');
  expect(report(makeStationaryContact(300, 3000))).toBe('caution');
  expect(report(makeStationaryContact(150, 4000))).toBe('danger');
  stability.update([], 5000, 'boat', 'anchor', 0);
  expect(report(makeStationaryContact(300, 6000))).toBe('caution');
  expect(report(makeStationaryContact(150, 7000))).toBe('danger');
  expect(report(makeStationaryContact(300, 8000), 'another boat')).toBe(
    'caution',
  );
  expect(report(makeStationaryContact(150, 9000), 'another boat')).toBe(
    'danger',
  );
  expect(
    report(makeStationaryContact(300, 10000), 'another boat', 'coastal'),
  ).toBe('clear');
});

test('a marina stays quiet while a closing boat still alerts with no own COG', () => {
  const parked = Array.from({length:21}, (_,i) => ({
    ...makeStationaryContact(9 + i * 6, 1000), id:String(i), speed:i % 2 ? 0 : 0.08,
  }));
  const boat = {...makeStationaryContact(90,1000), speed:2, course:Math.PI};
  const contacts = assessTrafficContacts([
    ...parked, boat, {...boat, id:'opening', course:0},
    {...boat, id:'uncertain', course:undefined},
    {...boat, id:'stale', time:-300000},
    {...boat, id:'outer', position:[0,320/metresPerDegree]},
  ], 1000, [0,0], 0.04, undefined);
  expect(contacts.slice(0,21).every(item=>item.assessment==='clear')).toBe(true);
  expect(contacts.slice(21).map(item=>item.assessment)).toEqual(['danger','clear','unknown','unknown','caution']);
  expect(assessTrafficContacts(parked,1000,[0,0],0,undefined,'anchor')[0].assessment).toBe('danger');
  expect(assessTrafficContacts(parked,1000,[0,0],2,0)[1].assessment).toBe('danger');
});

test('ignore momentary SOG noise without delaying strong movement or using stale samples', () => {
  const motion=new TrafficMotion();
  expect(motion.sample('a',0,0)).toBe(0);
  expect(motion.sample('a',0.38,1000)).toBe(0);
  expect(motion.sample('a',0.38,1000)).toBe(0);
  expect(motion.sample('a',0,3000)).toBe(0);
  expect(motion.sample('a',0.32,6000)).toBe(0);
  expect(motion.sample('a',0.32,14000)).toBe(0.32);
  expect(motion.sample('a',undefined,16000)).toBeUndefined();
  expect(motion.sample('b',2,17000)).toBe(2);
});

test('a marina fix uses its own GPS even when another receiver reports five knots', () => {
  const gps = new FixMotion();
  const sog = 'navigation.speedOverGround', cog = 'navigation.courseOverGroundTrue';
  const other = {source:'second', time:10500, value:2.6};
  const samples = {
    'navigation.position': {source:'primary', time:10100, value:{latitude:9,longitude:-79}},
    [sog]: other, [cog]: {...other, value:1.5},
  };
  gps.record(sog, other);
  gps.record(sog, {source:'primary', time:10000, value:0.01});
  gps.record(sog, {source:'primary', time:9700, value:1.8});
  gps.record(cog, {source:'primary', time:10000, value:null});
  const chosen = gps.select({...samples}, 10500);
  expect(chosen[sog].value).toBe(0.01);
  expect(chosen[cog].value).toBeNull();
  expect(gps.select({...samples}, 20000)[sog]).toBe(other);
  expect(gps.select({...samples, 'navigation.position':other},10500)[sog]).toBe(other);
});

test('a marina on OpenPlotter uses GPS displacement when only Victron sends motion', () => {
  const gps=new FixMotion(true);
  const sog='navigation.speedOverGround', cog='navigation.courseOverGroundTrue';
  function frame(time:number, north:number) {
    return gps.select({
      'navigation.position': {source:'pepwave_gps.GP', time, value:{latitude:north/metresPerDegree,longitude:0}},
      [sog]: {source:'venus.com.victronenergy.gps.0', time, value:5.4},
      [cog]: {source:'venus.com.victronenergy.gps.0', time, value:2},
    },time);
  }
  expect(frame(1000,0)[sog].value).toBeNull();
  expect(frame(4000,0.1)[sog].value).toBeCloseTo(0.1/3);
  expect(frame(4000,0.1)[cog].value).toBeNull();
  expect(frame(7000,9)[sog].value).toBeCloseTo(1.5);
  expect(frame(7000,9)[cog].value).toBeCloseTo(0);
  expect(frame(16000,9)[sog].value).toBeNull();
  gps.record(sog,{source:'pepwave_gps.GP',time:16500,value:2});
  expect(frame(17000,11)[sog].value).toBe(2);
});
