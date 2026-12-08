// Validate the complete profile before connecting to Signal K.
async function readJSON(file) {
  const response = await fetch(file, { cache: 'no-cache' });
  if (!response.ok) throw new Error(file + ' returned HTTP ' + response.status);
  return response.json();
}

function validate(value, rule, name, schema) {
  if (rule.$ref) return validate(value, schema.$defs.signal, name, schema);
  if ('const' in rule && value !== rule.const) throw new Error(name + ' must equal ' + rule.const);
  const types = [].concat(rule.type || []);
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (types.length && !types.includes(type)) throw new Error(name + ' must be ' + types.join(' or '));
  if (rule.properties) {
    for (const key of rule.required) {
      if (!Object.hasOwn(value, key)) throw new Error(name + ' is missing ' + key);
    }
    for (const [key, entry] of Object.entries(value)) {
      if (!Object.hasOwn(rule.properties, key)) throw new Error(name + ' contains unknown field ' + key);
      validate(entry, rule.properties[key], name + '.' + key, schema);
    }
  }
  if (type === 'string' && (value.length < (rule.minLength || 0) || (rule.pattern && !new RegExp(rule.pattern).test(value)))) {
    throw new Error('Invalid ' + name);
  }
}

try {
  // boat.json is the vessel's own property: it is never shipped in the package,
  // so a fresh install boots on the packaged default profile until the boat's
  // own file is put in place.
  const profile = await readJSON('boat.json').catch(error => {
    console.warn('boat.json unavailable (' + error.message + '); using boat.default.json');
    return readJSON('boat.default.json');
  });
  const schema = await readJSON('boat.schema.json');
  validate(profile, schema, 'boat.json', schema);
  const bindings = Object.create(null);
  for (const item of Object.values(profile.items)) {
    if (item.enabled) Object.assign(bindings, item.signals);
  }
  window.BoatProfile = { bindings, items: profile.items, relief: profile.relief };
  await import('./build/dashboard.js');
  for (const element of document.querySelectorAll('[data-instrument]')) {
    if (!element.dataset.instrument.split(' ').some(name => profile.items[name].enabled)) element.classList.add('instrument-off');
  }
  const visibleEnergy = document.querySelector('#energyPage [data-instrument]:not(.instrument-off)');
  document.querySelector('#noEnergyItems').hidden = Boolean(visibleEnergy);
  const app = await import('./app.js');
  if (profile.localUsage === true) {
    try { window.startPalomaUsage(app.localCollectorHeaders); } catch (error) { console.warn('Local feedback unavailable', error); }
  }
} catch (error) {
  const notice = document.createElement('p');
  notice.setAttribute('role', 'alert');
  notice.textContent = 'Dashboard startup failed. ' + error.message;
  document.body.replaceChildren(notice);
  console.error(error);
}
