// Local SignalK vessel and source fixtures for browser proofs.
export const epoch = 'venus.com.victronenergy.battery.512';
export const shunt = 'venus.com.victronenergy.battery.279';
export const sources = { ngt: { '1': { n2k: { canName: 'c078be002fb01acd' } },
  '12': { n2k: { canName: 'c0aa82002fb05acd' } }, '3': { n2k: { canName: 'c03284012fb01acd' } } } };
export function fixture() {
  const tree = { name: 'Paloma', mmsi: '368087130' }, timestamp = new Date().toISOString();
  const set = (key, value, source = 'fixture') => {
    const parts = key.split('.'), leaf = parts.pop();
    const node = parts.reduce((parent, part) => parent[part] ||= {}, tree);
    node[leaf] = { value, timestamp, $source: source };
    return node[leaf];
  };
  set('navigation.position', {latitude:10,longitude:-80});
  set('navigation.headingTrue', Math.PI / 6);
  set('electrical.alternators.engine.power',200,'fixture.engine');
  set('electrical.chargers.520.power',100,'venus.com.victronenergy.charger.520');
  set('electrical.chargers.521.power',300,'venus.com.victronenergy.charger.521');
  set('electrical.generator.0.stateNumber',1,'venus.com.victronenergy.generator.0');
  set('environment.depth.belowKeel', 8.33);
  set('design.draft', { maximum: 2.13 }); set('design.bowAnchorRollerHeight', 1.47);
  set('design.length', { overall: 16.45 }); set('design.beam', 4.5); set('design.totalAnchorChainLength', 100);
  set('electrical.batteries.house.capacity.stateOfCharge', .44, epoch);
  set('electrical.batteries.house.voltage', 26.1, epoch);
  set('electrical.batteries.house.current', -48, epoch);
  set('electrical.batteries.house.power', -1260, epoch);
  set('electrical.batteries.smartshunt.capacity.stateOfCharge', .65, shunt);
  set('electrical.batteries.smartshunt.power', -1250, shunt);
  set('electrical.batteries.smartshunt.capacity.timeRemaining', 7200, shunt);
  set('electrical.batteries.smartshunt.capacity.consumedCharge', -36000, shunt);
  set('electrical.venus.totalPanelPower', 300, 'venus.com.victronenergy.system.0'); set('electrical.venus.totalPanelCurrent', 10, 'venus.com.victronenergy.system.0');
  set('electrical.venus.dcPower', 300, 'venus.com.victronenergy.system.0');
  set('electrical.inverters.520.power',-200,'venus.com.victronenergy.inverter.520');
  set('environment.inside.temperature', 298.15, 'GoveeH5179');
  set('environment.inside.humidity', .55, 'GoveeH5179');
  set('environment.outside.temperature', 300.15, 'GoveeOutside');
  set('environment.outside.humidity', .7, 'GoveeOutside');
  set('tanks.freshWater.watermaker.state', 'stopped', 'nodered.watermaker');
  set('tanks.freshWater.watermaker.runTimeHours', 2, 'nodered.watermaker');
  set('tanks.freshWater.watermaker.totalProduced', 200, 'nodered.watermaker');
  set('propulsion.generator.state', 'stopped', 'nodered.generator');
  set('propulsion.generator.runTimeHours', 3, 'nodered.generator');
  set('propulsion.generator.fuelUsed', 7.5, 'nodered.generator');
  set('tanks.freshWater.watermaker.session', {amountLitres:35,complete:true,running:false}, 'nodered.watermaker');
  set('propulsion.generator.session', {amountLitres:2.5,complete:true,running:false}, 'nodered.generator');
  set('tanks.fuel.main.estimate', {capacity:650,remaining:425,calibrationId:'old',warning:'Incomplete estimate: engine consumption unavailable'}, 'nodered.paloma-equipment');
  for (const [i, id] of ['port', 'starboard', 'davits'].entries()) {
    set(`electrical.solar.${id}.panelPower`, (i + 1) * 50);
    set(`electrical.solar.${id}.current`, i + 1);
    set(`electrical.solar.${id}.yieldToday`, [0, 1044000, 4320000][i], 'venus.com.victronenergy.solarcharger.' + [277,278,1][i]);
    set(`electrical.solar.${id}.yieldYesterday`, [0, 2556000, 20088000][i], 'venus.com.victronenergy.solarcharger.' + [277,278,1][i]);
    set(`electrical.solar.${id}.controllerMode`, 'bulk');
  }
  const wind = set('environment.wind.speedApparent', 999, 'ngt.1');
  wind.values = { 'ngt.12': { value: 5.144444, timestamp } };
  set('environment.wind.angleApparent', 1, 'ngt.12');
  set('environment.wind.speedTrue', 6, 'ngt.1');
  set('environment.wind.angleTrueWater', 1.2, 'ngt.1');
  set('environment.wind.directionTrue', 350 * Math.PI / 180, 'ngt.1');
  set('environment.water.temperature', 293.15, 'ngt.3');
  return tree;
}
