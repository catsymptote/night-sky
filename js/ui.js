// DOM controls: start screen, search, settings, time, status line and notices.

import { search } from './catalog.js';
import { directionName } from './info.js';
import {
  startSensors, stopSensors, needsMotionPermission, requestLocation, locationGranted, keepAwake,
} from './sensors.js';

export const CITIES = [
  ['Trondheim', 63.43, 10.4], ['Oslo', 59.91, 10.75], ['Bergen', 60.39, 5.32], ['Ålesund', 62.47, 6.15],
  ['Tromsø', 69.65, 18.96], ['Stavanger', 58.97, 5.73], ['Bodø', 67.28, 14.4], ['Kristiansand', 58.15, 8.0],
  ['Longyearbyen', 78.22, 15.65], ['Stockholm', 59.33, 18.07], ['Copenhagen', 55.68, 12.57],
  ['Helsinki', 60.17, 24.94], ['Reykjavík', 64.15, -21.94], ['London', 51.51, -0.13], ['Edinburgh', 55.95, -3.19],
  ['Paris', 48.86, 2.35], ['Berlin', 52.52, 13.4], ['Madrid', 40.42, -3.7], ['Rome', 41.9, 12.5],
  ['Athens', 37.98, 23.73], ['New York', 40.71, -74.01], ['Los Angeles', 34.05, -118.24], ['Toronto', 43.65, -79.38],
  ['Mexico City', 19.43, -99.13], ['Rio de Janeiro', -22.91, -43.17], ['Buenos Aires', -34.6, -58.38],
  ['Cape Town', -33.92, 18.42], ['Nairobi', -1.29, 36.82], ['Cairo', 30.04, 31.24], ['Dubai', 25.2, 55.27],
  ['Mumbai', 19.08, 72.88], ['Singapore', 1.35, 103.82], ['Tokyo', 35.68, 139.69], ['Sydney', -33.87, 151.21],
  ['Auckland', -36.85, 174.76], ['Honolulu', 21.31, -157.86],
];

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

export function timeLabel(d, isNow) {
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return isNow ? `Now, ${hm}` : `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]}, ${hm}`;
}

export function pointingText({ alt, az }) {
  const a = Math.round(alt);
  return `Facing ${directionName(az)}, ${Math.abs(a)}° ${a < 0 ? 'down' : 'up'}`;
}

function kindText(hit, app) {
  if (hit.kind === 'star') {
    const con = hit.meta?.con && app.catalog.conName[hit.meta.con];
    return con ? `Star in ${con}` : 'Star';
  }
  return { planet: 'Planet', sun: 'Our star', moon: 'Moon', constellation: 'Constellation' }[hit.kind] ?? '';
}

const $ = (id) => document.getElementById(id);

export function initUi(app) {
  const body = document.body;
  let sensorInfo = null;
  let noticeTimer = 0;

  // ---------- notices ----------
  function notice(msg, ms = 8000) {
    const el = $('notice');
    el.textContent = msg;
    el.hidden = !msg;
    clearTimeout(noticeTimer);
    if (msg) noticeTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---------- sensors ----------
  let lastSource = null;
  function onMatrix(R, source) {
    if (app.state.mode !== 'sensor' && sensorInfo?.ok) return;
    // A hand correction made before the compass was found no longer applies once it is.
    if (source === 'ios-compass' && lastSource !== 'ios-compass') app.state.headingCorrection = 0;
    lastSource = source;
    app.state.deviceR = R;
    app.dirty = true;
  }

  async function enableSensors() {
    sensorInfo = null;
    const res = await startSensors(onMatrix);
    sensorInfo = res;
    if (res.ok) {
      app.state.headingCorrection = 0;
      app.setMode('sensor');
      return null;
    }
    app.setMode('manual');
    return res.denied
      ? "Motion access was declined, so the sky won't follow your phone. Drag to look around."
      : "This device isn't sending motion data, so the sky won't follow it. Drag to look around.";
  }

  async function refreshLocation() {
    const loc = app.state.location;
    if (loc.fromUrl) return null;
    if (loc.isDefault || (loc.source === 'gps' && (await locationGranted()))) {
      const got = await requestLocation();
      if (got) {
        app.setLocation({ ...got, name: 'Your location', source: 'gps' });
        return null;
      }
      if (loc.isDefault) return `Location unavailable, so this is the sky over ${loc.name}. Change it in Settings.`;
    }
    return null;
  }

  async function begin() {
    $('start').hidden = true;
    const sensorsP = enableSensors(); // first: iOS needs this inside the tap
    const [sMsg, lMsg] = await Promise.all([sensorsP, refreshLocation()]);
    const msg = [sMsg, lMsg].filter(Boolean).join(' ');
    if (msg) notice(msg, 12000);
    keepAwake();
    body.dataset.started = '1';
  }

  $('startBtn').addEventListener('click', begin);
  $('manualLink').addEventListener('click', () => {
    $('start').hidden = true;
    app.setMode('manual');
    body.dataset.started = '1';
    openSettings();
  });

  $('modeBtn').addEventListener('click', async () => {
    if (app.state.mode === 'sensor') {
      stopSensors();
      sensorInfo = null;
      app.setMode('manual');
      notice('Drag to look around. Tap the compass to follow your phone again.', 5000);
    } else {
      const msg = await enableSensors();
      if (msg) notice(msg);
    }
  });

  // ---------- status line ----------
  function updateStatus() {
    const p = app.pointing();
    let text = p ? pointingText(p) : '';
    if (app.state.mode === 'sensor' && sensorInfo?.ok) {
      if (sensorInfo.source === 'relative') text += '. No compass found: drag sideways to line up the sky.';
      if (sensorInfo.source === 'ios-calibrating') {
        text += '. Finding north: hold the phone in front of you for a moment, screen tilted towards you.';
      }
    }
    $('status').textContent = text;
  }
  setInterval(updateStatus, 250);

  // ---------- target chip ----------
  function updateTarget() {
    const t = app.state.target;
    $('targetChip').hidden = !t;
    if (t) $('targetName').textContent = `Guiding to ${t.label}`;
  }
  $('targetClear').addEventListener('click', () => app.setTarget(null));

  // ---------- search ----------
  const q = $('q');
  const results = $('results');
  let current = [];
  function renderResults() {
    const text = q.value.trim();
    if (!text || !app.catalog) {
      results.hidden = true;
      return;
    }
    current = search(app.catalog, app.bodies, text);
    results.replaceChildren();
    if (!current.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = `Nothing called "${text}" in this sky.`;
      results.append(li);
    }
    for (const hit of current) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = hit.label;
      const kind = document.createElement('span');
      kind.className = 'kind';
      kind.textContent = kindText(hit, app);
      b.append(name, kind);
      b.addEventListener('click', () => choose(hit));
      li.append(b);
      results.append(li);
    }
    results.hidden = false;
  }
  function choose(hit) {
    app.setTarget(hit);
    app.select(hit);
    q.value = '';
    results.hidden = true;
    q.blur();
  }
  q.addEventListener('input', renderResults);
  q.addEventListener('focus', renderResults);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && current[0]) choose(current[0]);
    if (e.key === 'Escape') {
      q.value = '';
      results.hidden = true;
      q.blur();
    }
  });
  q.addEventListener('blur', () => setTimeout(() => { results.hidden = true; }, 200));

  // ---------- settings ----------
  const cities = $('citySelect');
  for (const [name] of CITIES) {
    const o = document.createElement('option');
    o.value = name;
    o.textContent = name;
    cities.append(o);
  }
  function updateLocationLabel() {
    const { name, lat, lon, isDefault } = app.state.location;
    $('locationLabel').textContent =
      `${name}${isDefault ? ' (default)' : ''}, ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
  }
  $('versionLabel').textContent = `Version ${self.NIGHT_SKY_VERSION ?? 'unknown'}`;
  function openSettings() {
    updateLocationLabel();
    $('latInput').value = app.state.location.lat.toFixed(2);
    $('lonInput').value = app.state.location.lon.toFixed(2);
    $('info').hidden = true;
    $('settings').hidden = false;
  }
  $('settingsBtn').addEventListener('click', () => {
    if ($('settings').hidden) openSettings();
    else $('settings').hidden = true;
  });
  $('settingsClose').addEventListener('click', () => { $('settings').hidden = true; });
  cities.addEventListener('change', () => {
    const c = CITIES.find(([n]) => n === cities.value);
    if (!c) return;
    app.setLocation({ name: c[0], lat: c[1], lon: c[2], source: 'city' });
    cities.value = '';
  });
  $('useLocationBtn').addEventListener('click', async () => {
    $('useLocationBtn').disabled = true;
    const got = await requestLocation();
    $('useLocationBtn').disabled = false;
    if (got) app.setLocation({ ...got, name: 'Your location', source: 'gps' });
    else notice("Couldn't get your location. Check that this site is allowed to use location, or choose a city.");
  });
  $('coordForm').addEventListener('submit', (e) => {
    e.preventDefault();
    // Accept a decimal comma (Norwegian and many other keyboards) as well as a point.
    const parse = (id) => Number($(id).value.trim().replace(',', '.').replace('−', '-'));
    const lat = parse('latInput');
    const lon = parse('lonInput');
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || !$('latInput').value.trim() || !$('lonInput').value.trim()) {
      notice('Latitude must be between −90 and 90, longitude between −180 and 180.');
      return;
    }
    app.setLocation({ name: 'Custom place', lat, lon, source: 'manual' });
  });

  // ---------- red light ----------
  function setRed(on) {
    body.classList.toggle('red', on);
    $('redFilter').hidden = !on;
    $('redToggle').setAttribute('aria-checked', String(on));
    try { localStorage.setItem('nightsky.red', on ? '1' : '0'); } catch { /* ignore */ }
  }
  $('redToggle').addEventListener('click', () => setRed(!body.classList.contains('red')));
  setRed((() => { try { return localStorage.getItem('nightsky.red') === '1'; } catch { return false; } })());

  // ---------- time ----------
  const slider = $('timeSlider');
  function updateTime() {
    const off = app.state.timeOffsetMin;
    $('timeBtn').textContent = timeLabel(app.now(), off === 0 && !app.state.fixedTime);
    body.classList.toggle('time-shifted', off !== 0);
    if (+slider.value !== off) slider.value = off;
  }
  $('timeBtn').addEventListener('click', () => { $('timePanel').hidden = !$('timePanel').hidden; });
  slider.addEventListener('input', () => app.setTimeOffset(+slider.value));
  $('nowBtn').addEventListener('click', () => {
    app.setTimeOffset(0);
    $('timePanel').hidden = true;
  });
  setInterval(updateTime, 10000);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $('settings').hidden = true;
      app.select(null);
    }
  });

  app.on('change', () => {
    updateTime();
    updateTarget();
    updateLocationLabel();
  });
  updateTime();
  updateLocationLabel();

  // ---------- first screen ----------
  const known = !app.state.location.isDefault;
  if (!needsMotionPermission() && known) {
    begin();
  } else {
    $('start').hidden = false;
  }
}
